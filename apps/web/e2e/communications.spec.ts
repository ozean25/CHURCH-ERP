import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ORGANIZATION_ID = "33333333-3333-4333-8333-333333333333";
const NEWS = "88888888-8888-4888-8888-888888888881";
const DRAFT = "88888888-8888-4888-8888-888888888882";
const CHOIR = "77777777-7777-4777-8777-777777777771";
const EVENT_ID = "99999999-9999-4999-8999-999999999991";
const N1 = "66666666-6666-4666-8666-666666666661";
const N2 = "66666666-6666-4666-8666-666666666662";
const N3 = "66666666-6666-4666-8666-666666666663";

const OFFICER = ["organization.read", "announcement.read", "announcement.manage", "event.read", "ministry.read"];
const LEADER = ["ministry.read", "event.read", "announcement.read"];
const MEMBER = ["member.read.own", "announcement.read.own"];

const announcement = (overrides: Record<string, unknown> = {}) => ({
  id: NEWS,
  title: "Harvest week",
  audience: "CHURCH",
  ministry: null,
  status: "PUBLISHED",
  emailRequested: false,
  publishedAt: "2027-02-20T08:00:00.000Z",
  createdAt: "2027-02-19T08:00:00.000Z",
  canManage: true,
  excerpt: "Bring produce on Sunday.",
  ...overrides,
});
const detail = (overrides: Record<string, unknown> = {}) => {
  const { excerpt: _excerpt, ...rest } = announcement();
  void _excerpt;
  return { ...rest, body: "Bring produce on Sunday.\nThe children will lead songs.", withdrawnAt: null, withdrawReason: null, ...overrides };
};
const draft = (overrides: Record<string, unknown> = {}) =>
  detail({ id: DRAFT, title: "Choir retreat", audience: "MINISTRY", ministry: { id: CHOIR, name: "Choir" }, status: "DRAFT", publishedAt: null, ...overrides });

const list = (items: unknown[], creatable = { churchWide: true, staff: true, ministries: [{ id: CHOIR, name: "Choir" }] }) => ({
  status: 200,
  body: { creatable, items },
});

async function open(page: Page, path: string, permissions: string[], stubs: ApiStubs = {}) {
  await page.clock.setFixedTime(new Date("2027-03-01T10:00:00"));
  await page.addInitScript((id) => {
    if (!window.sessionStorage.getItem("church-erp.activeOrganizationId")) {
      window.sessionStorage.setItem("church-erp.activeOrganizationId", id);
    }
  }, ORGANIZATION_ID);
  const organization = (id: string, name: string) => ({
    id,
    tenantId: "t",
    name,
    type: "CHURCH",
    status: "ACTIVE",
    timezone: "Africa/Lusaka",
    role: "COMMUNICATIONS_OFFICER",
    permissions,
  });
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": sessionFor("officer@example.test"),
    "GET /api/v1/tenants/available-organizations": {
      status: 200,
      body: [organization(ORGANIZATION_ID, "Grace Chapel"), organization(OTHER_ORGANIZATION_ID, "Hope Assembly")],
    },
    "GET /api/v1/tenants/current/context": {
      status: 200,
      body: { organization: { id: ORGANIZATION_ID }, role: "COMMUNICATIONS_OFFICER", permissions },
    },
    ...stubs,
  });
  await page.goto(path);
  return api;
}

const main = (page: Page) => page.getByRole("main");

test.describe("announcements list", () => {
  test("shows drafts apart from published news, with audience and status", async ({ page }) => {
    await open(page, "/app/announcements", OFFICER, {
      "GET /api/v1/announcements": list([
        announcement({ id: DRAFT, title: "Choir retreat", audience: "MINISTRY", ministry: { id: CHOIR, name: "Choir" }, status: "DRAFT", publishedAt: null }),
        announcement(),
        announcement({ id: N3, title: "Old notice", status: "WITHDRAWN", canManage: false }),
      ]),
    });
    const drafts = main(page).getByRole("region", { name: "Drafts" });
    await expect(drafts.getByRole("listitem")).toHaveCount(1);
    await expect(drafts.getByRole("listitem")).toContainText("Draft");
    await expect(drafts.getByRole("listitem")).toContainText("Choir");
    const published = main(page).getByRole("region", { name: "Published" });
    await expect(published.getByRole("listitem")).toHaveCount(2);
    await expect(published.getByRole("listitem").first()).toContainText("Whole church");
    await expect(published.getByRole("listitem").first()).toContainText("Bring produce on Sunday.");
    await expect(published.getByRole("listitem").nth(1)).toContainText("Withdrawn");
    await expect(published.getByRole("link", { name: /Harvest week/ })).toHaveAttribute("href", `/app/announcements/${NEWS}`);
    await expect(main(page).getByRole("link", { name: "New announcement" })).toBeVisible();
  });

  test("members read their announcements, without writing controls", async ({ page }) => {
    await open(page, "/app/announcements", MEMBER, {
      "GET /api/v1/announcements": list([announcement({ canManage: false })], { churchWide: false, staff: false, ministries: [] }),
    });
    await expect(main(page).getByText("News for the whole church and for the ministries you take part in.")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "New announcement" })).toHaveCount(0);
    await expect(main(page).getByRole("listitem")).toContainText("Harvest week");
  });
});

test.describe("writing an announcement", () => {
  test("offers the officer every audience and saves a draft with email requested", async ({ page }) => {
    const api = await open(page, "/app/announcements/new", OFFICER, {
      "GET /api/v1/announcements": list([]),
      "POST /api/v1/announcements": { status: 201, body: detail({ status: "DRAFT", audience: "STAFF", publishedAt: null, emailRequested: true }) },
      [`GET /api/v1/announcements/${NEWS}`]: { status: 200, body: detail({ status: "DRAFT", audience: "STAFF", publishedAt: null, emailRequested: true }) },
    });
    const audience = main(page).getByLabel("Who is it for?");
    await expect(audience.getByRole("option")).toHaveText(["Whole church", "Staff only", "Choir (ministry)"]);
    await audience.selectOption("STAFF");
    const save = main(page).getByRole("button", { name: "Save draft" });
    await expect(save).toBeDisabled();
    await main(page).getByRole("textbox", { name: "Title" }).fill("  Staff meeting moved ");
    await main(page).getByRole("textbox", { name: "Message" }).fill("  Now on Thursday at 18:00.  ");
    await main(page).getByRole("checkbox", { name: /Also send by email/ }).check();
    await save.click();

    await expect(page).toHaveURL(new RegExp(`/app/announcements/${NEWS}$`));
    await expect(main(page).getByText("Staff of this church · also sent by email")).toBeVisible();
    const sent = api.requests.find(({ key }) => key === "POST /api/v1/announcements")!;
    expect(sent.body).toEqual({ title: "Staff meeting moved", body: "Now on Thursday at 18:00.", emailRequested: true, audience: "STAFF" });
    expect(sent.headers["x-csrf-token"]).toBe("test-csrf-token");
    expect(sent.headers["x-organization-id"]).toBe(ORGANIZATION_ID);
  });

  test("lets a ministry leader write only to their ministry", async ({ page }) => {
    const api = await open(page, "/app/announcements/new", LEADER, {
      "GET /api/v1/announcements": list([], { churchWide: false, staff: false, ministries: [{ id: CHOIR, name: "Choir" }] }),
      "POST /api/v1/announcements": { status: 201, body: draft() },
      [`GET /api/v1/announcements/${DRAFT}`]: { status: 200, body: draft() },
    });
    await expect(main(page).getByLabel("Who is it for?").getByRole("option")).toHaveText(["Choir (ministry)"]);
    await main(page).getByRole("textbox", { name: "Title" }).fill("Choir retreat");
    await main(page).getByRole("textbox", { name: "Message" }).fill("Saturday at the lake.");
    await main(page).getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/announcements/${DRAFT}$`));
    expect(api.requests.find(({ key }) => key === "POST /api/v1/announcements")!.body).toEqual({
      title: "Choir retreat",
      body: "Saturday at the lake.",
      emailRequested: false,
      audience: "MINISTRY",
      ministryId: CHOIR,
    });
  });

  test("is not offered to roles that cannot write", async ({ page }) => {
    await open(page, "/app/announcements/new", MEMBER, {
      "GET /api/v1/announcements": list([], { churchWide: false, staff: false, ministries: [] }),
    });
    await expect(main(page).getByText(/Administrators, Pastors, Communications Officers and ministry leaders/)).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Save draft" })).toHaveCount(0);
  });
});

test.describe("an announcement's page", () => {
  test("publishes a draft after saying who is notified and emailed", async ({ page }) => {
    const api = await open(page, `/app/announcements/${DRAFT}`, LEADER, {
      [`GET /api/v1/announcements/${DRAFT}`]: { status: 200, body: draft({ emailRequested: true }) },
      [`POST /api/v1/announcements/${DRAFT}/publish`]: {
        status: 200,
        body: draft({ emailRequested: true, status: "PUBLISHED", publishedAt: "2027-03-01T10:00:00.000Z" }),
      },
    });
    await expect(main(page).getByText("Only people who may write announcements can see it until it is published.")).toBeVisible();
    await expect(main(page).getByText("The children will lead songs.", { exact: false })).toBeVisible();
    await main(page).getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = main(page).getByRole("alertdialog", { name: "Publish Choir retreat?" });
    await expect(dialog).toContainText("People taking part in Choir and its leaders will be notified, and emailed unless they turned announcement emails off.");
    await dialog.getByRole("button", { name: "Not yet" }).click();
    await expect(main(page).getByRole("button", { name: "Edit" })).toBeFocused();
    expect(api.calls).not.toContain(`POST /api/v1/announcements/${DRAFT}/publish`);

    await main(page).getByRole("button", { name: "Publish", exact: true }).click();
    await main(page).getByRole("button", { name: "Publish announcement" }).click();
    await expect(main(page).getByText(/^Published .* · Choir$/)).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Withdraw" })).toBeFocused();
  });

  test("edits a draft, sending only what changed", async ({ page }) => {
    const api = await open(page, `/app/announcements/${DRAFT}`, LEADER, {
      [`GET /api/v1/announcements/${DRAFT}`]: { status: 200, body: draft() },
      [`PATCH /api/v1/announcements/${DRAFT}`]: { status: 200, body: draft({ title: "Choir retreat (updated)" }) },
    });
    await main(page).getByRole("button", { name: "Edit" }).click();
    await main(page).getByRole("textbox", { name: "Title" }).fill("Choir retreat (updated)");
    await main(page).getByRole("button", { name: "Save changes" }).click();
    await expect(main(page).getByRole("heading", { name: "Choir retreat (updated)", level: 1 })).toBeVisible();
    expect(api.requests.find(({ key }) => key === `PATCH /api/v1/announcements/${DRAFT}`)!.body).toEqual({ title: "Choir retreat (updated)" });
  });

  test("withdraws only with a reason, then shows the reason and no actions", async ({ page }) => {
    const api = await open(page, `/app/announcements/${NEWS}`, OFFICER, {
      [`GET /api/v1/announcements/${NEWS}`]: { status: 200, body: detail() },
      [`POST /api/v1/announcements/${NEWS}/withdraw`]: {
        status: 200,
        body: detail({ status: "WITHDRAWN", withdrawReason: "Wrong date", withdrawnAt: "2027-03-01T10:00:00.000Z", canManage: false }),
      },
    });
    await expect(main(page).getByRole("button", { name: "Edit" })).toHaveCount(0);
    await main(page).getByRole("button", { name: "Withdraw" }).click();
    const confirm = main(page).getByRole("alertdialog", { name: "Withdraw Harvest week?" });
    await expect(confirm).toContainText("Emails already sent cannot be recalled.");
    await expect(confirm.getByRole("button", { name: "Withdraw announcement" })).toBeDisabled();
    await confirm.getByLabel("Reason").fill("Wrong date");
    await confirm.getByRole("button", { name: "Withdraw announcement" }).click();
    await expect(main(page).getByText("This announcement was withdrawn")).toBeVisible();
    await expect(main(page).getByText("Reason: Wrong date.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Withdraw" })).toHaveCount(0);
    expect(api.requests.find(({ key }) => key === `POST /api/v1/announcements/${NEWS}/withdraw`)!.body).toEqual({ reason: "Wrong date" });
  });

  test("explains a change that is no longer possible", async ({ page }) => {
    await open(page, `/app/announcements/${DRAFT}`, LEADER, {
      [`GET /api/v1/announcements/${DRAFT}`]: { status: 200, body: draft() },
      [`POST /api/v1/announcements/${DRAFT}/publish`]: { status: 409, body: {} },
    });
    await main(page).getByRole("button", { name: "Publish", exact: true }).click();
    await main(page).getByRole("button", { name: "Publish announcement" }).click();
    await expect(main(page).getByRole("alert")).toContainText("already published or withdrawn");
  });
});

/* Notifications ------------------------------------------------------------------ */

const notification = (overrides: Record<string, unknown> = {}) => ({
  id: N1,
  organizationId: ORGANIZATION_ID,
  organizationName: "Grace Chapel",
  category: "ANNOUNCEMENT",
  title: "Harvest week",
  body: "Bring produce on Sunday.",
  link: `/app/announcements/${NEWS}`,
  createdAt: "2027-03-01T09:00:00.000Z",
  readAt: null,
  ...overrides,
});
const inbox = (items: unknown[], unread: number) => ({ status: 200, body: { unread, items } });

test.describe("notifications", () => {
  test("the bell shows the unread count and leads to the inbox", async ({ page }) => {
    await open(page, "/app/announcements", OFFICER, {
      "GET /api/v1/announcements": list([]),
      "GET /api/v1/notifications/unread-count": { status: 200, body: { unread: 3 } },
      "GET /api/v1/notifications": inbox([notification()], 3),
    });
    const bell = page.getByRole("banner").getByRole("link", { name: "Notifications, 3 unread" });
    await expect(bell).toBeVisible();
    await bell.click();
    await expect(page).toHaveURL(/\/app\/notifications$/);
    await expect(main(page).getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  });

  test("lists updates from every church, and marks them read", async ({ page }) => {
    const api = await open(page, "/app/notifications", OFFICER, {
      "GET /api/v1/notifications/unread-count": { status: 200, body: { unread: 2 } },
      "GET /api/v1/notifications": inbox(
        [
          notification(),
          notification({ id: N2, organizationId: OTHER_ORGANIZATION_ID, organizationName: "Hope Assembly", category: "EVENT", title: "Cancelled: Youth camp", body: null, link: `/app/events/${EVENT_ID}` }),
          notification({ id: N3, category: "ROLE", title: "You were given the Secretary role", body: null, link: null, readAt: "2027-02-28T09:00:00.000Z" }),
        ],
        2,
      ),
      [`POST /api/v1/notifications/${N1}/read`]: { status: 200, body: { unread: 1 } },
      "POST /api/v1/notifications/read-all": { status: 200, body: { unread: 0 } },
    });
    const items = main(page).getByRole("list").getByRole("listitem");
    await expect(items).toHaveCount(3);
    await expect(items.first()).toContainText("Unread: Harvest week");
    await expect(items.first()).toContainText("Announcement · Grace Chapel");
    await expect(items.nth(1)).toContainText("Event · Hope Assembly");
    await expect(items.nth(2)).not.toContainText("Unread");
    await expect(items.nth(2).getByRole("link")).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: "Notifications, 2 unread" })).toBeVisible();

    await main(page).getByRole("button", { name: 'Mark "Harvest week" as read' }).click();
    await expect(items.first()).not.toContainText("Unread");
    await expect(page.getByRole("banner").getByRole("link", { name: "Notifications, 1 unread" })).toBeVisible();
    expect(api.requests.find(({ key }) => key === `POST /api/v1/notifications/${N1}/read`)!.headers["x-csrf-token"]).toBe("test-csrf-token");

    await main(page).getByRole("button", { name: "Mark all as read" }).click();
    await expect(main(page).getByText("Unread:")).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
  });

  test("opening an update from the selected church marks it read and goes there", async ({ page }) => {
    const api = await open(page, "/app/notifications", OFFICER, {
      "GET /api/v1/notifications": inbox([notification()], 1),
      [`POST /api/v1/notifications/${N1}/read`]: { status: 200, body: { unread: 0 } },
      [`GET /api/v1/announcements/${NEWS}`]: { status: 200, body: detail() },
    });
    await main(page).getByRole("link", { name: /Harvest week/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/announcements/${NEWS}$`));
    await expect(main(page).getByRole("heading", { name: "Harvest week", level: 1 })).toBeVisible();
    expect(api.calls).toContain(`POST /api/v1/notifications/${N1}/read`);
  });

  test("opening an update from another church selects that church first", async ({ page }) => {
    const api = await open(page, "/app/notifications", OFFICER, {
      "GET /api/v1/notifications": inbox([notification({ organizationId: OTHER_ORGANIZATION_ID, organizationName: "Hope Assembly" })], 1),
      [`POST /api/v1/notifications/${N1}/read`]: { status: 200, body: { unread: 0 } },
      [`GET /api/v1/announcements/${NEWS}`]: { status: 200, body: detail() },
    });
    await main(page).getByRole("link", { name: /Harvest week/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/announcements/${NEWS}$`));
    await expect(main(page).getByRole("heading", { name: "Harvest week", level: 1 })).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.getItem("church-erp.activeOrganizationId"))).toBe(OTHER_ORGANIZATION_ID);
    await expect(page.getByRole("banner")).toContainText("Hope Assembly");
    const read = api.requests.filter(({ key }) => key === `GET /api/v1/announcements/${NEWS}`);
    expect(read.at(-1)!.headers["x-organization-id"]).toBe(OTHER_ORGANIZATION_ID);
  });

  test("never turns a link outside the workspace into a link", async ({ page }) => {
    await open(page, "/app/notifications", OFFICER, {
      "GET /api/v1/notifications": inbox(
        [notification({ link: "https://phish.example/app" }), notification({ id: N2, title: "Second", link: "//phish.example/app/events" })],
        2,
      ),
    });
    await expect(main(page).getByRole("listitem")).toHaveCount(2);
    await expect(main(page).getByRole("list").getByRole("link")).toHaveCount(0);
  });

  test("shows an empty unread filter as caught up", async ({ page }) => {
    const api = await open(page, "/app/notifications", OFFICER, {
      "GET /api/v1/notifications": [inbox([notification({ readAt: "2027-02-28T09:00:00.000Z" })], 0), inbox([], 0)],
    });
    await expect(main(page).getByRole("listitem")).toHaveCount(1);
    await main(page).getByRole("button", { name: "Unread" }).click();
    await expect(main(page).getByText("You are all caught up.")).toBeVisible();
    expect(api.requests.filter(({ key }) => key === "GET /api/v1/notifications")).toHaveLength(2);
  });
});

test.describe("notification emails", () => {
  test("saves the categories to email from Account security", async ({ page }) => {
    const api = await open(page, "/app/security", OFFICER, {
      "GET /api/v1/auth/session": {
        status: 200,
        body: {
          account: { email: "officer@example.test", emailVerified: true, mfaEnabled: false },
          csrfToken: "test-csrf-token",
          idleExpiresAt: "2027-03-01T10:30:00.000Z",
          absoluteExpiresAt: "2027-03-08T10:00:00.000Z",
        },
      },
      "GET /api/v1/auth/sessions": { status: 200, body: { items: [] } },
      "GET /api/v1/account/email-preferences": { status: 200, body: { announcementEmails: true, eventEmails: true } },
      "PUT /api/v1/account/email-preferences": { status: 200, body: { announcementEmails: false, eventEmails: true } },
    });
    const section = main(page).getByRole("region", { name: "Notification emails" });
    const save = section.getByRole("button", { name: "Save email preferences" });
    await expect(section.getByRole("checkbox", { name: /Announcements/ })).toBeChecked();
    await expect(save).toBeDisabled();
    await section.getByRole("checkbox", { name: /Announcements/ }).uncheck();
    await save.click();
    await expect(section.getByRole("status")).toHaveText("Email preferences saved.");
    await expect(save).toBeDisabled();
    const sent = api.requests.find(({ key }) => key === "PUT /api/v1/account/email-preferences")!;
    expect(sent.body).toEqual({ announcementEmails: false, eventEmails: true });
    expect(sent.headers["x-csrf-token"]).toBe("test-csrf-token");
  });
});
