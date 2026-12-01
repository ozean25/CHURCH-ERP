import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { mailCount, waitForMail } from "./support/inbox";
import { selectOrganization, signIn } from "./support/session";

/**
 * Communications end to end (DEC-116 to DEC-119): browser → web app → API →
 * PostgreSQL → email worker → SMTP, nothing stubbed. One member turns
 * announcement emails off; a Pastor publishes a church-wide announcement with
 * email; the other member is emailed and notified, the one who opted out is
 * only notified; a ministry leader publishes to their ministry only; the
 * Pastor withdraws with a reason, which retracts it from members. Steps run in order.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
const pages: Page[] = [];
let churchNewsId = "";
let youthNewsId = "";
let mailBefore = 0;

const runTitle = (title: string) => `${title} ${fixture.runId}`;

async function signedInPage(browser: Browser, email: string, mfa = false) {
  const page = await (await browser.newContext()).newPage();
  pages.push(page);
  await signIn(page, email, { mfa });
  await selectOrganization(page, fixture.organizationName);
  return page;
}

test.beforeAll(() => {
  fixture = readFixture();
});

test.afterAll(async () => {
  for (const page of pages) await page.context().close();
});

const main = (page: Page) => page.getByRole("main");
const bell = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Notifications/ });

test("a member turns announcement emails off in Account security", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await page.goto("/app/security");
  const section = main(page).getByRole("region", { name: "Notification emails" });
  const announcements = section.getByRole("checkbox", { name: /Announcements/ });
  await expect(announcements).toBeChecked();
  await announcements.uncheck();
  await section.getByRole("button", { name: "Save email preferences" }).click();
  await expect(section.getByRole("status")).toHaveText("Email preferences saved.");

  await page.reload();
  await expect(main(page).getByRole("region", { name: "Notification emails" }).getByRole("checkbox", { name: /Announcements/ })).not.toBeChecked();
  await expect(main(page).getByRole("region", { name: "Notification emails" }).getByRole("checkbox", { name: /Event/ })).toBeChecked();
});

test("a Pastor publishes a church-wide announcement with email", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryPastor.email, true);
  await page.goto("/app/announcements");
  await main(page).getByRole("link", { name: "New announcement" }).click();
  await expect(main(page).getByLabel("Who is it for?").getByRole("option")).toHaveText([
    "Whole church",
    "Staff only",
    `${fixture.youthMinistry.name} (ministry)`,
  ]);
  await main(page).getByRole("textbox", { name: "Title" }).fill(runTitle("Harvest week"));
  await main(page).getByRole("textbox", { name: "Message" }).fill("Bring produce on Sunday.\nThe children will lead songs.");
  await main(page).getByRole("checkbox", { name: /Also send by email/ }).check();
  await main(page).getByRole("button", { name: "Save draft" }).click();

  await expect(page).toHaveURL(/\/app\/announcements\/[0-9a-f-]{36}$/);
  churchNewsId = page.url().split("/").pop()!;
  await expect(main(page).getByText("Everyone in the church · also sent by email")).toBeVisible();

  mailBefore = mailCount();
  await main(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(main(page).getByRole("alertdialog")).toContainText("Everyone in the church will be notified, and emailed unless they turned announcement emails off.");
  await main(page).getByRole("button", { name: "Publish announcement" }).click();
  await expect(main(page).getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(main(page).getByText(/^Published .* · Whole church$/)).toBeVisible();
});

test("a member is emailed once, with a link to the announcement", async () => {
  const mail = await waitForMail(fixture.accounts.eventsMember.email, runTitle("Harvest week"), mailBefore);
  expect(mail.text).toContain(fixture.organizationName);
  expect(mail.text).toContain("Bring produce on Sunday.");
  expect(mail.text).toContain(`/app/announcements/${churchNewsId}`);
  expect(mail.text).toContain("You can turn these emails off in Account security.");
});

test("the member who opted out is not emailed, and the author is not notified", async () => {
  const client = await connectSetupClient();
  try {
    const outbox = () =>
      client.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
        return transaction.emailOutbox.findMany({
          where: { idempotencyKey: { startsWith: `announcement:${churchNewsId}:` } },
          select: { recipientAccountId: true, status: true },
        });
      });
    // The worker records the opted-out message as skipped, not sent.
    await expect
      .poll(async () => (await outbox()).find(({ recipientAccountId }) => recipientAccountId === fixture.accounts.ministryMember.id)?.status, {
        timeout: 15_000,
      })
      .toBe("SKIPPED");
    const rows = await outbox();
    expect(rows.find(({ recipientAccountId }) => recipientAccountId === fixture.accounts.eventsMember.id)?.status).toBe("SENT");
    expect(rows.some(({ recipientAccountId }) => recipientAccountId === fixture.accounts.ministryPastor.id)).toBe(false);
  } finally {
    await client.$disconnect();
  }
});

test("the member who opted out still sees it in their notifications and opens it", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await page.goto("/app");
  await expect(bell(page)).toHaveAccessibleName(/^Notifications, \d+ unread$/);
  await bell(page).click();
  const item = main(page).getByRole("listitem").filter({ hasText: runTitle("Harvest week") });
  await expect(item).toContainText(`Unread: ${runTitle("Harvest week")}`);
  await expect(item).toContainText(`Announcement · ${fixture.organizationName}`);
  await item.getByRole("link").click();

  await expect(page).toHaveURL(new RegExp(`/app/announcements/${churchNewsId}$`));
  await expect(main(page).getByRole("heading", { name: runTitle("Harvest week"), level: 1 })).toBeVisible();
  // Within the message: the inbox page stays mounted (hidden) after navigating.
  await expect(main(page).getByRole("region", { name: "Message" })).toContainText("The children will lead songs.");
  await expect(main(page).getByRole("button", { name: /Withdraw|Edit|Publish/ })).toHaveCount(0);

  await page.goto("/app/notifications");
  await expect(main(page).getByRole("listitem").filter({ hasText: runTitle("Harvest week") })).not.toContainText("Unread:");
});

test("a ministry leader publishes to their ministry only", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.eventsLeader.email);
  await page.goto("/app/announcements/new");
  await expect(main(page).getByLabel("Who is it for?").getByRole("option")).toHaveText([`${fixture.youthMinistry.name} (ministry)`]);
  await main(page).getByRole("textbox", { name: "Title" }).fill(runTitle("Youth retreat"));
  await main(page).getByRole("textbox", { name: "Message" }).fill("Saturday at the lake.");
  await main(page).getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/app\/announcements\/[0-9a-f-]{36}$/);
  youthNewsId = page.url().split("/").pop()!;
  await main(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(main(page).getByRole("alertdialog")).toContainText(
    `People taking part in ${fixture.youthMinistry.name} and its leaders will be notified.`,
  );
  await main(page).getByRole("button", { name: "Publish announcement" }).click();
  await expect(main(page).getByText(new RegExp(`^Published .* · ${fixture.youthMinistry.name}$`))).toBeVisible();
});

test("a ministry participant sees it; a member outside the ministry does not", async ({ browser }) => {
  const participant = await signedInPage(browser, fixture.accounts.eventsMember.email);
  await participant.goto("/app/announcements");
  await expect(main(participant).getByRole("link", { name: new RegExp(runTitle("Youth retreat")) })).toBeVisible();
  await expect(main(participant).getByRole("link", { name: new RegExp(runTitle("Harvest week")) })).toBeVisible();
  await participant.goto("/app/notifications");
  await expect(main(participant).getByRole("listitem").filter({ hasText: runTitle("Youth retreat") })).toBeVisible();

  const outsider = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await outsider.goto("/app/announcements");
  await expect(main(outsider).getByRole("link", { name: new RegExp(runTitle("Harvest week")) })).toBeVisible();
  await expect(main(outsider).getByRole("link", { name: new RegExp(runTitle("Youth retreat")) })).toHaveCount(0);
  await outsider.goto(`/app/announcements/${youthNewsId}`);
  await expect(main(outsider).getByRole("alert")).toContainText("This announcement is not available to you.");
  await outsider.goto("/app/notifications");
  await expect(main(outsider).getByRole("listitem").filter({ hasText: runTitle("Youth retreat") })).toHaveCount(0);
});

test("the Pastor withdraws with a reason: members lose it, staff see why", async ({ browser }) => {
  const pastor = await signedInPage(browser, fixture.accounts.ministryPastor.email, true);
  await pastor.goto(`/app/announcements/${churchNewsId}`);
  await main(pastor).getByRole("button", { name: "Withdraw" }).click();
  await main(pastor).getByLabel("Reason").fill("Moved to next month");
  await main(pastor).getByRole("alertdialog").getByRole("button", { name: "Withdraw announcement" }).click();
  await expect(main(pastor).getByText("This announcement was withdrawn")).toBeVisible();

  // DEC-116: a withdrawn announcement is retracted from its audience.
  const member = await signedInPage(browser, fixture.accounts.eventsMember.email);
  await member.goto("/app/announcements");
  await expect(main(member).getByRole("link", { name: new RegExp(runTitle("Youth retreat")) })).toBeVisible();
  await expect(main(member).getByRole("link", { name: new RegExp(runTitle("Harvest week")) })).toHaveCount(0);
  await member.goto(`/app/announcements/${churchNewsId}`);
  await expect(main(member).getByRole("alert")).toContainText("This announcement is not available to you.");

  // Staff who read every announcement still see it, and why it was withdrawn.
  const secretary = await signedInPage(browser, fixture.accounts.ministrySecretary.email);
  await secretary.goto(`/app/announcements/${churchNewsId}`);
  await expect(main(secretary).getByText("Reason: Moved to next month.")).toBeVisible();
  await expect(main(secretary).getByRole("button", { name: /Withdraw|Edit|Publish/ })).toHaveCount(0);
});

test("every change is audited as the person who made it", async () => {
  const client = await connectSetupClient();
  try {
    const audit = await client.auditEvent.findMany({
      where: { organizationId: fixture.organizationId, eventType: { startsWith: "announcement." } },
      select: { eventType: true, actorAccountId: true, targetId: true },
      orderBy: { occurredAt: "asc" },
    });
    expect(audit).toEqual([
      { eventType: "announcement.created", actorAccountId: fixture.accounts.ministryPastor.id, targetId: churchNewsId },
      { eventType: "announcement.published", actorAccountId: fixture.accounts.ministryPastor.id, targetId: churchNewsId },
      { eventType: "announcement.created", actorAccountId: fixture.accounts.eventsLeader.id, targetId: youthNewsId },
      { eventType: "announcement.published", actorAccountId: fixture.accounts.eventsLeader.id, targetId: youthNewsId },
      { eventType: "announcement.withdrawn", actorAccountId: fixture.accounts.ministryPastor.id, targetId: churchNewsId },
    ]);
  } finally {
    await client.$disconnect();
  }
});
