import { expect, test } from "@playwright/test";
import { signedInSession, stubApi } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const TENANT_ID = "33333333-3333-4333-8333-333333333333";

const organization = {
  id: ORGANIZATION_ID,
  tenantId: TENANT_ID,
  name: "Grace Chapel",
  type: "CONGREGATION",
  status: "ACTIVE",
  timezone: "Africa/Lusaka",
};

function availableAs(role: string, permissions: string[]) {
  return { status: 200, body: [{ ...organization, role, permissions }] };
}

function contextAs(role: string, permissions: string[], id = ORGANIZATION_ID) {
  return {
    status: 200,
    body: { organization: { ...organization, id }, role, permissions },
  };
}

const SECRETARY_PERMISSIONS = ["member.read", "membership.request.read"];
const MEMBER_PERMISSIONS = ["member.read.own", "transfer.read.own", "transfer.initiate.own"];
const ADMIN_PERMISSIONS = ["organization.read", "member.read"];

async function chooseOrganization(page: import("@playwright/test").Page) {
  await page.goto("/organizations");
  await page.getByRole("button", { name: /Grace Chapel/ }).click();
}

test.describe("organization selection", () => {
  test("a Membership Secretary can verify and open their organization", async ({ page }) => {
    const api = await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": availableAs(
        "MEMBERSHIP_SECRETARY",
        SECRETARY_PERMISSIONS,
      ),
      "GET /api/v1/tenants/current/context": contextAs(
        "MEMBERSHIP_SECRETARY",
        SECRETARY_PERMISSIONS,
      ),
    });

    await chooseOrganization(page);

    const details = page.locator(".organization-details");
    await expect(details.getByText("Access verified")).toBeVisible();
    await expect(details.getByText("membership secretary")).toBeVisible();
    // Tenant details need organization.read, which this role lacks.
    await expect(details.getByText("Tenant", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open workspace" })).toHaveAttribute(
      "href",
      "/app",
    );
    expect(api.calls).not.toContain("GET /api/v1/tenants/current");
    expect(api.unexpected).toEqual([]);
  });

  test("a member with a linked membership can verify their organization", async ({ page }) => {
    const api = await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": availableAs("MEMBER", MEMBER_PERMISSIONS),
      "GET /api/v1/tenants/current/context": contextAs("MEMBER", MEMBER_PERMISSIONS),
    });

    await chooseOrganization(page);

    const details = page.locator(".organization-details");
    await expect(details.getByText("Access verified")).toBeVisible();
    await expect(details.locator("dd", { hasText: /^member$/ })).toBeVisible();
    expect(api.unexpected).toEqual([]);
  });

  test("tenant details appear only for roles with organization.read", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": availableAs(
        "ORGANIZATION_ADMINISTRATOR",
        ADMIN_PERMISSIONS,
      ),
      "GET /api/v1/tenants/current/context": contextAs(
        "ORGANIZATION_ADMINISTRATOR",
        ADMIN_PERMISSIONS,
      ),
      "GET /api/v1/tenants/current": {
        status: 200,
        body: { id: TENANT_ID, name: "Grace Fellowship", status: "ACTIVE" },
      },
    });

    await chooseOrganization(page);

    const details = page.locator(".organization-details");
    await expect(details.getByText("Access verified")).toBeVisible();
    await expect(details.getByText("Grace Fellowship")).toBeVisible();
    await expect(details.getByText("organization administrator")).toBeVisible();
  });

  test("a context response for a different organization is not accepted", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": availableAs(
        "MEMBERSHIP_SECRETARY",
        SECRETARY_PERMISSIONS,
      ),
      "GET /api/v1/tenants/current/context": contextAs(
        "MEMBERSHIP_SECRETARY",
        SECRETARY_PERMISSIONS,
        "99999999-9999-4999-8999-999999999999",
      ),
    });

    await chooseOrganization(page);

    // Scoped to the page content: Next.js also renders an empty
    // route-announcer element with role="alert".
    await expect(
      page.getByRole("main").getByRole("alert"),
    ).toContainText("We could not verify access to this organization");
    await expect(page.getByText("Access verified")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  });

  test("an account without any access sees the empty state", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
    });

    await page.goto("/organizations");

    await expect(page.getByRole("heading", { name: "No organization access yet" })).toBeVisible();
    await expect(page.getByText(/linked church membership/)).toBeVisible();
  });
});

test.describe("workspace dashboard", () => {
  test("a role without the organization summary sees a non-error state", async ({ page }) => {
    await page.addInitScript((organizationId) => {
      window.sessionStorage.setItem("church-erp.activeOrganizationId", organizationId);
    }, ORGANIZATION_ID);
    await stubApi(page, {
      "GET /api/v1/auth/session": signedInSession,
      "GET /api/v1/tenants/available-organizations": availableAs(
        "MEMBERSHIP_SECRETARY",
        SECRETARY_PERMISSIONS,
      ),
      "GET /api/v1/dashboard/summary": {
        status: 403,
        body: { statusCode: 403, code: "FORBIDDEN", message: "This action is not authorized." },
      },
    });

    await page.goto("/app");

    await expect(
      page.getByText("The organization summary is not part of your role."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(page.getByText("Not included in your role").first()).toBeVisible();
  });
});
