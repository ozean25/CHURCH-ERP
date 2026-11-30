import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";
const MEMBER_ID = "66666666-6666-4666-8666-666666666661";

const SECRETARY = [
  "member.read",
  "attendance.summary.read",
  "attendance.read",
  "attendance.record",
  "attendance.update",
  "attendance.member.mark",
];
const ADMINISTRATOR = ["organization.read", "member.read", "attendance.summary.read", "attendance.record", "attendance.update"];
const AUDITOR = ["organization.read", "member.read", "attendance.summary.read"];

const session = (overrides: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  gatheringName: "Sunday service",
  occurredOn: "2026-11-29",
  occurredTime: "09:00",
  timeZone: "Africa/Lusaka",
  headcountTotal: 120,
  visitorCount: 8,
  markedMemberCount: 1,
  ...overrides,
});

const summary = {
  from: "2026-11-01",
  to: "2026-11-30",
  timeZone: "Africa/Lusaka",
  sessions: 2,
  headcountTotal: 160,
  visitorCount: 8,
  averageHeadcount: 80,
  byGathering: [
    { gatheringName: "Sunday service", sessions: 1, headcountTotal: 120, averageHeadcount: 120 },
    { gatheringName: "Midweek", sessions: 1, headcountTotal: 40, averageHeadcount: 40 },
  ],
};

const history = [
  { id: "h1", event: "RECORDED", changes: null, reason: null, occurredAt: "2026-11-29T09:30:00.000Z", actorEmail: "secretary@example.test" },
];

async function open(page: Page, path: string, permissions: string[], stubs: ApiStubs = {}) {
  await page.clock.setFixedTime(new Date("2026-11-30T10:00:00.000Z"));
  await page.addInitScript((id) => {
    window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
  }, ORGANIZATION_ID);
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/attendance")) urls.push(request.url());
  });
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
  return { ...api, urls };
}

const main = (page: Page) => page.getByRole("main");

test.describe("attendance overview", () => {
  const overviewStubs: ApiStubs = {
    "GET /api/v1/attendance/summary": { status: 200, body: summary },
    "GET /api/v1/attendance/sessions": { status: 200, body: { items: [session(), session({ id: "s2", gatheringName: "Midweek", occurredOn: "2026-11-25", occurredTime: "18:00", headcountTotal: 40, visitorCount: 0, markedMemberCount: 0 })] } },
  };

  test("shows the month's totals and gatherings, linking to each record", async ({ page }) => {
    const api = await open(page, "/app/attendance", SECRETARY, overviewStubs);

    await expect(main(page).getByText("November 2026")).toBeVisible();
    const totals = main(page).getByRole("region", { name: "Attendance summary" });
    await expect(totals).toContainText("Gatherings2");
    await expect(totals).toContainText("Total headcount160");
    await expect(totals).toContainText("Average per gathering80");
    await expect(main(page).getByRole("link", { name: "Sunday service" })).toHaveAttribute("href", `/app/attendance/${SESSION_ID}`);
    await expect(main(page).getByText("Times are shown in Africa/Lusaka.")).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "By gathering" })).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Record attendance" })).toHaveAttribute("href", "/app/attendance/new");
    expect(api.urls.some((url) => url.includes("/summary?from=2026-11-01&to=2026-11-30"))).toBe(true);
    expect(api.unexpected).toEqual([]);
  });

  test("moves between months", async ({ page }) => {
    const api = await open(page, "/app/attendance", SECRETARY, overviewStubs);
    await expect(main(page).getByText("November 2026")).toBeVisible();
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(main(page).getByText("October 2026")).toBeVisible();
    await expect.poll(() => api.urls.some((url) => url.includes("/sessions?from=2026-10-01&to=2026-10-31"))).toBe(true);
  });

  test("an auditor sees totals but cannot record", async ({ page }) => {
    await open(page, "/app/attendance", AUDITOR, overviewStubs);
    await expect(main(page).getByRole("region", { name: "Attendance summary" })).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Record attendance" })).toHaveCount(0);
  });

  test("says when nothing was recorded", async ({ page }) => {
    await open(page, "/app/attendance", SECRETARY, {
      "GET /api/v1/attendance/summary": { status: 200, body: { ...summary, sessions: 0, headcountTotal: 0, visitorCount: 0, averageHeadcount: 0, byGathering: [] } },
      "GET /api/v1/attendance/sessions": { status: 200, body: { items: [] } },
    });
    await expect(main(page).getByText("No attendance recorded for this period.")).toBeVisible();
  });
});

test.describe("recording attendance", () => {
  test("a secretary records a gathering with members present", async ({ page }) => {
    const api = await open(page, "/app/attendance/new", SECRETARY, {
      "GET /api/v1/members": {
        status: 200,
        body: {
          items: [
            { id: MEMBER_ID, membershipNumber: "GR-1", status: "ACTIVE", joinedAt: null, endedAt: null, person: { id: "p1", givenName: "Ruth", middleName: null, familyName: "Banda", displayName: "Ruth Banda" } },
            { id: "m-ended", membershipNumber: "GR-2", status: "TERMINATED", joinedAt: null, endedAt: null, person: { id: "p2", givenName: "Ruth", middleName: null, familyName: "Phiri", displayName: "Ruth Phiri" } },
          ],
          page: 1,
          pageSize: 10,
          total: 2,
        },
      },
      "POST /api/v1/attendance/sessions": { status: 201, body: session() },
      "GET /api/v1/attendance/sessions/55555555-5555-4555-8555-555555555555": { status: 200, body: { ...session(), members: [{ membershipId: MEMBER_ID, displayName: "Ruth Banda", membershipNumber: "GR-1" }], history } },
    });

    await page.getByLabel("Gathering name").fill(" Sunday service ");
    await page.getByLabel("Date").fill("2026-11-29");
    await page.getByLabel("Start time").fill("09:00");
    await page.getByLabel("Total headcount").fill("120");
    await page.getByLabel("Visitors").fill("8");
    await page.getByLabel("Find members present").fill("Ruth");
    const matches = page.getByRole("list", { name: "Matching members" });
    await expect(matches).toContainText("Ruth Banda");
    // Ended memberships cannot be marked present.
    await expect(matches).not.toContainText("Ruth Phiri");
    await matches.getByRole("button", { name: "Add Ruth Banda" }).click();
    await expect(page.getByRole("list", { name: "Members to mark present" })).toContainText("Ruth Banda");

    await page.getByRole("button", { name: "Record attendance" }).click();
    await expect(page).toHaveURL(`/app/attendance/${SESSION_ID}`);
    await expect(main(page).getByRole("heading", { name: "Sunday service" })).toBeVisible();

    const post = api.requests.find(({ key }) => key === "POST /api/v1/attendance/sessions")!;
    expect(post.body).toEqual({
      gatheringName: "Sunday service",
      occurredOn: "2026-11-29",
      occurredTime: "09:00",
      headcountTotal: 120,
      visitorCount: 8,
      membershipIds: [MEMBER_ID],
    });
    expect(post.headers["x-csrf-token"]).toBe("test-csrf-token");
    expect(post.headers["x-organization-id"]).toBe(ORGANIZATION_ID);
  });

  test("an administrator records totals without a member picker", async ({ page }) => {
    await open(page, "/app/attendance/new", ADMINISTRATOR);
    await expect(page.getByLabel("Total headcount")).toBeVisible();
    await expect(page.getByLabel("Find members present")).toHaveCount(0);
  });

  test("blocks visitors above the headcount before sending", async ({ page }) => {
    const api = await open(page, "/app/attendance/new", ADMINISTRATOR);
    await page.getByLabel("Total headcount").fill("5");
    await page.getByLabel("Visitors").fill("6");
    await expect(main(page).getByRole("alert")).toContainText("cannot be more than the total headcount");
    await expect(page.getByRole("button", { name: "Record attendance" })).toBeDisabled();
    expect(api.calls.filter((key) => key.startsWith("POST"))).toEqual([]);
  });

  test("explains a duplicate gathering", async ({ page }) => {
    await open(page, "/app/attendance/new", ADMINISTRATOR, {
      "POST /api/v1/attendance/sessions": { status: 409, body: { statusCode: 409, message: "x" } },
    });
    await page.getByLabel("Gathering name").fill("Sunday service");
    await page.getByLabel("Date").fill("2026-11-29");
    await page.getByLabel("Start time").fill("09:00");
    await page.getByLabel("Total headcount").fill("120");
    await page.getByRole("button", { name: "Record attendance" }).click();
    await expect(main(page).getByRole("alert")).toContainText("already recorded at that date and time");
    await expect(page.getByLabel("Gathering name")).toHaveValue("Sunday service");
  });

  test("is not offered to an auditor", async ({ page }) => {
    await open(page, "/app/attendance/new", AUDITOR);
    await expect(main(page).getByText("Not available for your role")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record attendance" })).toHaveCount(0);
  });
});

test.describe("an attendance record", () => {
  const detailPath = `GET /api/v1/attendance/sessions/${SESSION_ID}`;

  test("an administrator corrects the headcount with a reason but never sees names", async ({ page }) => {
    const api = await open(page, `/app/attendance/${SESSION_ID}`, ADMINISTRATOR, {
      [detailPath]: [
        { status: 200, body: { ...session(), history } },
        {
          status: 200,
          body: {
            ...session({ headcountTotal: 125 }),
            history: [
              { id: "h2", event: "CORRECTED", changes: { headcountTotal: { from: 120, to: 125 } }, reason: "Recount at the door", occurredAt: "2026-11-30T08:00:00.000Z", actorEmail: "admin@example.test" },
              ...history,
            ],
          },
        },
      ],
      [`PATCH /api/v1/attendance/sessions/${SESSION_ID}`]: { status: 200, body: session({ headcountTotal: 125 }) },
    });

    await expect(main(page).getByRole("heading", { name: "Sunday service" })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "Members present" })).toHaveCount(0);
    await expect(main(page).getByRole("region", { name: "Totals" })).toContainText("Members marked1");

    await page.getByRole("button", { name: "Correct record" }).click();
    await page.getByLabel("Total headcount").fill("125");
    await page.getByLabel("Reason for the correction").fill("Recount at the door");
    await page.getByRole("button", { name: "Save correction" }).click();

    await expect(main(page).getByText("Corrected: Headcount 120 → 125")).toBeVisible();
    await expect(main(page).getByText("Reason: Recount at the door")).toBeVisible();
    const patch = api.requests.find(({ key }) => key.startsWith("PATCH"))!;
    // Only changed fields are sent.
    expect(patch.body).toEqual({ headcountTotal: 125, reason: "Recount at the door" });
  });

  test("a secretary removes a member with a reason", async ({ page }) => {
    const api = await open(page, `/app/attendance/${SESSION_ID}`, SECRETARY, {
      [detailPath]: [
        { status: 200, body: { ...session(), members: [{ membershipId: MEMBER_ID, displayName: "Ruth Banda", membershipNumber: "GR-1" }], history } },
        {
          status: 200,
          body: {
            ...session({ markedMemberCount: 0 }),
            members: [],
            history: [
              { id: "h2", event: "MEMBERS_UPDATED", changes: { removed: 1 }, reason: "Marked in error", occurredAt: "2026-11-30T08:00:00.000Z", actorEmail: "secretary@example.test" },
              ...history,
            ],
          },
        },
      ],
      [`PUT /api/v1/attendance/sessions/${SESSION_ID}/members`]: { status: 200, body: session({ markedMemberCount: 0 }) },
    });

    await page.getByRole("checkbox", { name: "Ruth Banda" }).check();
    const remove = page.getByRole("button", { name: "Remove selected" });
    await expect(remove).toBeDisabled();
    await page.getByLabel("Reason for removing 1 member").fill("Marked in error");
    await remove.click();

    await expect(main(page).getByText("No members marked for this gathering.")).toBeVisible();
    await expect(main(page).getByText("Members present: 1 removed")).toBeVisible();
    const put = api.requests.find(({ key }) => key.startsWith("PUT"))!;
    expect(put.body).toEqual({ remove: [MEMBER_ID], reason: "Marked in error" });
  });

  test("an auditor sees totals and history only", async ({ page }) => {
    await open(page, `/app/attendance/${SESSION_ID}`, AUDITOR, {
      [detailPath]: { status: 200, body: { ...session(), history } },
    });
    await expect(main(page).getByRole("heading", { name: "Attendance history" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Correct record" })).toHaveCount(0);
    await expect(main(page).getByRole("heading", { name: "Members present" })).toHaveCount(0);
  });

  test("explains a record that is not available", async ({ page }) => {
    await open(page, `/app/attendance/${SESSION_ID}`, SECRETARY, {
      [detailPath]: { status: 404, body: { statusCode: 404 } },
    });
    await expect(main(page).getByRole("alert")).toContainText("This attendance record is not available.");
  });
});
