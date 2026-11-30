import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const SECRETARY = [
  "member.read",
  "member.create",
  "member.update",
  "membership.status.manage",
  "membership.history.read",
  "membership.request.read",
];
const ADMINISTRATOR = ["organization.read", "member.read"];

const member = (overrides: Record<string, unknown> = {}) => ({
  id: MEMBER_ID,
  membershipNumber: "GR-7",
  status: "ACTIVE",
  joinedAt: "2019-03-10T00:00:00.000Z",
  endedAt: null,
  person: { id: "p1", givenName: "Ruht", middleName: null, familyName: "Banda", displayName: "Ruht Banda" },
  ...overrides,
});

async function open(page: Page, path: string, permissions: string[], stubs: ApiStubs = {}) {
  await page.addInitScript((id) => {
    window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
  }, ORGANIZATION_ID);
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor("secretary@example.test"),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: [{ id: ORGANIZATION_ID, tenantId: "t", name: "Grace Chapel", type: "CHURCH", status: "ACTIVE", timezone: "Africa/Lusaka", role: "MEMBERSHIP_SECRETARY", permissions }],
    },
    "GET /api/v1/tenants/current/context": {
      status: 200,
      body: { organization: { id: ORGANIZATION_ID }, role: "MEMBERSHIP_SECRETARY", permissions },
    },
    ...stubs,
  });
  await page.goto(path);
  return api;
}

const memberHistory = {
  status: 200,
  body: {
    items: [
      { id: "h2", event: "CORRECTED", fromStatus: null, toStatus: null, changes: { givenName: { from: "Rut", to: "Ruht" } }, reason: "Register check", occurredAt: "2026-11-20T10:00:00.000Z", actorEmail: "secretary@example.test" },
      { id: "h1", event: "CREATED", fromStatus: null, toStatus: "PENDING_APPROVAL", changes: null, reason: null, occurredAt: "2026-11-01T10:00:00.000Z", actorEmail: "other@example.test" },
    ],
  },
};

test.describe("adding a member", () => {
  test("a secretary adds a member who then awaits another secretary's approval", async ({ page }) => {
    const api = await open(page, "/app/members/new", SECRETARY, {
      "POST /api/v1/members": { status: 201, body: member({ status: "PENDING_APPROVAL", person: { id: "p1", givenName: "Ruth", middleName: null, familyName: "Banda", displayName: "Ruth Banda" } }) },
    });

    await page.getByRole("textbox", { name: "Given name", exact: true }).fill(" Ruth ");
    await page.getByRole("textbox", { name: "Family name", exact: true }).fill("Banda");
    await page.getByRole("textbox", { name: "Membership number", exact: true }).fill("GR-7");
    await page.getByLabel("Date joined").fill("2019-03-10");
    await page.getByRole("button", { name: "Add member" }).click();

    await expect(page.getByRole("heading", { name: "Ruth Banda was added" })).toBeVisible();
    await expect(page.getByText("you cannot approve a member you added")).toBeVisible();
    await expect(page.getByRole("link", { name: "View member record" })).toHaveAttribute("href", `/app/members/${MEMBER_ID}`);

    const post = api.requests.find(({ key }) => key === "POST /api/v1/members")!;
    expect(post.body).toEqual({ givenName: "Ruth", middleName: null, familyName: "Banda", membershipNumber: "GR-7", joinedOn: "2019-03-10" });
    expect(post.headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("explains a duplicate membership number and keeps the form", async ({ page }) => {
    await open(page, "/app/members/new", SECRETARY, {
      "POST /api/v1/members": { status: 409, body: { statusCode: 409, message: "x" } },
    });
    await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Ruth");
    await page.getByRole("textbox", { name: "Membership number", exact: true }).fill("GR-7");
    await page.getByRole("button", { name: "Add member" }).click();

    await expect(page.getByRole("main").getByRole("alert")).toContainText("already has that membership number");
    await expect(page.getByRole("textbox", { name: "Given name", exact: true })).toHaveValue("Ruth");
  });

  test("is not offered to roles that cannot add members", async ({ page }) => {
    await open(page, "/app/members/new", ADMINISTRATOR);
    await expect(page.getByText("Only a Membership Secretary can add members.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add member" })).toHaveCount(0);
  });

  test("the directory offers Add member only with member.create", async ({ page }) => {
    const list = { status: 200, body: { items: [], page: 1, pageSize: 25, total: 0 } };
    await open(page, "/app/members", SECRETARY, { "GET /api/v1/members": list });
    await expect(page.getByRole("link", { name: "Add member" })).toHaveAttribute("href", "/app/members/new");
  });
});

test.describe("member record management", () => {
  const recordStubs = (record = member()): ApiStubs => ({
    [`GET /api/v1/members/${MEMBER_ID}`]: { status: 200, body: record },
    [`GET /api/v1/members/${MEMBER_ID}/history`]: memberHistory,
  });

  test("changes status only after a reason and an explicit confirmation", async ({ page }) => {
    const api = await open(page, `/app/members/${MEMBER_ID}`, SECRETARY, {
      ...recordStubs(),
      [`POST /api/v1/members/${MEMBER_ID}/status`]: { status: 200, body: member({ status: "INACTIVE" }) },
    });

    await page.getByRole("button", { name: "Make inactive" }).click();
    const reason = page.getByRole("textbox", { name: "Reason" });
    await expect(reason).toBeFocused();
    const confirm = page.getByRole("button", { name: "Confirm: Make inactive" });
    await expect(confirm).toBeDisabled();
    await reason.fill("Moved to another town");
    await confirm.click();

    await expect.poll(() => api.requests.find(({ key }) => key.endsWith("/status"))?.body).toEqual({
      status: "INACTIVE",
      reason: "Moved to another town",
    });
  });

  test("warns that termination is final", async ({ page }) => {
    await open(page, `/app/members/${MEMBER_ID}`, SECRETARY, recordStubs());
    await page.getByRole("button", { name: "Terminate membership" }).click();
    const statusPanel = page.getByRole("region", { name: "Membership status" });
    await expect(statusPanel.getByRole("note")).toContainText("Termination is final");
    await expect(statusPanel.getByRole("button", { name: "Confirm: Terminate membership" })).toBeDisabled();
  });

  test("offers no status actions for a terminated membership", async ({ page }) => {
    await open(page, `/app/members/${MEMBER_ID}`, SECRETARY, recordStubs(member({ status: "TERMINATED", endedAt: "2026-11-30T00:00:00.000Z" })));
    await expect(page.getByRole("heading", { name: "Ruht Banda" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Reactivate|Make inactive|Terminate/ })).toHaveCount(0);
  });

  test("sends only the corrected fields with the reason", async ({ page }) => {
    const api = await open(page, `/app/members/${MEMBER_ID}`, SECRETARY, {
      ...recordStubs(),
      [`PATCH /api/v1/members/${MEMBER_ID}`]: { status: 200, body: member({ person: { id: "p1", givenName: "Ruth", middleName: null, familyName: "Banda", displayName: "Ruth Banda" } }) },
    });

    await page.getByRole("button", { name: "Correct details" }).click();
    await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Ruth");
    await page.getByRole("textbox", { name: "Reason for the correction" }).fill("Spelling from baptism record");
    await page.getByRole("button", { name: "Save correction" }).click();

    await expect.poll(() => api.requests.find(({ key }) => key.startsWith("PATCH"))?.body).toEqual({
      givenName: "Ruth",
      reason: "Spelling from baptism record",
    });
  });

  test("shows the membership history with reasons and previous values", async ({ page }) => {
    await open(page, `/app/members/${MEMBER_ID}`, SECRETARY, recordStubs());
    const history = page.getByRole("region", { name: "Membership history" });
    await expect(history.getByText("Details corrected: Given name")).toBeVisible();
    await expect(history.getByText("Given name: Rut → Ruht")).toBeVisible();
    await expect(history.getByText("Reason: Register check")).toBeVisible();
    await expect(history.getByText("Member added (pending approval)")).toBeVisible();
  });

  test("gives other roles a read-only record", async ({ page }) => {
    await open(page, `/app/members/${MEMBER_ID}`, ADMINISTRATOR, recordStubs());
    await expect(page.getByText("Only a Membership Secretary can change member records.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Make inactive|Correct details/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Membership history" })).toHaveCount(0);
  });
});

test("the request queue labels members added by staff", async ({ page }) => {
  await open(page, "/app/requests", SECRETARY, {
    "GET /api/v1/membership-requests/mine": { status: 200, body: { items: [], page: 1, pageSize: 25, total: 0 } },
    "GET /api/v1/membership-requests": {
      status: 200,
      body: {
        items: [{ id: MEMBER_ID, organizationId: ORGANIZATION_ID, status: "PENDING_APPROVAL", source: "STAFF_ADDED", submittedAt: "2026-11-30T08:00:00.000Z", joinedAt: null, person: { id: "p1", givenName: "Ruth", middleName: null, familyName: "Banda", displayName: "Ruth Banda" } }],
        page: 1,
        pageSize: 25,
        total: 1,
      },
    },
  });
  await expect(page.getByRole("row", { name: /Ruth Banda/ })).toContainText("Added by staff");
});
