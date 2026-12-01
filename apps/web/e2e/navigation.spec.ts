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
      "attendance.summary.read",
      "duplicate.read",
    ],
  },
  secretary: {
    role: "MEMBERSHIP_SECRETARY",
    permissions: ["member.read", "membership.request.read", "transfer.read", "attendance.summary.read", "duplicate.read", "duplicate.resolve"],
  },
  member: {
    role: "MEMBER",
    permissions: ["member.read.own", "transfer.read.own", "transfer.initiate.own", "announcement.read.own"],
  },
  communications: {
    role: "COMMUNICATIONS_OFFICER",
    permissions: ["organization.read", "announcement.read", "announcement.manage", "event.read", "ministry.read"],
  },
  auditor: {
    role: "READ_ONLY_AUDITOR",
    permissions: ["organization.read", "member.read", "attendance.summary.read", "duplicate.read"],
  },
} as const;

async function openWorkspace(page: Page, as: keyof typeof ROLES | null, isMobile: boolean) {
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
  if (!isMobile) return;
  // On small screens the navigation sits behind the menu button. A click
  // before hydration is lost, so retry until the menu reports it is open
  // (a one-shot isVisible() check made this test flaky).
  const menu = page.getByRole("banner").getByRole("button", { name: /^(Open|Close) navigation$/ });
  await expect(async () => {
    if ((await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass();
}

const navLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main workspace" }).getByRole("link", { name, exact: true });

const LIVE_SECTIONS = ["Members", "Transfers", "Attendance", "Announcements", "Assignments and roles"] as const;

test.describe("role-aware navigation", () => {
  const expectations: Array<[keyof typeof ROLES, readonly string[], readonly string[]]> = [
    ["administrator", ["Members", "Attendance", "Assignments and roles", "Possible duplicates"], ["Transfers", "Announcements"]],
    ["secretary", ["Members", "Transfers", "Attendance", "Possible duplicates"], ["Assignments and roles", "Announcements"]],
    ["member", ["Members", "Transfers", "Announcements"], ["Attendance", "Assignments and roles", "Possible duplicates"]],
    ["auditor", ["Members", "Attendance", "Possible duplicates"], ["Transfers", "Assignments and roles", "Announcements"]],
    ["communications", ["Announcements", "Events", "Ministries"], ["Members", "Transfers", "Attendance", "Assignments and roles", "Possible duplicates"]],
  ];

  for (const [role, shown, hidden] of expectations) {
    test(`a ${role} sees only the live sections their role can use`, async ({ page, isMobile }) => {
      await openWorkspace(page, role, isMobile);

      // Hidden first: these assertions wait until the verified permissions load.
      for (const name of hidden) await expect(navLink(page, name)).toHaveCount(0);
      for (const name of shown) await expect(navLink(page, name)).toHaveCount(1);
      // Self-service sections are not permission-filtered.
      await expect(navLink(page, "Membership requests")).toHaveCount(1);
      // Preview modules were removed (DEC-106).
      await expect(navLink(page, "Communications")).toHaveCount(0);
      await expect(navLink(page, "My profile")).toHaveCount(1);
      await expect(navLink(page, "Notifications")).toHaveCount(1);
    });
  }

  test("lists every section while no organization context is known", async ({ page, isMobile }) => {
    await openWorkspace(page, null, isMobile);
    for (const name of LIVE_SECTIONS) await expect(navLink(page, name)).toHaveCount(1);
  });
});

test.describe("removed preview modules", () => {
  // DEC-106: modules without a live API are not routable at all.
  for (const path of ["/app/communications", "/app/settings", "/app/communications/new", "/app/reports/REP-1", "/platform"]) {
    test(`${path} is not found`, async ({ page }) => {
      await page.route(/\/api\/v1\//, (request) => request.abort());
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "This page is not here." })).toBeVisible();
    });
  }
});
