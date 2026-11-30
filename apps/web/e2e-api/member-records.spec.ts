import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Member record management end to end (DEC-087 to DEC-090): browser → web app
 * → API → PostgreSQL, nothing stubbed. One secretary adds a member, a second
 * approves it, then the record is corrected, made inactive, reactivated and
 * terminated. Steps run in order and share state.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
let memberId = "";
let adderPage: Page;
let approverPage: Page;

async function signedInPage(browser: Browser, email: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  await selectOrganization(page, fixture.organizationName);
  return page;
}

test.beforeAll(async ({ browser }) => {
  fixture = readFixture();
  adderPage = await signedInPage(browser, fixture.accounts.recordsSecretary.email);
  approverPage = await signedInPage(browser, fixture.accounts.recordsApprover.email);
});

test.afterAll(async () => {
  await adderPage?.context().close();
  await approverPage?.context().close();
});

const statusPanel = (page: Page) => page.getByRole("region", { name: "Membership status" });

async function changeStatus(page: Page, action: string, reason: string, expectedStatus: string) {
  await statusPanel(page).getByRole("button", { name: action }).click();
  await statusPanel(page).getByRole("textbox", { name: "Reason" }).fill(reason);
  await statusPanel(page).getByRole("button", { name: `Confirm: ${action}` }).click();
  await expect(page.locator(".workspace-page-heading .workspace-status")).toHaveText(expectedStatus);
}

test("a secretary adds a member, who waits for approval", async () => {
  const page = adderPage;
  await page.goto("/app/members");
  await page.getByRole("link", { name: "Add member" }).click();
  await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Ruht");
  await page.getByRole("textbox", { name: "Family name", exact: true }).fill("Banda");
  await page.getByRole("textbox", { name: "Membership number", exact: true }).fill(`E2E-${fixture.runId}`);
  await page.getByLabel("Date joined").fill("2019-03-10");
  await page.getByRole("button", { name: "Add member" }).click();

  await expect(page.getByRole("heading", { name: "Ruht Banda was added" })).toBeVisible();
  await page.getByRole("link", { name: "View member record" }).click();
  await expect(page).toHaveURL(/\/app\/members\/[0-9a-f-]{36}$/);
  memberId = page.url().split("/").pop()!;
  await expect(page.locator(".workspace-page-heading .workspace-status")).toHaveText("Pending Approval");
  // Pending members are decided in the request queue, not here.
  await expect(statusPanel(page)).toHaveCount(0);
});

test("the secretary who added the member cannot approve it", async () => {
  const page = adderPage;
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto(`/app/requests/${memberId}`);
  await expect(page.getByText(/Added by staff/)).toBeVisible();
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("a member you added");
  await expect(page.getByText("Pending Approval").first()).toBeVisible();
});

test("a second secretary sees it in the queue and approves it", async () => {
  const page = approverPage;
  await page.goto("/app/requests");
  const row = page.getByRole("row", { name: /Ruht Banda/ });
  await expect(row).toContainText("Added by staff");
  await row.getByRole("link", { name: "Ruht Banda" }).click();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Approve request" }).click();
  await expect(page.locator(".workspace-page-heading").getByText("Active")).toBeVisible();

  // The staff-entered join date is kept on approval.
  await page.goto(`/app/members/${memberId}`);
  await expect(page.getByRole("definition").filter({ hasText: "10 Mar 2019" })).toBeVisible();
});

test("the record is corrected with the previous value kept in history", async () => {
  const page = adderPage;
  await page.goto(`/app/members/${memberId}`);
  await page.getByRole("button", { name: "Correct details" }).click();
  await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Ruth");
  await page.getByRole("textbox", { name: "Reason for the correction" }).fill("Spelling from baptism record");
  await page.getByRole("button", { name: "Save correction" }).click();

  await expect(page.getByRole("heading", { name: "Ruth Banda", level: 1 })).toBeVisible();
  const history = page.getByRole("region", { name: "Membership history" });
  await expect(history.getByText("Given name: Ruht → Ruth")).toBeVisible();
});

test("the membership moves through inactive and back, then is terminated for good", async () => {
  const page = adderPage;
  await page.goto(`/app/members/${memberId}`);
  await changeStatus(page, "Make inactive", "Moved to another town", "Inactive");
  await changeStatus(page, "Reactivate", "Returned to the congregation", "Active");
  await changeStatus(page, "Terminate membership", "Member asked to end membership", "Terminated");
  await expect(statusPanel(page)).toHaveCount(0);
});

test("history and audit record every step", async () => {
  const page = adderPage;
  await page.goto(`/app/members/${memberId}`);
  const entries = page.getByRole("region", { name: "Membership history" }).getByRole("listitem");
  // Added, approved, corrected, inactive, reactivated, terminated (the refused
  // self-approval writes nothing).
  await expect(entries).toHaveCount(6);
  await expect(entries.first()).toContainText("Status: Active → Terminated");
  await expect(entries.first()).toContainText("Reason: Member asked to end membership");
  await expect(entries.last()).toContainText("Member added (pending approval)");

  const client = await connectSetupClient();
  try {
    const events = await client.auditEvent.findMany({
      where: { targetId: memberId },
      select: { eventType: true, actorAccountId: true },
    });
    expect(events.map(({ eventType }) => eventType).sort()).toEqual(
      [
        "membership.record.created",
        "membership.request.approved",
        "membership.record.corrected",
        "membership.status.changed",
        "membership.status.changed",
        "membership.status.changed",
      ].sort(),
    );
    expect(events.find(({ eventType }) => eventType === "membership.request.approved")?.actorAccountId).toBe(
      fixture.accounts.recordsApprover.id,
    );
  } finally {
    await client.$disconnect();
  }
});
