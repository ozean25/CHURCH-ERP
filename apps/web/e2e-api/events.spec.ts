import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Events end to end (DEC-108 to DEC-111): browser → web app → API →
 * PostgreSQL, nothing stubbed. A Pastor publishes a church-wide event; a
 * Ministry Leader plans and publishes an event for their ministry only; a
 * member of that ministry sees both, another member sees only the church
 * event; the Pastor cancels with a reason that members then see. Steps run
 * in order.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
const pages: Page[] = [];
let harvestId = "";
let youthNightId = "";

/** A date about a month ahead, inside the "Upcoming" year. */
const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const HARVEST = { title: "Harvest thanksgiving", date: inDays(30), start: "09:00", end: "11:30", venue: "Main hall" };
const YOUTH_NIGHT = { title: "Youth night", date: inDays(31), start: "18:00", end: "20:00" };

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
const nav = (page: Page) => page.getByRole("navigation", { name: "Main workspace" });

async function fillEvent(page: Page, details: { title: string; date: string; start: string; end: string; venue?: string }) {
  await main(page).getByRole("textbox", { name: "Title" }).fill(details.title);
  await main(page).getByLabel("Starts on").fill(details.date);
  await main(page).getByLabel("Start time").fill(details.start);
  await main(page).getByLabel("Ends on").fill(details.date);
  await main(page).getByLabel("End time").fill(details.end);
  if (details.venue) await main(page).getByLabel("Venue").fill(details.venue);
}

test("a Pastor drafts and publishes a church-wide event", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryPastor.email, true);
  await page.goto("/app/events");
  await main(page).getByRole("link", { name: "New event" }).click();
  await expect(main(page).getByLabel("Who is it for?")).toHaveValue("CHURCH");
  await fillEvent(page, HARVEST);
  await main(page).getByRole("button", { name: "Save draft" }).click();

  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  harvestId = page.url().split("/").pop()!;
  await expect(main(page).getByRole("heading", { name: HARVEST.title, level: 1 })).toBeVisible();
  await expect(main(page).getByText("Only staff who plan or oversee events can see it until it is published.")).toBeVisible();
  await expect(main(page).getByText(`${HARVEST.start}–${HARVEST.end}`).first()).toBeVisible();

  await main(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(main(page).getByRole("alertdialog")).toContainText("Every member of the church will see it.");
  await main(page).getByRole("button", { name: "Publish event" }).click();
  await expect(main(page).getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(main(page).getByText("Published", { exact: true })).toBeVisible();
});

test("a Ministry Leader plans and publishes an event for their ministry only", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.eventsLeader.email);
  await page.goto("/app/events");
  await expect(nav(page).getByRole("link", { name: "Events", exact: true })).toBeVisible();
  // The church-wide event is visible to them as published; they cannot manage it.
  await main(page).getByRole("link", { name: new RegExp(HARVEST.title) }).click();
  await expect(main(page).getByRole("button", { name: "Edit" })).toHaveCount(0);

  await page.goto("/app/events/new");
  await expect(main(page).getByLabel("Who is it for?").getByRole("option")).toHaveText([
    `${fixture.youthMinistry.name} (ministry)`,
  ]);
  await fillEvent(page, YOUTH_NIGHT);
  await main(page).getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/app\/events\/[0-9a-f-]{36}$/);
  youthNightId = page.url().split("/").pop()!;

  await main(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(main(page).getByRole("alertdialog")).toContainText(`Members taking part in ${fixture.youthMinistry.name} will see it.`);
  await main(page).getByRole("button", { name: "Publish event" }).click();
  await expect(main(page).getByText("Published", { exact: true })).toBeVisible();
});

test("a member sees the church event and their own ministry's event", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.eventsMember.email);
  await page.goto("/app/events");
  await expect(main(page).getByText("Events for the whole church and for the ministries you take part in.")).toBeVisible();
  await expect(main(page).getByRole("link", { name: new RegExp(HARVEST.title) })).toBeVisible();
  await expect(main(page).getByRole("link", { name: new RegExp(YOUTH_NIGHT.title) })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "New event" })).toHaveCount(0);
});

test("a member outside the ministry sees only the church event", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await page.goto("/app/events");
  await expect(main(page).getByRole("link", { name: new RegExp(HARVEST.title) })).toBeVisible();
  await expect(main(page).getByRole("link", { name: new RegExp(YOUTH_NIGHT.title) })).toHaveCount(0);
  await page.goto(`/app/events/${youthNightId}`);
  await expect(main(page).getByRole("alert")).toContainText("This event is not available to you.");
});

test("the Pastor cancels with a reason, and members see why", async ({ browser }) => {
  const pastor = await signedInPage(browser, fixture.accounts.ministryPastor.email, true);
  await pastor.goto(`/app/events/${harvestId}`);
  await main(pastor).getByRole("button", { name: "Cancel event" }).click();
  await main(pastor).getByLabel("Reason").fill("Heavy rain expected");
  await main(pastor).getByRole("alertdialog").getByRole("button", { name: "Cancel event" }).click();
  await expect(main(pastor).getByText("This event was cancelled")).toBeVisible();

  const member = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await member.goto("/app/events");
  await expect(main(member).getByRole("link", { name: new RegExp(HARVEST.title) })).toContainText("Cancelled");
  await member.goto(`/app/events/${harvestId}`);
  await expect(main(member).getByText("Reason: Heavy rain expected.")).toBeVisible();
});

test("every change is audited by event id as the person who made it", async () => {
  const client = await connectSetupClient();
  try {
    const audit = await client.auditEvent.findMany({
      where: { organizationId: fixture.organizationId, eventType: { startsWith: "event." } },
      select: { eventType: true, actorAccountId: true, targetId: true },
      orderBy: { occurredAt: "asc" },
    });
    expect(audit).toEqual([
      { eventType: "event.created", actorAccountId: fixture.accounts.ministryPastor.id, targetId: harvestId },
      { eventType: "event.published", actorAccountId: fixture.accounts.ministryPastor.id, targetId: harvestId },
      { eventType: "event.created", actorAccountId: fixture.accounts.eventsLeader.id, targetId: youthNightId },
      { eventType: "event.published", actorAccountId: fixture.accounts.eventsLeader.id, targetId: youthNightId },
      { eventType: "event.cancelled", actorAccountId: fixture.accounts.ministryPastor.id, targetId: harvestId },
    ]);
    const stored = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return transaction.event.findUniqueOrThrow({ where: { id: harvestId } });
    });
    expect(stored).toMatchObject({
      status: "CANCELLED",
      publishedByAccountId: fixture.accounts.ministryPastor.id,
      cancelledByAccountId: fixture.accounts.ministryPastor.id,
      cancelReason: "Heavy rain expected",
    });
  } finally {
    await client.$disconnect();
  }
});
