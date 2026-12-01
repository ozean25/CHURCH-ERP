import { expect, test, type Browser, type Page } from "@playwright/test";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { selectOrganization, signIn } from "./support/session";

/**
 * Organization management end to end (DEC-112 to DEC-114): browser → web app
 * → API → PostgreSQL. An Administrator edits the profile and creates a
 * branch, opens it as its first administrator, and sees the church it
 * belongs to; a Secretary of the church sees the branch but cannot open it.
 */
// Authenticator sign-ins may wait for a fresh TOTP step (replay protection).
test.describe.configure({ mode: "serial", timeout: 90_000 });

let fixture: E2EFixture;
const pages: Page[] = [];
const main = (page: Page) => page.getByRole("main");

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

const branchName = () => `Kabwata branch ${fixture.runId}`;

test("an Administrator edits the profile, creates a branch and opens it", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.admin.email, true);
  await page.goto("/app/organization");
  await expect(main(page).getByRole("heading", { name: fixture.organizationName, level: 1 })).toBeVisible();

  await main(page).getByRole("button", { name: "Edit profile" }).click();
  await main(page).getByLabel("Phone").fill("+260 97 123 4567");
  await main(page).getByRole("button", { name: "Save profile" }).click();
  await expect(main(page).getByRole("region", { name: "Profile" })).toContainText("+260 97 123 4567");

  await main(page).getByLabel("New branch or congregation").fill(branchName());
  await main(page).getByRole("button", { name: "Create" }).click();
  const units = main(page).getByRole("list", { name: "Branches and congregations" });
  await expect(units).toContainText(branchName());

  await units.getByRole("button", { name: `Open ${branchName()}` }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/organization");
  await expect(main(page).getByRole("heading", { name: branchName(), level: 1 })).toBeVisible();
  await expect(main(page).getByRole("list", { name: "Parent church" })).toContainText(fixture.organizationName);
});

test("a Secretary of the church sees the branch but has no access to it (DEC-114)", async ({ browser }) => {
  const page = await signedInPage(browser, fixture.accounts.attendanceSecretary.email);
  await page.goto("/app/organization");
  const units = main(page).getByRole("list", { name: "Branches and congregations" });
  await expect(units).toContainText(branchName());
  await expect(units).toContainText("No access");
  await expect(main(page).getByRole("button", { name: "Edit profile" })).toHaveCount(0);
  // The branch is not among the organizations they can choose.
  await page.goto("/organizations");
  await expect(page.getByRole("button", { name: new RegExp(branchName()) })).toHaveCount(0);
});

test("the branch, its relationship and first administrator are stored and audited", async () => {
  const client = await connectSetupClient();
  try {
    const rows = await client.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      const branch = await transaction.organization.findFirstOrThrow({ where: { name: branchName() } });
      const relationship = await transaction.organizationRelationship.findFirstOrThrow({ where: { childOrganizationId: branch.id } });
      const assignments = await transaction.organizationAssignment.findMany({ where: { organizationId: branch.id } });
      return { branch, relationship, assignments };
    });
    expect(rows.branch).toMatchObject({ tenantId: fixture.tenantId, type: "BRANCH", status: "ACTIVE" });
    expect(rows.relationship).toMatchObject({ parentOrganizationId: fixture.organizationId, relationshipType: "OPERATES_BRANCH" });
    expect(rows.assignments.map(({ userAccountId, role }) => [userAccountId, role])).toEqual([
      [fixture.accounts.admin.id, "ORGANIZATION_ADMINISTRATOR"],
    ]);
    const audit = await client.auditEvent.findMany({
      where: { organizationId: fixture.organizationId, eventType: { in: ["organization.profile.updated", "organization.unit.created"] } },
      select: { eventType: true, actorAccountId: true },
      orderBy: { occurredAt: "asc" },
    });
    expect(audit).toEqual([
      { eventType: "organization.profile.updated", actorAccountId: fixture.accounts.admin.id },
      { eventType: "organization.unit.created", actorAccountId: fixture.accounts.admin.id },
    ]);
  } finally {
    await client.$disconnect();
  }
});
