import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Ministries end to end (DEC-102 to DEC-104): browser → web app → API →
 * PostgreSQL, nothing stubbed. A Pastor creates a ministry and names a
 * Membership Secretary and a Ministry Leader as its leaders; the Ministry
 * Leader, who has no member-directory access, finds and adds a member
 * through the ministry; the Secretary adds and removes one; an Administrator
 * sees how many take part but never who; a member sees their own ministry.
 * Steps run in order.
 */
test.describe.configure({ mode: "serial" });

const MINISTRY = { name: "Choir", description: "Leads the music on Sundays." };

let fixture: E2EFixture;
let ministryId = "";
const pages: Page[] = [];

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

test("a Pastor creates a ministry and names two leaders by email", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryPastor.email, true);
  await page.goto("/app/ministries");
  await main(page).getByRole("link", { name: "New ministry" }).click();
  await main(page).getByRole("textbox", { name: "Name" }).fill(MINISTRY.name);
  await main(page).getByLabel("Description").fill(MINISTRY.description);
  await main(page).getByRole("button", { name: "Create ministry" }).click();

  await expect(page).toHaveURL(/\/app\/ministries\/[0-9a-f-]{36}$/);
  ministryId = page.url().split("/").pop()!;
  await expect(main(page).getByRole("heading", { name: MINISTRY.name, level: 1 })).toBeVisible();

  const email = main(page).getByLabel("Name a leader by email");
  // Any address that cannot lead gets the same answer (as DEC-084).
  await email.fill(`nobody-${fixture.runId}@example.test`);
  await main(page).getByRole("button", { name: "Add leader" }).click();
  await expect(main(page).getByRole("alert")).toContainText("No eligible account was found");

  const leaders = main(page).getByRole("list", { name: "Leaders" });
  for (const leader of [fixture.accounts.ministrySecretary.email, fixture.accounts.ministryLeader.email]) {
    await email.fill(leader);
    await main(page).getByRole("button", { name: "Add leader" }).click();
    await expect(leaders).toContainText(leader);
  }
  await expect(leaders.getByRole("listitem")).toHaveCount(2);
});

test("the Ministry Leader adds a current member through the ministry, without the member directory", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryLeader.email);
  await page.goto("/app/ministries");
  // The role opens only the ministries area.
  await expect(nav(page).getByRole("link", { name: "Ministries", exact: true })).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Members", exact: true })).toHaveCount(0);
  const cards = main(page).getByRole("list", { name: "Ministries" }).getByRole("listitem");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("You lead");
  await cards.first().getByRole("link").click();

  const search = main(page).getByLabel("Add members");
  // A terminated member is never offered.
  await search.fill("Grace");
  const offered = main(page).getByRole("list", { name: "Members who can be added" });
  await expect(offered).toContainText(fixture.members.active.displayName);
  await expect(offered).not.toContainText(fixture.members.terminated.displayName);

  await search.fill("Tembo");
  await offered.getByRole("button", { name: `Add ${fixture.members.ruth.displayName}` }).click();
  await expect(main(page).getByRole("list", { name: "Participants" })).toContainText(fixture.members.ruth.displayName);
  // Leaders cannot edit or archive the ministry itself.
  await expect(main(page).getByRole("button", { name: "Edit details" })).toHaveCount(0);
});

test("the Secretary-leader adds an inactive member and removes one", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministrySecretary.email);
  await page.goto(`/app/ministries/${ministryId}`);
  const participants = main(page).getByRole("list", { name: "Participants" });
  await expect(participants).toContainText(fixture.members.ruth.displayName);

  await main(page).getByLabel("Add members").fill("Grace");
  await main(page)
    .getByRole("list", { name: "Members who can be added" })
    .getByRole("button", { name: `Add ${fixture.members.active.displayName}` })
    .click();
  await main(page).getByLabel("Add members").fill("Amos");
  await main(page)
    .getByRole("list", { name: "Members who can be added" })
    .getByRole("button", { name: `Add ${fixture.members.amos.displayName}` })
    .click();
  await expect(participants.getByRole("listitem")).toHaveCount(3);
  await expect(participants).toContainText("Inactive");

  await participants.getByRole("button", { name: `Remove ${fixture.members.active.displayName}` }).click();
  await expect(participants.getByRole("listitem")).toHaveCount(2);
  await expect(participants).not.toContainText(fixture.members.active.displayName);
});

test("an Administrator sees how many take part, never who (DEC-103)", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryAdmin.email, true);
  await page.goto(`/app/ministries/${ministryId}`);
  await expect(main(page).getByRole("region", { name: "Ministry totals" })).toContainText("Participants2");
  await expect(main(page).getByText("Your role sees how many people take part, not who they are.")).toBeVisible();
  await expect(main(page).getByRole("list", { name: "Participants" })).toHaveCount(0);
  for (const member of [fixture.members.ruth, fixture.members.amos]) {
    await expect(main(page)).not.toContainText(member.displayName);
  }
  // Administrators manage the ministry itself and its leaders.
  await expect(main(page).getByRole("button", { name: "Edit details" })).toBeVisible();
  await expect(main(page).getByRole("list", { name: "Leaders" }).getByRole("listitem")).toHaveCount(2);
});

test("a member sees the ministry they take part in, and no one else in it", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.ministryMember.email);
  await page.goto("/app/ministries");
  await expect(nav(page).getByRole("link", { name: "Ministries", exact: true })).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "My ministries", level: 1 })).toBeVisible();
  const card = main(page).getByRole("list", { name: "Ministries" }).getByRole("listitem");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("You are part of this team");
  await card.getByRole("link").click();

  await expect(main(page).getByRole("heading", { name: MINISTRY.name, level: 1 })).toBeVisible();
  await expect(main(page).getByRole("list", { name: "Participants" })).toHaveCount(0);
  await expect(main(page).getByRole("list", { name: "Leaders" })).toHaveCount(0);
  await expect(main(page)).not.toContainText(fixture.members.amos.displayName);
});

test("every change is audited by row id, without names", async () => {
  const client = await connectSetupClient();
  try {
    const events = await client.auditEvent.findMany({
      where: { organizationId: fixture.organizationId, eventType: { startsWith: "ministry." } },
      select: { eventType: true, actorAccountId: true, metadata: true },
      orderBy: { occurredAt: "asc" },
    });
    expect(events.map(({ eventType }) => eventType)).toEqual([
      "ministry.created",
      "ministry.leader.added",
      "ministry.leader.added",
      "ministry.participant.added",
      "ministry.participant.added",
      "ministry.participant.added",
      "ministry.participant.removed",
    ]);
    expect(events[3].actorAccountId).toBe(fixture.accounts.ministryLeader.id);
    const stored = JSON.stringify(events);
    for (const name of ["Tembo", "Mwale", "Ruth", "Amos"]) expect(stored).not.toContain(name);

    const rows = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return transaction.ministryParticipant.findMany({
        where: { ministryId },
        select: { membershipId: true, endCause: true, removedByAccountId: true },
      });
    });
    expect(rows).toHaveLength(3);
    expect(rows.find(({ membershipId }) => membershipId === fixture.members.active.id)).toMatchObject({
      endCause: "REMOVED",
      removedByAccountId: fixture.accounts.ministrySecretary.id,
    });
  } finally {
    await client.$disconnect();
  }
});
