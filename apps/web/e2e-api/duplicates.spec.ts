import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import type { PrismaClient } from "@prisma/client";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Duplicate review end to end (DEC-120 to DEC-123): browser → web app → API →
 * PostgreSQL, nothing stubbed. It runs in the fixture's second church, which
 * no other journey uses, so merging records there cannot disturb them. A
 * Secretary is warned while adding someone already recorded and adds them
 * anyway; a scan finds more pairs; one pair is not the same person; a merge
 * is proposed by one Secretary and approved by another from their
 * notifications, moving attendance and a ministry place; an Auditor reads the
 * queue. Steps run in order.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
let setup: PrismaClient;
const pages: Page[] = [];
let churchName = "";

const people = {
  joseph: { id: randomUUID(), person: randomUUID() }, // Joseph Mbewe, ACTIVE, JM-1: kept
  josephAgain: { id: randomUUID(), person: randomUUID() }, // Joseph Mbewe, INACTIVE: merged away
  mary: { id: randomUUID(), person: randomUUID() }, // Mary Zulu
  maryAgain: { id: randomUUID(), person: randomUUID() }, // Mary Zulu, a different person
};
const sessions = [randomUUID(), randomUUID(), randomUUID()];
const ministries = { choir: randomUUID(), youth: randomUUID() };
let addedJoseph = "";

const asOperator = <T>(operation: (transaction: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>) =>
  setup.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
    await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
    return operation(transaction);
  });

async function signedInPage(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  pages.push(page);
  await signIn(page, email);
  await selectOrganization(page, churchName);
  return page;
}

const main = (page: Page) => page.getByRole("main");

test.beforeAll(async () => {
  fixture = readFixture();
  churchName = `E2E Other Church ${fixture.runId}`;
  setup = await connectSetupClient();
  const tenantId = fixture.otherTenantId;
  const organizationId = fixture.otherOrganizationId;
  await asOperator(async (transaction) => {
    await transaction.organizationAssignment.createMany({
      data: [
        { userAccountId: fixture.accounts.recordsSecretary.id, organizationId, tenantId, role: "MEMBERSHIP_SECRETARY" },
        { userAccountId: fixture.accounts.recordsApprover.id, organizationId, tenantId, role: "MEMBERSHIP_SECRETARY" },
        { userAccountId: fixture.accounts.auditor.id, organizationId, tenantId, role: "READ_ONLY_AUDITOR" },
      ],
    });
    for (const [key, givenName, familyName, status, membershipNumber] of [
      ["joseph", "Joseph", "Mbewe", "ACTIVE", "JM-1"],
      ["josephAgain", "Joseph", "Mbewe", "INACTIVE", null],
      ["mary", "Mary", "Zulu", "ACTIVE", null],
      ["maryAgain", "Mary", "Zulu", "ACTIVE", null],
    ] as const) {
      const { id, person } = people[key];
      await transaction.person.create({ data: { id: person, tenantId, givenName, familyName } });
      await transaction.membership.createMany({
        data: [{ id, tenantId, organizationId, personId: person, status, membershipNumber, joinedAt: new Date("2021-04-04T00:00:00.000Z") }],
      });
    }
    await transaction.attendanceSession.createMany({
      data: sessions.map((id, index) => ({
        id,
        tenantId,
        organizationId,
        gatheringName: `Sunday service ${index + 1}`,
        occurredAt: new Date(Date.UTC(2026, 10, 1 + index * 7, 8)),
        headcountTotal: 40,
      })),
    });
    // Joseph attended the first two; his duplicate record the last two.
    await transaction.attendanceRecord.createMany({
      data: [
        [sessions[0], people.joseph.id],
        [sessions[1], people.joseph.id],
        [sessions[1], people.josephAgain.id],
        [sessions[2], people.josephAgain.id],
      ].map(([sessionId, membershipId]) => ({ tenantId, organizationId, sessionId, membershipId })),
    });
    await transaction.ministry.createMany({
      data: [
        { id: ministries.choir, tenantId, organizationId, name: `Choir ${fixture.runId}` },
        { id: ministries.youth, tenantId, organizationId, name: `Youth group ${fixture.runId}` },
      ],
    });
    await transaction.ministryParticipant.createMany({
      data: [
        [ministries.choir, people.joseph.id],
        [ministries.choir, people.josephAgain.id],
        [ministries.youth, people.josephAgain.id],
      ].map(([ministryId, membershipId]) => ({ tenantId, organizationId, ministryId, membershipId })),
    });
  });
});

test.afterAll(async () => {
  for (const page of pages) await page.context().close();
  // The roles were only for this journey; global teardown removes the rest.
  await asOperator((transaction) =>
    transaction.organizationAssignment.deleteMany({ where: { organizationId: fixture.otherOrganizationId } }),
  );
  await setup.$disconnect();
});

test("a Secretary is warned before adding someone already recorded, and adds them anyway", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.recordsSecretary.email);
  await page.goto("/app/members/new");
  await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Joseph");
  await page.getByRole("textbox", { name: "Family name", exact: true }).fill("MBEWE");
  await page.getByRole("button", { name: "Add member" }).click();

  const warning = main(page).getByRole("alertdialog", { name: "2 current records have matching names" });
  await expect(warning.getByRole("link", { name: "Joseph Mbewe" })).toHaveCount(2);
  await expect(warning).toContainText("Active · JM-1");
  await warning.getByRole("button", { name: "Add anyway" }).click();

  await expect(page.getByRole("heading", { name: "Joseph MBEWE was added" })).toBeVisible();
  await expect(main(page).getByText(/flagged as a possible duplicate of 2 existing records/)).toBeVisible();
  addedJoseph = (await main(page).getByRole("link", { name: "View member record" }).getAttribute("href"))!.split("/").pop()!;
});

test("the scan finds the existing pairs, and one is not the same person", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.recordsSecretary.email);
  await page.goto("/app/duplicates");
  const items = main(page).getByRole("list").getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(main(page).getByRole("button", { name: "To review (2)" })).toBeVisible();

  await main(page).getByRole("button", { name: "Find possible duplicates" }).click();
  await expect(main(page).getByText("Found 2 new possible duplicates to review.")).toBeVisible();
  await expect(items).toHaveCount(4);

  await items.filter({ hasText: "Mary Zulu" }).getByRole("link").click();
  await expect(main(page).getByRole("heading", { name: "Mary Zulu and Mary Zulu", level: 1 })).toBeVisible();
  await main(page).getByRole("button", { name: "Not the same person" }).click();
  await main(page).getByLabel("Reason").fill("Mother and daughter");
  await main(page).getByRole("alertdialog").getByRole("button", { name: "Not the same person" }).click();
  await expect(main(page).getByText("Reason: Mother and daughter. This pair will not be flagged again.")).toBeVisible();
});

test("a Secretary proposes merging the two existing Joseph records", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.recordsSecretary.email);
  await page.goto("/app/duplicates");
  // The pair of the two seeded records: both Active/Inactive, neither just added.
  await main(page)
    .getByRole("listitem")
    .filter({ hasText: "Active · JM-1" })
    .filter({ hasText: "Inactive" })
    .getByRole("link")
    .click();
  await expect(main(page).getByRole("region", { name: /record/ }).first()).toContainText("Attendance marks");
  await main(page).getByRole("button", { name: "Propose merge" }).click();
  const dialog = main(page).getByRole("alertdialog", { name: "Propose a merge" });
  await dialog.getByRole("radio", { name: /Keep Joseph Mbewe \(Active · JM-1/ }).check();
  await dialog.getByLabel("Why are these the same person?").fill("Same person, recorded twice in 2021");
  await dialog.getByRole("button", { name: "Propose merge" }).click();
  await expect(main(page).getByText("You proposed this merge")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Approve merge" })).toHaveCount(0);
});

test("a second Secretary approves from their notifications, and attendance and ministries move", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.recordsApprover.email);
  await page.goto("/app/notifications");
  await main(page)
    .getByRole("listitem")
    .filter({ hasText: "A merge of duplicate records is waiting for approval" })
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/\/app\/duplicates\/[0-9a-f-]{36}$/);
  await expect(main(page).getByText("A merge is proposed")).toBeVisible();
  await main(page).getByRole("button", { name: "Approve merge" }).click();
  await main(page).getByRole("alertdialog").getByRole("button", { name: "Merge records" }).click();
  await expect(
    main(page).getByText("The records were merged. Moved to the kept record: 1 attendance mark, 1 ministry place."),
  ).toBeVisible();

  // The merged record is read-only and points to the kept one.
  await page.goto(`/app/members/${people.josephAgain.id}`);
  const history = page.getByRole("region", { name: "Membership history" });
  await expect(history.getByText("Status: Inactive → Merged")).toBeVisible();
  await history.getByRole("link", { name: "the record that was kept" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/members/${people.joseph.id}$`));
  await expect(
    page.getByRole("region", { name: "Membership history" }).getByText("Moved here: 1 attendance mark, 1 ministry place."),
  ).toBeVisible();

  // Its other review closed; only the newly added Joseph's pair is left.
  await page.goto("/app/duplicates");
  await expect(main(page).getByRole("button", { name: "To review (1)" })).toBeVisible();
  await expect(main(page).getByRole("listitem")).toContainText("Pending Approval");
});

test("an Auditor reads the queue and decisions without deciding", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.auditor.email);
  await page.goto("/app/duplicates");
  await expect(main(page).getByRole("listitem")).toHaveCount(1);
  await expect(main(page).getByRole("button", { name: "Find possible duplicates" })).toHaveCount(0);
  await main(page).getByRole("button", { name: "Decided" }).click();
  await expect(main(page).getByRole("listitem")).toHaveCount(2);
  await main(page).getByRole("listitem").filter({ hasText: "Merged" }).getByRole("link").click();
  await expect(main(page).getByText("Attendance marks")).toHaveCount(0);
  await expect(main(page).getByRole("region", { name: "Decision" })).toHaveCount(0);
});

test("the database holds the merge, and audit names no one", async () => {
  await asOperator(async (transaction) => {
    const marks = await transaction.attendanceRecord.findMany({
      where: { membershipId: { in: [people.joseph.id, people.josephAgain.id] } },
      select: { sessionId: true, membershipId: true },
    });
    expect(marks.filter(({ membershipId }) => membershipId === people.joseph.id).map(({ sessionId }) => sessionId).sort()).toEqual(
      [...sessions].sort(),
    );
    const places = await transaction.ministryParticipant.findMany({
      where: { membershipId: people.joseph.id, removedAt: null },
      select: { ministryId: true },
    });
    expect(places.map(({ ministryId }) => ministryId).sort()).toEqual([ministries.choir, ministries.youth].sort());
    await expect(transaction.membership.findUniqueOrThrow({ where: { id: people.josephAgain.id } })).resolves.toMatchObject({
      status: "MERGED",
    });
    await expect(transaction.membership.findUniqueOrThrow({ where: { id: addedJoseph } })).resolves.toMatchObject({
      status: "PENDING_APPROVAL",
    });
  });
  const audit = await setup.auditEvent.findMany({
    where: { organizationId: fixture.otherOrganizationId, eventType: { startsWith: "duplicate." } },
    select: { eventType: true, actorAccountId: true, metadata: true },
    orderBy: { occurredAt: "asc" },
  });
  expect(audit.map(({ eventType, actorAccountId }) => [eventType, actorAccountId])).toEqual([
    ["duplicate.flagged", fixture.accounts.recordsSecretary.id],
    ["duplicate.scanned", fixture.accounts.recordsSecretary.id],
    ["duplicate.not_same", fixture.accounts.recordsSecretary.id],
    ["duplicate.merge_proposed", fixture.accounts.recordsSecretary.id],
    ["duplicate.merged", fixture.accounts.recordsApprover.id],
  ]);
  expect(JSON.stringify(audit)).not.toMatch(/Joseph|Mary|Mbewe|Zulu|Mother/);
});
