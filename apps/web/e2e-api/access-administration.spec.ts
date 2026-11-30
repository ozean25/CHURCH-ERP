import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./support/constants";
import { connectSetupClient, readFixture, type E2EFixture } from "./support/fixtures";
import { nextAdminTotpCode } from "./support/totp";

/**
 * Real end-to-end: browser → web app → API → PostgreSQL (restricted runtime
 * role, RLS). Nothing is stubbed. Tests run in order and share seeded state.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
let admin: E2EFixture["accounts"]["admin"];
let secretary: E2EFixture["accounts"]["secretary"];
let newcomer: E2EFixture["accounts"]["newcomer"];

// Read after global setup has seeded the database (not at module load).
test.beforeAll(() => {
  fixture = readFixture();
  ({ admin, secretary, newcomer } = fixture.accounts);
});

async function signIn(page: Page, email: string, options: { mfa?: boolean } = {}) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (options.mfa) {
    await page.getByLabel("Authenticator or recovery code").fill(await nextAdminTotpCode());
    await page.getByRole("button", { name: "Verify and sign in" }).click();
  }
  await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
}

async function selectOrganization(page: Page) {
  await page.getByRole("link", { name: "Open organization workspace" }).click();
  await page.getByRole("button", { name: new RegExp(fixture.organizationName) }).click();
  await expect(page.locator(".organization-details").getByText("Access verified")).toBeVisible();
}

const auditEvents = async (eventType: string, targetAccountId: string) => {
  const client = await connectSetupClient();
  try {
    const events = await client.auditEvent.findMany({
      where: { eventType, organizationId: fixture.organizationId, actorAccountId: admin.id },
      select: { metadata: true },
    });
    return events.filter(
      ({ metadata }) =>
        typeof metadata === "object" &&
        metadata !== null &&
        (metadata as Record<string, unknown>).targetAccountId === targetAccountId,
    );
  } finally {
    await client.$disconnect();
  }
};

test("a Membership Secretary signs in and gets exactly their role's access", async ({ page }) => {
  await signIn(page, secretary.email);
  await selectOrganization(page);

  const details = page.locator(".organization-details");
  await expect(details.getByText("membership secretary")).toBeVisible();
  // No organization.read, so no tenant details; another tenant's church is never listed.
  await expect(details.getByText("Tenant", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /E2E Other Church/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page.getByText("The organization summary is not part of your role.")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main workspace" });
  await expect(nav.getByRole("link", { name: "Assignments and roles", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Members", exact: true })).toHaveCount(1);

  // Hidden from the menu, still enforced by the API when reached directly.

  await page.goto("/app/assignments");
  await expect(page.getByRole("main").getByText("Not available for your role")).toBeVisible();
  await expect(page.getByRole("button", { name: "Assign role" })).toHaveCount(0);
});

test("an administrator signs in with MFA, assigns and removes a role, and both are audited", async ({ page }) => {
  await signIn(page, admin.email, { mfa: true });
  await selectOrganization(page);
  await expect(page.locator(".organization-details").getByText("Tenant", { exact: true })).toBeVisible();

  await page.goto("/app/assignments");
  await expect(
    page.getByRole("navigation", { name: "Main workspace" }).getByRole("link", { name: "Assignments and roles", exact: true }),
  ).toHaveCount(1);
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: new RegExp(admin.email) }).getByText("You", { exact: true })).toBeVisible();
  await expect(table.getByText(secretary.email)).toBeVisible();

  const email = page.getByRole("textbox", { name: "Account email", exact: true });
  const role = page.getByRole("combobox", { name: "Role", exact: true });
  const assign = page.getByRole("button", { name: "Assign role" });
  const errorAlert = page.getByRole("main").getByRole("alert");

  // Unknown and ineligible accounts get the same response.
  await email.fill(`nobody-${fixture.runId}@example.test`);
  await role.selectOption("READ_ONLY_AUDITOR");
  await assign.click();
  await expect(errorAlert).toContainText("No eligible account was found");
  await email.fill(newcomer.email);
  await role.selectOption("ORGANIZATION_ADMINISTRATOR");
  await assign.click();
  await expect(errorAlert).toContainText("No eligible account was found");

  // An eligible account and role succeed.
  await role.selectOption("READ_ONLY_AUDITOR");
  await assign.click();
  await expect(page.getByRole("status").filter({ hasText: "Done" })).toContainText(
    `${newcomer.email} now has the Read-only Auditor role.`,
  );
  await expect(table.getByText(newcomer.email)).toBeVisible();
  expect(await auditEvents("organization.assignment.created", newcomer.id)).toHaveLength(1);

  // A second role for the same person is a conflict.
  await email.fill(newcomer.email);
  await role.selectOption("MINISTRY_LEADER");
  await assign.click();
  await expect(errorAlert).toContainText("already has a role in this organization");

  await page.getByRole("button", { name: `Remove Read-only Auditor from ${newcomer.email}` }).click();
  await page.getByRole("button", { name: "Remove role" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Done" })).toContainText(
    `${newcomer.email} no longer has the Read-only Auditor role.`,
  );
  await expect(table.getByText(newcomer.email)).toHaveCount(0);
  expect(await auditEvents("organization.assignment.revoked", newcomer.id)).toHaveLength(1);
});

test("removing a role ends that person's access on their next request", async ({ browser }) => {
  const secretaryContext = await browser.newContext();
  const adminContext = await browser.newContext();
  try {
    const secretaryPage = await secretaryContext.newPage();
    await signIn(secretaryPage, secretary.email);
    await selectOrganization(secretaryPage);

    const adminPage = await adminContext.newPage();
    await signIn(adminPage, admin.email, { mfa: true });
    await selectOrganization(adminPage);
    await adminPage.goto("/app/assignments");
    await adminPage
      .getByRole("button", { name: `Remove Membership Secretary from ${secretary.email}` })
      .click();
    await adminPage.getByRole("button", { name: "Remove role" }).click();
    await expect(adminPage.getByRole("status").filter({ hasText: "Done" })).toBeVisible();

    // The secretary is still signed in, but the organization is gone.
    await secretaryPage.goto("/organizations");
    await expect(
      secretaryPage.getByRole("heading", { name: "No organization access yet" }),
    ).toBeVisible();
  } finally {
    await secretaryContext.close();
    await adminContext.close();
  }
});
