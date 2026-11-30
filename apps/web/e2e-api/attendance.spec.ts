import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Attendance end to end (DEC-091 to DEC-094): browser → web app → API →
 * PostgreSQL, nothing stubbed. A secretary records a gathering and marks a
 * member present, an administrator corrects the totals without ever seeing
 * who attended, and an auditor reads totals only. Steps run in order.
 */
test.describe.configure({ mode: "serial" });

// A fixed past date: the API refuses gatherings more than a day ahead.
const GATHERING = { name: "Sunday service", date: "2026-11-01", time: "09:00" };

let fixture: E2EFixture;
let sessionId = "";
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

test("a secretary records a gathering and marks a current member present", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.attendanceSecretary.email);
  await page.goto("/app/attendance");
  await main(page).getByRole("link", { name: "Record attendance" }).click();

  await page.getByLabel("Gathering name").fill(GATHERING.name);
  await page.getByLabel("Date").fill(GATHERING.date);
  await page.getByLabel("Start time").fill(GATHERING.time);
  await page.getByLabel("Total headcount").fill("40");
  await page.getByLabel("Visitors").fill("5");

  await page.getByLabel("Find members present").fill("Grace");
  const matches = page.getByRole("list", { name: "Matching members" });
  await expect(matches).toContainText(fixture.members.active.displayName);
  // A terminated membership is never offered.
  await expect(matches).not.toContainText(fixture.members.terminated.displayName);
  await matches.getByRole("button", { name: `Add ${fixture.members.active.displayName}` }).click();
  await page.getByRole("button", { name: "Record attendance" }).click();

  await expect(page).toHaveURL(/\/app\/attendance\/[0-9a-f-]{36}$/);
  sessionId = page.url().split("/").pop()!;
  await expect(main(page).getByRole("heading", { name: GATHERING.name, level: 1 })).toBeVisible();
  await expect(main(page).getByRole("list", { name: "Members marked present" })).toContainText(
    fixture.members.active.displayName,
  );
  await expect(main(page).getByRole("region", { name: "Totals" })).toContainText("Members marked1");
});

test("an administrator corrects the headcount but never sees who attended", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.attendanceAdmin.email, true);
  await page.goto(`/app/attendance/${sessionId}`);
  await expect(main(page).getByRole("heading", { name: GATHERING.name, level: 1 })).toBeVisible();
  await expect(main(page).getByRole("region", { name: "Totals" })).toContainText("Members marked1");
  await expect(main(page).getByRole("heading", { name: "Members present" })).toHaveCount(0);
  await expect(main(page)).not.toContainText(fixture.members.active.displayName);

  // 5 visitors + 1 marked member: a headcount of 5 is refused by the
  // database, counting the mark the administrator cannot see.
  await page.getByRole("button", { name: "Correct record" }).click();
  await page.getByLabel("Total headcount").fill("5");
  await page.getByLabel("Reason for the correction").fill("Recount at the door");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(main(page).getByRole("alert")).toContainText("headcount would be less than visitors plus marked members");

  await page.getByLabel("Total headcount").fill("42");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(main(page).getByText("Corrected: Headcount 40 → 42")).toBeVisible();
  await expect(main(page).getByText("Reason: Recount at the door")).toBeVisible();
  await expect(main(page).getByRole("region", { name: "Totals" })).toContainText("Headcount42");
});

test("an auditor reads totals only", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.auditor.email);
  await page.goto("/app/attendance");
  await expect(main(page).getByRole("link", { name: "Record attendance" })).toHaveCount(0);
  await page.getByLabel("From").fill(GATHERING.date);
  await page.getByLabel("To", { exact: true }).fill(GATHERING.date);
  await page.getByRole("button", { name: "Show range" }).click();

  const totals = main(page).getByRole("region", { name: "Attendance summary" });
  await expect(totals).toContainText("Gatherings1");
  await expect(totals).toContainText("Total headcount42");
  await expect(totals).toContainText("Visitors5");

  await main(page).getByRole("link", { name: GATHERING.name }).click();
  await expect(main(page).getByRole("heading", { name: "Attendance history" })).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Correct record" })).toHaveCount(0);
  await expect(main(page)).not.toContainText(fixture.members.active.displayName);

  await page.goto("/app/attendance/new");
  await expect(main(page).getByText("Not available for your role")).toBeVisible();
});

test("history and audit hold counts, never who attended", async () => {
  const client = await connectSetupClient();
  try {
    const events = await client.auditEvent.findMany({
      where: { targetId: sessionId },
      select: { eventType: true, actorAccountId: true, metadata: true },
    });
    expect(events.map(({ eventType }) => eventType).sort()).toEqual(
      ["attendance.session.corrected", "attendance.session.recorded"].sort(),
    );
    expect(events.find(({ eventType }) => eventType === "attendance.session.corrected")?.actorAccountId).toBe(
      fixture.accounts.attendanceAdmin.id,
    );
    const history = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return transaction.attendanceHistory.findMany({ where: { sessionId }, select: { event: true, changes: true } });
    });
    expect(history.map(({ event }) => event).sort()).toEqual(["CORRECTED", "MEMBERS_UPDATED", "RECORDED"]);
    const stored = JSON.stringify([events, history]);
    expect(stored).not.toContain(fixture.members.active.id);
    expect(stored).not.toContain("Mwale");
  } finally {
    await client.$disconnect();
  }
});
