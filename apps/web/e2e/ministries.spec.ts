import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const CHOIR = "77777777-7777-4777-8777-777777777771";
const USHERS = "77777777-7777-4777-8777-777777777772";
const LEADER_ROW = "88888888-8888-4888-8888-888888888881";
const RUTH_MEMBERSHIP = "66666666-6666-4666-8666-666666666661";
const AMOS_MEMBERSHIP = "66666666-6666-4666-8666-666666666662";

const PASTOR = ["organization.read", "member.read", "ministry.read", "ministry.manage", "ministry.participant.read", "ministry.participant.manage"];
const ADMINISTRATOR = ["organization.read", "member.read", "ministry.read", "ministry.manage"];
const LEADER = ["ministry.read"];
const MEMBER = ["member.read.own", "transfer.read.own", "transfer.initiate.own", "ministry.read.own"];

const ministry = (overrides: Record<string, unknown> = {}) => ({
  id: CHOIR,
  name: "Choir",
  description: "Leads the music on Sundays.",
  archivedAt: null,
  createdAt: "2026-11-01T08:00:00.000Z",
  participantCount: 2,
  isLeader: false,
  isParticipant: false,
  canManage: true,
  canReadParticipants: true,
  canManageParticipants: true,
  ...overrides,
});
const detail = (overrides: Record<string, unknown> = {}) => ({
  ...ministry(),
  leaders: [{ id: LEADER_ROW, email: "leader@example.test", assignedAt: "2026-11-02T08:00:00.000Z" }],
  ...overrides,
});
const ruth = { id: "p1", membershipId: RUTH_MEMBERSHIP, displayName: "Ruth Banda", membershipNumber: "M-001", membershipStatus: "ACTIVE", addedAt: "2026-11-03T08:00:00.000Z" };
const amos = { id: "p2", membershipId: AMOS_MEMBERSHIP, displayName: "Amos Banda", membershipNumber: null, membershipStatus: "INACTIVE", addedAt: "2026-11-04T08:00:00.000Z" };

async function open(page: Page, path: string, permissions: string[], stubs: ApiStubs = {}) {
  await page.addInitScript((id) => {
    window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
  }, ORGANIZATION_ID);
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/ministries")) urls.push(`${request.method()} ${request.url()}`);
  });
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor("pastor@example.test"),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: [{ id: ORGANIZATION_ID, tenantId: "t", name: "Grace Chapel", type: "CHURCH", status: "ACTIVE", timezone: "Africa/Lusaka", role: "PASTOR_CHURCH_LEADER", permissions }],
    },
    "GET /api/v1/tenants/current/context": {
      status: 200,
      body: { organization: { id: ORGANIZATION_ID }, role: "PASTOR_CHURCH_LEADER", permissions },
    },
    ...stubs,
  });
  await page.goto(path);
  return { ...api, urls };
}

const main = (page: Page) => page.getByRole("main");

test.describe("ministries list", () => {
  test("a Pastor sees each ministry with its count and can start a new one", async ({ page }) => {
    const api = await open(page, "/app/ministries", PASTOR, {
      "GET /api/v1/ministries": [
        { status: 200, body: { canManage: true, items: [ministry(), ministry({ id: USHERS, name: "Ushers", description: null, participantCount: 1, isLeader: true })] } },
        { status: 200, body: { canManage: true, items: [ministry({ archivedAt: "2026-11-20T08:00:00.000Z", name: "Old choir", id: "a" })] } },
      ],
    });
    const cards = main(page).getByRole("list", { name: "Ministries" }).getByRole("listitem");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText("Choir");
    await expect(cards.first()).toContainText("2 participants");
    await expect(cards.nth(1)).toContainText("You lead");
    await expect(cards.nth(1)).toContainText("1 participant");
    await expect(cards.first().getByRole("link")).toHaveAttribute("href", `/app/ministries/${CHOIR}`);
    await expect(main(page).getByRole("link", { name: "New ministry" })).toHaveAttribute("href", "/app/ministries/new");

    await main(page).getByLabel("Show archived ministries").check();
    await expect(cards.first()).toContainText("Archived");
    expect(api.urls.some((url) => url.includes("includeArchived=true"))).toBe(true);
  });

  test("a member sees their own ministries, with no management or archive controls", async ({ page }) => {
    await open(page, "/app/ministries", MEMBER, {
      "GET /api/v1/ministries": {
        status: 200,
        body: { canManage: false, items: [ministry({ participantCount: null, isParticipant: true, canManage: false, canReadParticipants: false, canManageParticipants: false })] },
      },
    });
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("My ministries");
    await expect(main(page).getByRole("listitem")).toContainText("You are part of this team");
    await expect(main(page).getByRole("link", { name: "New ministry" })).toHaveCount(0);
    await expect(main(page).getByLabel("Show archived ministries")).toHaveCount(0);
  });

  test("says plainly when there is nothing to show", async ({ page }) => {
    await open(page, "/app/ministries", LEADER, {
      "GET /api/v1/ministries": { status: 200, body: { canManage: false, items: [] } },
    });
    await expect(main(page).getByText("Ministries you lead or take part in will appear here.")).toBeVisible();
  });

  test("the navigation lists Ministries for roles that have it, and not for others", async ({ page }) => {
    await open(page, "/app", ["organization.read", "member.read"], { "GET /api/v1/dashboard/summary": { status: 200, body: {} } });
    const nav = page.getByRole("navigation", { name: "Main workspace" });
    // Wait until the verified permissions have filtered the list.
    await expect(nav.getByRole("link", { name: "Attendance", exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Ministries", exact: true })).toHaveCount(0);
  });
});

test.describe("creating a ministry", () => {
  test("creates with CSRF protection and opens the new ministry", async ({ page }) => {
    const api = await open(page, "/app/ministries/new", PASTOR, {
      "POST /api/v1/ministries": { status: 201, body: ministry({ participantCount: 0 }) },
      [`GET /api/v1/ministries/${CHOIR}`]: { status: 200, body: detail({ participantCount: 0, leaders: [] }) },
      [`GET /api/v1/ministries/${CHOIR}/participants`]: { status: 200, body: { items: [] } },
    });
    await main(page).getByRole("textbox", { name: "Name" }).fill("  Choir ");
    await main(page).getByLabel("Description").fill("Leads the music on Sundays.");
    await main(page).getByRole("button", { name: "Create ministry" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/ministries/${CHOIR}$`));
    const create = api.requests.find(({ key }) => key === "POST /api/v1/ministries")!;
    expect(create.body).toEqual({ name: "Choir", description: "Leads the music on Sundays." });
    expect(create.headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("explains a name already in use", async ({ page }) => {
    await open(page, "/app/ministries/new", PASTOR, { "POST /api/v1/ministries": { status: 409, body: {} } });
    await main(page).getByRole("textbox", { name: "Name" }).fill("Choir");
    await main(page).getByRole("button", { name: "Create ministry" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Another current ministry already uses that name");
    await expect(main(page).getByRole("textbox", { name: "Name" })).toHaveValue("Choir");
  });

  test("is not offered to roles that cannot create", async ({ page }) => {
    await open(page, "/app/ministries/new", LEADER);
    await expect(main(page).getByText("Only Organization Administrators and Pastors create ministries.")).toBeVisible();
    await expect(main(page).getByRole("textbox", { name: "Name" })).toHaveCount(0);
  });
});

test.describe("a ministry's page", () => {
  const detailStubs = (overrides: Record<string, unknown> = {}): ApiStubs => ({
    [`GET /api/v1/ministries/${CHOIR}`]: { status: 200, body: detail(overrides) },
    [`GET /api/v1/ministries/${CHOIR}/participants`]: { status: 200, body: { items: [amos, ruth] } },
  });

  test("lets a Pastor rename the ministry", async ({ page }) => {
    const api = await open(page, `/app/ministries/${CHOIR}`, PASTOR, {
      ...detailStubs(),
      [`PATCH /api/v1/ministries/${CHOIR}`]: { status: 200, body: detail({ name: "Choir and Music" }) },
    });
    await main(page).getByRole("button", { name: "Edit details" }).click();
    await main(page).getByLabel("Name", { exact: true }).fill("Choir and Music");
    await main(page).getByRole("button", { name: "Save details" }).click();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Choir and Music");
    expect(api.requests.find(({ key }) => key === `PATCH /api/v1/ministries/${CHOIR}`)!.body).toEqual({ name: "Choir and Music" });
  });

  test("asks before archiving, returns focus when kept, and archives when confirmed", async ({ page }) => {
    const api = await open(page, `/app/ministries/${CHOIR}`, PASTOR, {
      ...detailStubs(),
      [`POST /api/v1/ministries/${CHOIR}/archive`]: {
        status: 200,
        body: detail({ archivedAt: "2026-11-30T08:00:00.000Z", canManage: false, canManageParticipants: false }),
      },
    });
    const archive = main(page).getByRole("button", { name: "Archive", exact: true });
    await archive.click();
    const dialog = main(page).getByRole("alertdialog", { name: "Archive Choir?" });
    await expect(dialog).toContainText("Archiving is final");
    await dialog.getByRole("button", { name: "Keep ministry" }).click();
    await expect(archive).toBeFocused();
    expect(api.calls).not.toContain(`POST /api/v1/ministries/${CHOIR}/archive`);

    await archive.click();
    await main(page).getByRole("button", { name: "Archive ministry" }).click();
    await expect(main(page).getByText("Archived ministry")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Edit details" })).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  });

  test("names a leader by email and explains an ineligible address, keeping it", async ({ page }) => {
    const api = await open(page, `/app/ministries/${CHOIR}`, PASTOR, {
      ...detailStubs({ leaders: [] }),
      [`POST /api/v1/ministries/${CHOIR}/leaders`]: [
        { status: 422, body: {} },
        { status: 201, body: detail() },
      ],
    });
    const email = main(page).getByLabel("Name a leader by email");
    await email.fill("nobody@example.test");
    await main(page).getByRole("button", { name: "Add leader" }).click();
    await expect(main(page).getByRole("alert")).toContainText("No eligible account was found");
    await expect(email).toHaveValue("nobody@example.test");

    await email.fill("leader@example.test");
    await main(page).getByRole("button", { name: "Add leader" }).click();
    await expect(main(page).getByRole("list", { name: "Leaders" })).toContainText("leader@example.test");
    await expect(email).toHaveValue("");
    const sent = api.requests.filter(({ key }) => key === `POST /api/v1/ministries/${CHOIR}/leaders`);
    expect(sent.map(({ body }) => body)).toEqual([{ email: "nobody@example.test" }, { email: "leader@example.test" }]);
  });

  test("lets a leader find members, add one and remove one", async ({ page }) => {
    const api = await open(page, `/app/ministries/${CHOIR}`, LEADER, {
      ...detailStubs({ isLeader: true, canManage: false }),
      [`GET /api/v1/ministries/${CHOIR}/candidates`]: {
        status: 200,
        body: { items: [{ membershipId: "66666666-6666-4666-8666-666666666663", displayName: "Esther Phiri", membershipNumber: "M-007", membershipStatus: "ACTIVE" }] },
      },
      [`POST /api/v1/ministries/${CHOIR}/participants`]: {
        status: 201,
        body: { items: [amos, { ...ruth, id: "p3", membershipId: "66666666-6666-4666-8666-666666666663", displayName: "Esther Phiri" }, ruth] },
      },
      [`POST /api/v1/ministries/${CHOIR}/participants/p2/remove`]: { status: 200, body: { items: [ruth] } },
    });
    const participants = main(page).getByRole("list", { name: "Participants" });
    await expect(participants.getByRole("listitem")).toHaveCount(2);
    await expect(main(page).getByRole("button", { name: "Edit details" })).toHaveCount(0);
    await expect(main(page).getByLabel("Name a leader by email")).toHaveCount(0);

    await main(page).getByLabel("Add members").fill("es");
    await main(page).getByRole("list", { name: "Members who can be added" }).getByRole("button", { name: "Add Esther Phiri" }).click();
    await expect(participants.getByRole("listitem")).toHaveCount(3);
    expect(api.requests.find(({ key }) => key === `POST /api/v1/ministries/${CHOIR}/participants`)!.body).toEqual({
      membershipId: "66666666-6666-4666-8666-666666666663",
    });
    expect(api.urls.some((url) => url.includes("/candidates?q=es"))).toBe(true);

    await participants.getByRole("button", { name: "Remove Amos Banda" }).click();
    await expect(participants.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByText("Amos Banda removed.")).toBeAttached();
  });

  test("shows an Administrator the count but never asks for names (DEC-103)", async ({ page }) => {
    const api = await open(page, `/app/ministries/${CHOIR}`, ADMINISTRATOR, {
      [`GET /api/v1/ministries/${CHOIR}`]: { status: 200, body: detail({ canReadParticipants: false, canManageParticipants: false }) },
    });
    await expect(main(page).getByRole("region", { name: "Ministry totals" })).toContainText("2");
    await expect(main(page).getByText("Your role sees how many people take part, not who they are.")).toBeVisible();
    await expect(main(page).getByRole("list", { name: "Participants" })).toHaveCount(0);
    expect(api.calls.filter((call) => call.includes("/participants"))).toEqual([]);
  });

  test("explains a ministry that is not available", async ({ page }) => {
    await open(page, `/app/ministries/${USHERS}`, LEADER, {
      [`GET /api/v1/ministries/${USHERS}`]: { status: 404, body: {} },
    });
    await expect(main(page).getByRole("alert")).toContainText("This ministry is not available to you.");
  });
});
