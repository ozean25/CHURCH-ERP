import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const BRANCH_ID = "33333333-3333-4333-8333-333333333331";
const OTHER_ID = "33333333-3333-4333-8333-333333333332";

const ADMINISTRATOR = ["organization.read", "organization.profile.read", "organization.update", "organization.unit.create", "member.read"];
const SECRETARY = ["member.read", "organization.profile.read"];
const MEMBER = ["member.read.own"];

const profile = (overrides: Record<string, unknown> = {}) => ({
  id: ORGANIZATION_ID,
  name: "Grace Chapel",
  type: "CHURCH",
  status: "ACTIVE",
  timezone: "Africa/Lusaka",
  contactEmail: "office@grace.example",
  contactPhone: null,
  address: "Plot 12, Great East Road",
  canEdit: true,
  ...overrides,
});
const unit = (overrides: Record<string, unknown> = {}) => ({
  id: BRANCH_ID,
  name: "Kabwata branch",
  type: "BRANCH",
  status: "ACTIVE",
  youHaveAccess: true,
  ...overrides,
});

async function open(page: Page, permissions: string[], stubs: ApiStubs = {}) {
  await page.addInitScript((id) => {
    if (!window.sessionStorage.getItem("seeded")) {
      window.sessionStorage.setItem("seeded", "1");
      window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
    }
  }, ORGANIZATION_ID);
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor("admin@example.test"),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: [{ id: ORGANIZATION_ID, tenantId: "t", name: "Grace Chapel", type: "CHURCH", status: "ACTIVE", timezone: "Africa/Lusaka", role: "ORGANIZATION_ADMINISTRATOR", permissions }],
    },
    "GET /api/v1/tenants/current/context": { status: 200, body: { organization: { id: ORGANIZATION_ID }, permissions } },
    ...stubs,
  });
  await page.goto("/app/organization");
  return api;
}

const main = (page: Page) => page.getByRole("main");

test.describe("organization settings", () => {
  test("an Administrator edits only what changed, including the time zone", async ({ page }) => {
    const api = await open(page, ADMINISTRATOR, {
      "GET /api/v1/organization/profile": { status: 200, body: profile() },
      "GET /api/v1/organization/units": { status: 200, body: { parent: null, units: [], canCreate: true } },
      "PATCH /api/v1/organization/profile": { status: 200, body: profile({ contactPhone: "+260 97 123 4567", timezone: "Africa/Harare" }) },
    });
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Grace Chapel");
    await expect(main(page).getByText("Church · Active")).toBeVisible();
    await main(page).getByRole("button", { name: "Edit profile" }).click();
    await main(page).getByLabel("Phone").fill("+260 97 123 4567");
    await main(page).getByLabel("Time zone").selectOption("Africa/Harare");
    await expect(main(page).getByText("Changing it changes how every date and time is shown")).toBeVisible();
    await main(page).getByRole("button", { name: "Save profile" }).click();

    await expect(main(page).getByRole("region", { name: "Profile" })).toContainText("Africa/Harare");
    const sent = api.requests.find(({ key }) => key === "PATCH /api/v1/organization/profile")!;
    expect(sent.body).toEqual({ contactPhone: "+260 97 123 4567", timezone: "Africa/Harare" });
    expect(sent.headers["x-csrf-token"]).toBe("test-csrf-token");
    // The page never widens past the screen (screen-reader legend included).
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("creates a branch, lists who can open which unit, and opens one", async ({ page }) => {
    const api = await open(page, ADMINISTRATOR, {
      // After creation the new branch is one of the caller's organizations.
      "GET /api/v1/tenants/available-organizations": {
        status: 200,
        body: [ORGANIZATION_ID, BRANCH_ID].map((id) => ({
          id, tenantId: "t", name: id === BRANCH_ID ? "Kabwata branch" : "Grace Chapel", type: id === BRANCH_ID ? "BRANCH" : "CHURCH",
          status: "ACTIVE", timezone: "Africa/Lusaka", role: "ORGANIZATION_ADMINISTRATOR", permissions: ADMINISTRATOR,
        })),
      },
      "GET /api/v1/dashboard/summary": { status: 200, body: { totalMembers: 0, pendingRequests: 0, activeAssignments: 1, attentionItems: [] } },
      "GET /api/v1/organization/profile": { status: 200, body: profile() },
      "GET /api/v1/organization/units": {
        status: 200,
        body: { parent: null, units: [unit({ id: OTHER_ID, name: "Chelston congregation", type: "CONGREGATION", youHaveAccess: false })], canCreate: true },
      },
      "POST /api/v1/organization/units": {
        status: 201,
        body: {
          parent: null,
          units: [unit({ id: OTHER_ID, name: "Chelston congregation", type: "CONGREGATION", youHaveAccess: false }), unit()],
          canCreate: true,
          createdId: BRANCH_ID,
        },
      },
    });
    const list = main(page).getByRole("list", { name: "Branches and congregations" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("No access");

    await main(page).getByLabel("New branch or congregation").fill("Kabwata branch");
    await main(page).getByLabel("Type").selectOption("BRANCH");
    await main(page).getByRole("button", { name: "Create" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(page.getByText("Kabwata branch created. You are its first administrator.")).toBeAttached();
    expect(api.requests.find(({ key }) => key === "POST /api/v1/organization/units")!.body).toEqual({
      name: "Kabwata branch",
      type: "BRANCH",
      timezone: "Africa/Lusaka",
    });

    await list.getByRole("button", { name: "Open Kabwata branch" }).click();
    await expect(page).toHaveURL(/\/app$/);
    expect(await page.evaluate(() => window.sessionStorage.getItem("church-erp.activeOrganizationId"))).toBe(BRANCH_ID);
  });

  test("explains a name already in use", async ({ page }) => {
    await open(page, ADMINISTRATOR, {
      "GET /api/v1/organization/profile": { status: 200, body: profile() },
      "GET /api/v1/organization/units": { status: 200, body: { parent: null, units: [], canCreate: true } },
      "POST /api/v1/organization/units": { status: 409, body: {} },
    });
    await main(page).getByLabel("New branch or congregation").fill("Grace Chapel");
    await main(page).getByRole("button", { name: "Create" }).click();
    await expect(main(page).getByRole("alert")).toContainText("already uses that name");
    await expect(main(page).getByLabel("New branch or congregation")).toHaveValue("Grace Chapel");
  });

  test("a Secretary reads the profile and units without changing them", async ({ page }) => {
    await open(page, SECRETARY, {
      "GET /api/v1/organization/profile": { status: 200, body: profile({ canEdit: false }) },
      "GET /api/v1/organization/units": { status: 200, body: { parent: null, units: [unit({ youHaveAccess: false })], canCreate: false } },
    });
    await expect(main(page).getByText("office@grace.example")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Edit profile" })).toHaveCount(0);
    await expect(main(page).getByLabel("New branch or congregation")).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: /^Open/ })).toHaveCount(0);
  });

  test("a branch shows the church it belongs to", async ({ page }) => {
    await open(page, ADMINISTRATOR, {
      "GET /api/v1/organization/profile": { status: 200, body: profile({ id: BRANCH_ID, name: "Kabwata branch", type: "BRANCH" }) },
      "GET /api/v1/organization/units": {
        status: 200,
        body: { parent: unit({ id: ORGANIZATION_ID, name: "Grace Chapel", type: "CHURCH" }), units: [], canCreate: false },
      },
    });
    await expect(main(page).getByRole("heading", { name: "Part of" })).toBeVisible();
    await expect(main(page).getByRole("list", { name: "Parent church" })).toContainText("Grace Chapel");
    await expect(main(page).getByLabel("New branch or congregation")).toHaveCount(0);
  });

  test("members neither see the settings in the navigation nor on the page", async ({ page }) => {
    await open(page, MEMBER, {
      "GET /api/v1/organization/profile": { status: 200, body: { id: ORGANIZATION_ID, name: "Grace Chapel", canEdit: false } },
      "GET /api/v1/organization/units": { status: 403, body: {} },
    });
    await expect(main(page).getByText("Organization settings are for church staff.")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main workspace" }).getByRole("link", { name: "Organization settings", exact: true }),
    ).toHaveCount(0);
  });
});
