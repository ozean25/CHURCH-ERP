import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";

const ROLES = {
  administrator: {
    role: "ORGANIZATION_ADMINISTRATOR",
    permissions: [
      "organization.read",
      "member.read",
      "organization.assignment.read",
      "organization.assignment.create",
      "organization.assignment.revoke",
    ],
  },
  secretary: {
    role: "MEMBERSHIP_SECRETARY",
    permissions: ["member.read", "membership.request.read", "transfer.read"],
  },
  member: {
    role: "MEMBER",
    permissions: ["member.read.own", "transfer.read.own", "transfer.initiate.own"],
  },
  auditor: {
    role: "READ_ONLY_AUDITOR",
    permissions: ["organization.read", "member.read"],
  },
} as const;

async function openWorkspace(page: Page, as: keyof typeof ROLES | null) {
  if (as) {
    await page.addInitScript((id) => {
      window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
    }, ORGANIZATION_ID);
  }
  await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor("person@example.test"),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: as
        ? [
            {
              id: ORGANIZATION_ID,
              tenantId: "33333333-3333-4333-8333-333333333333",
              name: "Grace Chapel",
              type: "CONGREGATION",
              status: "ACTIVE",
              timezone: "Africa/Lusaka",
              ...ROLES[as],
            },
          ]
        : [],
    },
  });
  // The profile page loads only the session, so the shell drives the test.
  await page.goto("/app/profile");
  // On small screens the navigation sits behind the menu button.
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) await menu.click();
}

const navLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main workspace" }).getByRole("link", { name, exact: true });

const LIVE_SECTIONS = ["Members", "Transfers", "Assignments and roles"] as const;

test.describe("role-aware navigation", () => {
  const expectations: Array<[keyof typeof ROLES, readonly string[], readonly string[]]> = [
    ["administrator", ["Members", "Assignments and roles"], ["Transfers"]],
    ["secretary", ["Members", "Transfers"], ["Assignments and roles"]],
    ["member", ["Members", "Transfers"], ["Assignments and roles"]],
    ["auditor", ["Members"], ["Transfers", "Assignments and roles"]],
  ];

  for (const [role, shown, hidden] of expectations) {
    test(`a ${role} sees only the live sections their role can use`, async ({ page }) => {
      await openWorkspace(page, role);

      // Hidden first: these assertions wait until the verified permissions load.
      for (const name of hidden) await expect(navLink(page, name)).toHaveCount(0);
      for (const name of shown) await expect(navLink(page, name)).toHaveCount(1);
      // Self-service and preview sections are not permission-filtered.
      await expect(navLink(page, "Membership requests")).toHaveCount(1);
      await expect(navLink(page, "Attendance")).toHaveCount(1);
      await expect(navLink(page, "My profile")).toHaveCount(1);
    });
  }

  test("lists every section while no organization context is known", async ({ page }) => {
    await openWorkspace(page, null);
    for (const name of LIVE_SECTIONS) await expect(navLink(page, name)).toHaveCount(1);
  });
});
