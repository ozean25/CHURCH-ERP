import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const HARVEST = "99999999-9999-4999-8999-999999999991";
const REHEARSAL = "99999999-9999-4999-8999-999999999992";
const COPY = "99999999-9999-4999-8999-999999999993";
const CHOIR = "77777777-7777-4777-8777-777777777771";

const PASTOR = ["organization.read", "member.read", "event.read", "event.manage"];
const LEADER = ["ministry.read", "event.read"];
const MEMBER = ["member.read.own", "event.read.own"];

const event = (overrides: Record<string, unknown> = {}) => ({
  id: HARVEST,
  title: "Harvest thanksgiving",
  venue: "Main hall",
  startsOn: "2027-03-07",
  startTime: "09:00",
  endsOn: "2027-03-07",
  endTime: "11:30",
  timeZone: "Africa/Lusaka",
  audience: "CHURCH",
  ministry: null,
  status: "PUBLISHED",
  canManage: true,
  ...overrides,
});
const detail = (overrides: Record<string, unknown> = {}) => ({
  ...event(),
  description: "Bring produce to share.",
  publishedAt: "2027-02-20T08:00:00.000Z",
  cancelledAt: null,
  cancelReason: null,
  createdAt: "2027-02-19T08:00:00.000Z",
  ...overrides,
});
const rehearsal = event({
  id: REHEARSAL,
  title: "Choir rehearsal",
  venue: null,
  startTime: "14:00",
  endTime: "16:00",
  audience: "MINISTRY",
  ministry: { id: CHOIR, name: "Choir" },
  status: "DRAFT",
});

async function open(page: Page, path: string, permissions: string[], stubs: ApiStubs = {}) {
  await page.clock.setFixedTime(new Date("2027-03-01T10:00:00"));
  await page.addInitScript((id) => {
    window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
  }, ORGANIZATION_ID);
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/events")) urls.push(`${request.method()} ${request.url()}`);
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
const list = (items: unknown[], creatable = { churchWide: true, ministries: [{ id: CHOIR, name: "Choir" }] }) => ({
  status: 200,
  body: { timeZone: "Africa/Lusaka", creatable, items },
});

test.describe("events list", () => {
  test("groups upcoming events by day with their time, venue and audience", async ({ page }) => {
    const api = await open(page, "/app/events", PASTOR, {
      "GET /api/v1/events": [list([event(), rehearsal]), list([])],
    });
    const day = main(page).getByRole("region", { name: "Sunday, 7 March 2027" });
    await expect(day.getByRole("listitem")).toHaveCount(2);
    await expect(day.getByRole("listitem").first()).toContainText("Harvest thanksgiving");
    await expect(day.getByRole("listitem").first()).toContainText("09:00–11:30 · Main hall");
    await expect(day.getByRole("listitem").first()).toContainText("Whole church");
    await expect(day.getByRole("listitem").nth(1)).toContainText("Draft");
    await expect(day.getByRole("listitem").nth(1)).toContainText("Choir");
    await expect(day.getByRole("link", { name: /Harvest thanksgiving/ })).toHaveAttribute("href", `/app/events/${HARVEST}`);
    await expect(main(page).getByRole("link", { name: "New event" })).toBeVisible();
    expect(api.urls[0]).toContain("from=2027-03-01&to=2028-02-29");

    await main(page).getByRole("button", { name: "Past" }).click();
    await expect(main(page).getByRole("button", { name: "Past" })).toHaveAttribute("aria-pressed", "true");
    await expect(main(page).getByText("No events in the past year.")).toBeVisible();
    expect(api.urls.at(-1)).toContain("from=2026-03-01&to=2027-02-28");
  });

  test("members see their events, without planning controls", async ({ page }) => {
    await open(page, "/app/events", MEMBER, {
      "GET /api/v1/events": list([event({ canManage: false })], { churchWide: false, ministries: [] }),
    });
    await expect(main(page).getByText("Events for the whole church and for the ministries you take part in.")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "New event" })).toHaveCount(0);
    await expect(main(page).getByRole("listitem")).toContainText("Harvest thanksgiving");
  });

  test("shows a cancelled event struck through and labelled", async ({ page }) => {
    await open(page, "/app/events", PASTOR, {
      "GET /api/v1/events": list([event({ status: "CANCELLED", canManage: false })]),
    });
    await expect(main(page).getByRole("listitem")).toContainText("Cancelled");
  });
});

test.describe("planning an event", () => {
  test("a ministry leader can plan only for their ministry, and saves a draft", async ({ page }) => {
    const api = await open(page, "/app/events/new", LEADER, {
      "GET /api/v1/events": list([], { churchWide: false, ministries: [{ id: CHOIR, name: "Choir" }] }),
      "POST /api/v1/events": { status: 201, body: { ...detail(), ...rehearsal, description: null } },
      [`GET /api/v1/events/${REHEARSAL}`]: { status: 200, body: { ...detail(), ...rehearsal, description: null } },
    });
    const audience = main(page).getByLabel("Who is it for?");
    await expect(audience.getByRole("option")).toHaveText(["Choir (ministry)"]);
    await main(page).getByRole("textbox", { name: "Title" }).fill(" Choir rehearsal ");
    await main(page).getByLabel("Starts on").fill("2027-03-07");
    await main(page).getByLabel("Start time").fill("14:00");
    await main(page).getByLabel("End time").fill("16:00");
    await main(page).getByRole("button", { name: "Save draft" }).click();

    await expect(page).toHaveURL(new RegExp(`/app/events/${REHEARSAL}$`));
    const sent = api.requests.find(({ key }) => key === "POST /api/v1/events")!;
    expect(sent.body).toEqual({
      title: "Choir rehearsal",
      description: null,
      venue: null,
      startsOn: "2027-03-07",
      startTime: "14:00",
      endsOn: "2027-03-07",
      endTime: "16:00",
      audience: "MINISTRY",
      ministryId: CHOIR,
    });
    expect(sent.headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("says when the end is not after the start, and will not save", async ({ page }) => {
    await open(page, "/app/events/new", PASTOR, { "GET /api/v1/events": list([]) });
    await expect(main(page).getByLabel("Who is it for?").getByRole("option")).toHaveText(["Whole church", "Choir (ministry)"]);
    await main(page).getByRole("textbox", { name: "Title" }).fill("Backwards");
    await main(page).getByLabel("End time").fill("08:00");
    await expect(main(page).getByRole("alert")).toHaveText("The event must end after it starts.");
    await expect(main(page).getByRole("button", { name: "Save draft" })).toBeDisabled();
  });

  test("is not offered to roles that cannot plan events", async ({ page }) => {
    await open(page, "/app/events/new", MEMBER, {
      "GET /api/v1/events": list([], { churchWide: false, ministries: [] }),
    });
    await expect(main(page).getByText("Administrators, Pastors and ministry leaders plan events.")).toBeVisible();
  });
});

test.describe("an event's page", () => {
  test("publishes a draft after saying who will see it", async ({ page }) => {
    const api = await open(page, `/app/events/${REHEARSAL}`, LEADER, {
      [`GET /api/v1/events/${REHEARSAL}`]: { status: 200, body: { ...detail(), ...rehearsal } },
      [`POST /api/v1/events/${REHEARSAL}/publish`]: { status: 200, body: { ...detail(), ...rehearsal, status: "PUBLISHED" } },
    });
    await expect(main(page).getByText("Only staff who plan or oversee events can see it until it is published.")).toBeVisible();
    await main(page).getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = main(page).getByRole("alertdialog", { name: "Publish Choir rehearsal?" });
    await expect(dialog).toContainText("Members taking part in Choir will see it.");
    await dialog.getByRole("button", { name: "Not yet" }).click();
    await expect(main(page).getByRole("button", { name: "Edit" })).toBeFocused();
    expect(api.calls).not.toContain(`POST /api/v1/events/${REHEARSAL}/publish`);

    await main(page).getByRole("button", { name: "Publish", exact: true }).click();
    await main(page).getByRole("button", { name: "Publish event" }).click();
    await expect(main(page).getByText("Only staff who plan")).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  });

  test("cancels only with a reason, then shows the reason and no actions", async ({ page }) => {
    const api = await open(page, `/app/events/${HARVEST}`, PASTOR, {
      [`GET /api/v1/events/${HARVEST}`]: { status: 200, body: detail() },
      [`POST /api/v1/events/${HARVEST}/cancel`]: {
        status: 200,
        body: detail({ status: "CANCELLED", cancelReason: "Rain expected", cancelledAt: "2027-03-01T10:00:00.000Z", canManage: false }),
      },
    });
    await main(page).getByRole("button", { name: "Cancel event" }).click();
    const confirm = main(page).getByRole("alertdialog", { name: "Cancel Harvest thanksgiving?" });
    await expect(confirm.getByRole("button", { name: "Cancel event" })).toBeDisabled();
    await confirm.getByLabel("Reason").fill("Rain expected");
    await confirm.getByRole("button", { name: "Cancel event" }).click();

    await expect(main(page).getByText("This event was cancelled")).toBeVisible();
    await expect(main(page).getByText("Reason: Rain expected.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Edit" })).toHaveCount(0);
    expect(api.requests.find(({ key }) => key === `POST /api/v1/events/${HARVEST}/cancel`)!.body).toEqual({ reason: "Rain expected" });
  });

  test("edits send only what changed", async ({ page }) => {
    const api = await open(page, `/app/events/${HARVEST}`, PASTOR, {
      [`GET /api/v1/events/${HARVEST}`]: { status: 200, body: detail() },
      [`PATCH /api/v1/events/${HARVEST}`]: { status: 200, body: detail({ venue: "Garden", startTime: "10:00" }) },
    });
    await main(page).getByRole("button", { name: "Edit" }).click();
    // Screen-reader-only labels must not widen the page (they once did on phones).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await main(page).getByLabel("Venue").fill("Garden");
    await main(page).getByLabel("Start time").fill("10:00");
    await main(page).getByRole("button", { name: "Save changes" }).click();
    await expect(main(page).getByText("10:00–11:30").first()).toBeVisible();
    expect(api.requests.find(({ key }) => key === `PATCH /api/v1/events/${HARVEST}`)!.body).toEqual({
      venue: "Garden",
      startTime: "10:00",
    });
  });

  test("duplicates into a new draft and opens it", async ({ page }) => {
    await open(page, `/app/events/${HARVEST}`, PASTOR, {
      [`GET /api/v1/events/${HARVEST}`]: { status: 200, body: detail() },
      [`POST /api/v1/events/${HARVEST}/duplicate`]: { status: 201, body: detail({ id: COPY, status: "DRAFT", publishedAt: null }) },
      [`GET /api/v1/events/${COPY}`]: { status: 200, body: detail({ id: COPY, status: "DRAFT", publishedAt: null }) },
    });
    await main(page).getByRole("button", { name: "Duplicate" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/events/${COPY}$`));
    await expect(main(page).getByText("Draft", { exact: true }).first()).toBeVisible();
  });

  test("shows a member the details without any planning actions", async ({ page }) => {
    await open(page, `/app/events/${HARVEST}`, MEMBER, {
      [`GET /api/v1/events/${HARVEST}`]: { status: 200, body: detail({ canManage: false }) },
    });
    await expect(main(page).getByText("Bring produce to share.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: /Edit|Publish|Cancel event|Duplicate/ })).toHaveCount(0);
  });
});
