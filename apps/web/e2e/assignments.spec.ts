import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_EMAIL = "admin@example.test";
const ASSIGNMENTS = "/api/v1/tenants/current/assignments";

const adminRow = {
  id: "a0000000-0000-4000-8000-000000000001",
  userAccountId: "u0000000-0000-4000-8000-000000000001",
  email: ADMIN_EMAIL,
  role: "ORGANIZATION_ADMINISTRATOR",
  createdAt: "2026-11-01T08:00:00.000Z",
};
const pastorRow = {
  id: "a0000000-0000-4000-8000-000000000002",
  userAccountId: "u0000000-0000-4000-8000-000000000002",
  email: "pastor@example.test",
  role: "PASTOR_CHURCH_LEADER",
  createdAt: "2026-11-10T08:00:00.000Z",
};
const secretaryRow = {
  id: "a0000000-0000-4000-8000-000000000003",
  userAccountId: "u0000000-0000-4000-8000-000000000003",
  email: "secretary@example.test",
  role: "MEMBERSHIP_SECRETARY",
  createdAt: "2026-11-30T08:00:00.000Z",
};

const list = (...items: unknown[]) => ({ status: 200, body: { items } });

async function openAssignments(page: Page, stubs: ApiStubs, organizationId: string | null = ORGANIZATION_ID) {
  if (organizationId) {
    await page.addInitScript((id) => {
      window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
    }, organizationId);
  }
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor(ADMIN_EMAIL),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: [
        {
          id: ORGANIZATION_ID,
          tenantId: "33333333-3333-4333-8333-333333333333",
          name: "Grace Chapel",
          type: "CONGREGATION",
          status: "ACTIVE",
          timezone: "Africa/Lusaka",
          role: "ORGANIZATION_ADMINISTRATOR",
          permissions: ["organization.read", "organization.assignment.read"],
        },
      ],
    },
    ...stubs,
  });
  await page.goto("/app/assignments");
  return api;
}

const table = (page: Page) => page.getByRole("table");

test.describe("assignments and roles", () => {
  test("lists roles and protects the administrator's own row", async ({ page }) => {
    await openAssignments(page, { [`GET ${ASSIGNMENTS}`]: list(adminRow, pastorRow) });

    await expect(table(page).getByRole("row")).toHaveCount(3);
    const ownRow = table(page).getByRole("row", { name: new RegExp(ADMIN_EMAIL) });
    await expect(ownRow.getByText("You", { exact: true })).toBeVisible();
    await expect(ownRow.getByRole("button")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Remove Pastor / Church Leader from pastor@example.test" }),
    ).toBeVisible();
  });

  test("assigns a role by email with CSRF protection and refreshes the list", async ({ page }) => {
    const api = await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: [list(adminRow), list(adminRow, secretaryRow)],
      [`POST ${ASSIGNMENTS}`]: { status: 201, body: secretaryRow },
    });

    await page.getByRole("textbox", { name: "Account email", exact: true }).fill("  secretary@example.test ");
    await page.getByRole("combobox", { name: "Role", exact: true }).selectOption("MEMBERSHIP_SECRETARY");
    await page.getByRole("button", { name: "Assign role" }).click();

    await expect(page.getByRole("status").filter({ hasText: "Done" })).toContainText(
      "secretary@example.test now has the Membership Secretary role.",
    );
    await expect(table(page).getByText("secretary@example.test")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Account email", exact: true })).toHaveValue("");

    const post = api.requests.find(({ key }) => key === `POST ${ASSIGNMENTS}`)!;
    expect(post.body).toEqual({ email: "secretary@example.test", role: "MEMBERSHIP_SECRETARY" });
    expect(post.headers["x-csrf-token"]).toBe("test-csrf-token");
    expect(post.headers["x-organization-id"]).toBe(ORGANIZATION_ID);
    expect(api.unexpected).toEqual([]);
  });

  test("explains when no eligible account exists and keeps the input", async ({ page }) => {
    await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: list(adminRow),
      [`POST ${ASSIGNMENTS}`]: { status: 422, body: { statusCode: 422, message: "x" } },
    });

    await page.getByRole("combobox", { name: "Role", exact: true }).selectOption("PASTOR_CHURCH_LEADER");
    await expect(page.getByText(/also requires them to have set up an authenticator/)).toBeVisible();
    await page.getByRole("textbox", { name: "Account email", exact: true }).fill("unknown@example.test");
    await page.getByRole("button", { name: "Assign role" }).click();

    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("No eligible account was found for that email address.");
    await expect(page.getByRole("textbox", { name: "Account email", exact: true })).toHaveValue("unknown@example.test");
    await expect(page.getByRole("textbox", { name: "Account email", exact: true })).toHaveAttribute("aria-invalid", "true");
  });

  test("reports a duplicate assignment clearly", async ({ page }) => {
    await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: list(adminRow, pastorRow),
      [`POST ${ASSIGNMENTS}`]: { status: 409, body: { statusCode: 409, message: "x" } },
    });

    await page.getByRole("textbox", { name: "Account email", exact: true }).fill("pastor@example.test");
    await page.getByRole("combobox", { name: "Role", exact: true }).selectOption("READ_ONLY_AUDITOR");
    await page.getByRole("button", { name: "Assign role" }).click();

    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "already has a role in this organization",
    );
  });

  test("requires confirmation to remove a role and returns focus on cancel", async ({ page }) => {
    const api = await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: [list(adminRow, pastorRow), list(adminRow)],
      [`DELETE ${ASSIGNMENTS}/${pastorRow.id}`]: {
        status: 200,
        body: { id: pastorRow.id, userAccountId: pastorRow.userAccountId, role: pastorRow.role, revokedAt: "2026-11-30T09:00:00.000Z" },
      },
    });

    const remove = page.getByRole("button", { name: "Remove Pastor / Church Leader from pastor@example.test" });
    await remove.click();
    const confirm = page.getByRole("button", { name: "Remove role" });
    await expect(confirm).toBeFocused();
    await expect(page.getByRole("group", { name: /Confirm removing/ })).toContainText(
      "They lose this access on their next request.",
    );

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(remove).toBeFocused();
    expect(api.calls.some((key) => key.startsWith("DELETE"))).toBe(false);

    await remove.click();
    await page.getByRole("button", { name: "Remove role" }).click();

    await expect(page.getByRole("status").filter({ hasText: "Done" })).toContainText(
      "pastor@example.test no longer has the Pastor / Church Leader role.",
    );
    await expect(table(page).getByText("pastor@example.test")).toHaveCount(0);
    const deletion = api.requests.find(({ key }) => key.startsWith("DELETE"))!;
    expect(deletion.headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("explains that the last administrator cannot be removed", async ({ page }) => {
    const otherAdmin = { ...pastorRow, email: "admin2@example.test", role: "ORGANIZATION_ADMINISTRATOR" };
    await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: list(adminRow, otherAdmin),
      [`DELETE ${ASSIGNMENTS}/${otherAdmin.id}`]: { status: 409, body: { statusCode: 409, message: "x" } },
    });

    await page.getByRole("button", { name: /Remove Organization Administrator from admin2/ }).click();
    await page.getByRole("button", { name: "Remove role" }).click();

    await expect(page.getByRole("row", { name: /admin2@example.test/ }).getByRole("alert")).toContainText(
      "This is the last Organization Administrator",
    );
    await expect(page.getByRole("button", { name: "Remove role" })).toBeEnabled();
  });

  test("shows a non-error state to roles that cannot manage assignments", async ({ page }) => {
    await openAssignments(page, {
      [`GET ${ASSIGNMENTS}`]: { status: 403, body: { statusCode: 403, message: "x" } },
    });

    await expect(page.getByRole("main").getByRole("status").filter({ hasText: "Not available for your role" }))
      .toContainText("Managing roles requires the Organization Administrator role");
    await expect(page.getByRole("button", { name: "Assign role" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("asks for an organization when none is selected", async ({ page }) => {
    const api = await openAssignments(page, {}, null);

    await expect(page.getByRole("link", { name: "Choose an organization" })).toHaveAttribute(
      "href",
      "/organizations",
    );
    expect(api.calls).not.toContain(`GET ${ASSIGNMENTS}`);
  });
});
