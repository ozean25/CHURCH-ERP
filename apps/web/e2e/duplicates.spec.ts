import { expect, test, type Page } from "@playwright/test";
import { sessionFor, stubApi, type ApiStubs } from "./support/api-stub";

const ORGANIZATION_ID = "22222222-2222-4222-8222-222222222222";
const REVIEW = "55555555-5555-4555-8555-555555555551";
const OTHER_REVIEW = "55555555-5555-4555-8555-555555555552";
const GRACE = "44444444-4444-4444-8444-444444444441";
const GRACE_AGAIN = "44444444-4444-4444-8444-444444444442";
const JOHN = "44444444-4444-4444-8444-444444444443";
const JOHN_AGAIN = "44444444-4444-4444-8444-444444444444";

const SECRETARY = ["member.read", "member.create", "member.update", "membership.history.read", "duplicate.read", "duplicate.resolve"];
const ADMINISTRATOR = ["organization.read", "member.read", "duplicate.read"];

const record = (id: string, displayName: string, overrides: Record<string, unknown> = {}) => {
  const [givenName, familyName] = displayName.split(" ");
  return {
    membershipId: id,
    displayName,
    givenName,
    middleName: null,
    familyName,
    status: "ACTIVE",
    membershipNumber: null,
    joinedAt: "2020-01-05T00:00:00.000Z",
    addedAt: "2020-01-05T00:00:00.000Z",
    selfService: false,
    ...overrides,
  };
};
const facts = (overrides: Record<string, unknown> = {}) => ({
  hasSignInAccount: false,
  transferInProgress: false,
  attendanceMarks: 4,
  ministryPlaces: 1,
  keepProblem: null,
  ...overrides,
});
const summary = (overrides: Record<string, unknown> = {}) => ({
  id: REVIEW,
  status: "OPEN",
  source: "ENTRY",
  flaggedAt: "2027-02-20T08:00:00.000Z",
  records: [record(GRACE, "Grace Mwale", { membershipNumber: "GM-1" }), record(GRACE_AGAIN, "Gráce Mwale", { status: "PENDING_APPROVAL", joinedAt: null })],
  keepMembershipId: null,
  proposedByYou: false,
  proposedAt: null,
  decidedAt: null,
  ...overrides,
});
const review = (overrides: Record<string, unknown> = {}) => ({
  ...summary(),
  records: [
    { ...record(GRACE, "Grace Mwale", { membershipNumber: "GM-1" }), ...facts({ attendanceMarks: 12, ministryPlaces: 2 }) },
    {
      ...record(GRACE_AGAIN, "Gráce Mwale", { status: "PENDING_APPROVAL", joinedAt: null, selfService: true }),
      ...facts({ hasSignInAccount: true, attendanceMarks: 0, ministryPlaces: 0, keepProblem: "Keep the approved record: a pending record cannot replace an approved one." }),
    },
  ],
  proposalReason: null,
  decisionReason: null,
  decidedByYou: false,
  closedAt: null,
  can: { decide: true, approve: false, decline: false },
  ...overrides,
});
const proposed = (overrides: Record<string, unknown> = {}) =>
  review({
    status: "MERGE_PROPOSED",
    keepMembershipId: GRACE,
    proposalReason: "Same person, registered online",
    proposedAt: "2027-03-01T09:00:00.000Z",
    can: { decide: false, approve: true, decline: true },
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

const main = (page: Page) => page.getByRole("main");
const list = (items: unknown[], open = items.length, canResolve = true) => ({ status: 200, body: { open, canResolve, items } });
const sent = (api: Awaited<ReturnType<typeof open>>, key: string) => api.requests.find((request) => request.key === key)!;

test.describe("possible duplicates queue", () => {
  test("lists pairs waiting for review and finds more on request", async ({ page }) => {
    const second = summary({
      id: OTHER_REVIEW,
      status: "MERGE_PROPOSED",
      proposedByYou: true,
      records: [record(JOHN, "John Banda"), record(JOHN_AGAIN, "John Banda", { selfService: true })],
    });
    const api = await open(page, "/app/duplicates", SECRETARY, {
      "GET /api/v1/duplicate-reviews": [list([summary(), second]), list([summary(), second, summary({ id: "55555555-5555-4555-8555-555555555553", source: "SCAN" })])],
      "POST /api/v1/duplicate-reviews/scan": { status: 200, body: { flagged: 1 } },
    });
    const items = main(page).getByRole("list").getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText("Grace Mwale");
    await expect(items.first()).toContainText("Gráce Mwale");
    await expect(items.first()).toContainText("Active · GM-1 · added by staff");
    await expect(items.first()).toContainText("Waiting for review");
    await expect(items.first()).toContainText("Flagged when added");
    await expect(items.nth(1)).toContainText("You proposed this merge; another Secretary approves it");
    await expect(items.first().getByRole("link")).toHaveAttribute("href", `/app/duplicates/${REVIEW}`);
    await expect(main(page).getByRole("button", { name: "To review (2)" })).toHaveAttribute("aria-pressed", "true");

    await main(page).getByRole("button", { name: "Find possible duplicates" }).click();
    await expect(main(page).getByRole("status").filter({ hasText: "Found 1 new possible duplicate to review." })).toBeVisible();
    await expect(items).toHaveCount(3);
    expect(sent(api, "POST /api/v1/duplicate-reviews/scan").headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("shows decided reviews, and Administrators read without deciding", async ({ page }) => {
    const api = await open(page, "/app/duplicates", ADMINISTRATOR, {
      "GET /api/v1/duplicate-reviews": [list([], 0, false), list([summary({ status: "NOT_DUPLICATE", decidedAt: "2027-02-25T08:00:00.000Z" })], 0, false)],
    });
    await expect(main(page).getByText("Nothing to review.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Find possible duplicates" })).toHaveCount(0);
    await main(page).getByRole("button", { name: "Decided" }).click();
    await expect(main(page).getByRole("listitem")).toContainText("Not the same person");
    await expect(main(page).getByRole("listitem")).toContainText("Decided 25 Feb 2027");
    expect(api.requests.map(({ key }) => key)).toContain("GET /api/v1/duplicate-reviews");
  });
});

test.describe("reviewing a pair", () => {
  test("shows both records side by side with what a Secretary needs to decide", async ({ page }) => {
    await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, { [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: review() } });
    await expect(main(page).getByRole("heading", { name: "Grace Mwale and Gráce Mwale", level: 1 })).toBeVisible();
    const first = main(page).getByRole("region", { name: "First record" });
    const second = main(page).getByRole("region", { name: "Second record" });
    await expect(first).toContainText("GM-1");
    await expect(first).toContainText("Attendance marks12");
    await expect(first).toContainText("Current ministries2");
    await expect(second).toContainText("Pending Approval");
    await expect(second).toContainText("requested online");
    await expect(second).toContainText("Sign-in accountYes");
    await expect(second.getByRole("link", { name: "Open member record" })).toHaveAttribute("href", `/app/members/${GRACE_AGAIN}`);
  });

  test("records 'not the same person' with a reason", async ({ page }) => {
    const api = await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: review() },
      [`POST /api/v1/duplicate-reviews/${REVIEW}/not-same`]: {
        status: 200,
        body: review({ status: "NOT_DUPLICATE", decisionReason: "Cousins", decidedByYou: true, can: { decide: false, approve: false, decline: false } }),
      },
    });
    await main(page).getByRole("button", { name: "Not the same person" }).click();
    const dialog = main(page).getByRole("alertdialog", { name: "These are different people?" });
    await expect(dialog.getByRole("button", { name: "Not the same person" })).toBeDisabled();
    await dialog.getByLabel("Reason").fill("Cousins");
    await dialog.getByRole("button", { name: "Not the same person" }).click();
    await expect(main(page).getByText("Reason: Cousins. This pair will not be flagged again.")).toBeVisible();
    await expect(main(page).getByRole("region", { name: "Decision" })).toHaveCount(0);
    expect(sent(api, `POST /api/v1/duplicate-reviews/${REVIEW}/not-same`).body).toEqual({ reason: "Cousins" });
  });

  test("proposes a merge, offering only the record that may be kept", async ({ page }) => {
    const api = await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: review() },
      [`POST /api/v1/duplicate-reviews/${REVIEW}/propose`]: {
        status: 200,
        body: proposed({ proposedByYou: true, can: { decide: false, approve: false, decline: true } }),
      },
    });
    await main(page).getByRole("button", { name: "Propose merge" }).click();
    const dialog = main(page).getByRole("alertdialog", { name: "Propose a merge" });
    await expect(dialog.getByRole("radio", { name: /Keep Grace Mwale/ })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: /Keep Gráce Mwale/ })).toBeDisabled();
    await expect(dialog).toContainText("a pending record cannot replace an approved one");
    await dialog.getByLabel("Why are these the same person?").fill("Same person, registered online");
    await dialog.getByRole("button", { name: "Propose merge" }).click();

    await expect(main(page).getByText("You proposed this merge")).toBeVisible();
    await expect(main(page).getByText(/A different Membership Secretary must approve it/)).toBeVisible();
    await expect(main(page).getByRole("region", { name: "First record" })).toContainText("To keep");
    await expect(main(page).getByRole("button", { name: "Approve merge" })).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Withdraw proposal" })).toBeFocused();
    expect(sent(api, `POST /api/v1/duplicate-reviews/${REVIEW}/propose`).body).toEqual({
      keepMembershipId: GRACE,
      reason: "Same person, registered online",
    });
  });

  test("a second Secretary approves the merge and sees what moved", async ({ page }) => {
    const api = await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: proposed() },
      [`POST /api/v1/duplicate-reviews/${REVIEW}/approve`]: {
        status: 200,
        body: {
          review: proposed({ status: "MERGED", decidedAt: "2027-03-01T10:00:00.000Z", decidedByYou: true, can: { decide: false, approve: false, decline: false } }),
          moved: { keptMembershipId: GRACE, mergedMembershipId: GRACE_AGAIN, attendanceMarks: 0, ministryPlaces: 0, membershipNumber: false, signInLink: true },
        },
      },
    });
    await expect(main(page).getByText("A merge is proposed")).toBeVisible();
    await expect(main(page).getByText(/Keep Grace Mwale \(Active, GM-1\)\. Reason: Same person, registered online\./)).toBeVisible();
    await main(page).getByRole("button", { name: "Approve merge" }).click();
    const dialog = main(page).getByRole("alertdialog", { name: "Merge into Grace Mwale's record?" });
    await expect(dialog).toContainText("This cannot be undone.");
    await dialog.getByRole("button", { name: "Merge records" }).click();
    await expect(main(page).getByText("The records were merged. Moved to the kept record: the sign-in account.")).toBeVisible();
    await expect(main(page).getByText(/the other record is now Merged and kept as history/)).toBeVisible();
    expect(sent(api, `POST /api/v1/duplicate-reviews/${REVIEW}/approve`).headers["x-csrf-token"]).toBe("test-csrf-token");
  });

  test("explains a merge the database refuses", async ({ page }) => {
    await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: proposed() },
      [`POST /api/v1/duplicate-reviews/${REVIEW}/approve`]: {
        status: 422,
        body: { statusCode: 422, message: "One of these records has a transfer in progress. Finish or reject it first." },
      },
    });
    await main(page).getByRole("button", { name: "Approve merge" }).click();
    await main(page).getByRole("button", { name: "Merge records" }).click();
    await expect(main(page).getByRole("alert")).toContainText("One of these records has a transfer in progress.");
  });

  test("declines a proposal, reopening the review", async ({ page }) => {
    await open(page, `/app/duplicates/${REVIEW}`, SECRETARY, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: proposed() },
      [`POST /api/v1/duplicate-reviews/${REVIEW}/decline`]: { status: 200, body: review() },
    });
    await main(page).getByRole("button", { name: "Decline", exact: true }).click();
    await main(page).getByRole("button", { name: "Decline merge" }).click();
    await expect(main(page).getByText("Merge declined. The review is open again.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Propose merge" })).toBeVisible();
  });

  test("gives Administrators the pair without decisions or attendance counts", async ({ page }) => {
    const forAdministrator = review({
      records: review().records.map((item) => ({ ...item, attendanceMarks: null, ministryPlaces: null })),
      can: { decide: false, approve: false, decline: false },
    });
    await open(page, `/app/duplicates/${REVIEW}`, ADMINISTRATOR, {
      [`GET /api/v1/duplicate-reviews/${REVIEW}`]: { status: 200, body: forAdministrator },
    });
    await expect(main(page).getByRole("region", { name: "First record" })).toContainText("GM-1");
    await expect(main(page).getByText("Attendance marks")).toHaveCount(0);
    await expect(main(page).getByRole("region", { name: "Decision" })).toHaveCount(0);
  });
});

test.describe("adding a member who may already be recorded", () => {
  const created = {
    id: GRACE_AGAIN,
    membershipNumber: null,
    status: "PENDING_APPROVAL",
    joinedAt: null,
    endedAt: null,
    person: { id: "p2", givenName: "Grace", middleName: null, familyName: "Mwale", displayName: "Grace Mwale" },
  };

  test("warns of matching names, and flags the record when added anyway", async ({ page }) => {
    const api = await open(page, "/app/members/new", SECRETARY, {
      "POST /api/v1/duplicate-reviews/name-check": { status: 200, body: { matches: [record(GRACE, "Grace Mwale", { membershipNumber: "GM-1" })] } },
      "POST /api/v1/members": { status: 201, body: { ...created, possibleDuplicates: 1 } },
    });
    await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Grace");
    await page.getByRole("textbox", { name: "Family name", exact: true }).fill("Mwale");
    await page.getByRole("button", { name: "Add member" }).click();

    const warning = main(page).getByRole("alertdialog", { name: "A current record has a matching name" });
    await expect(warning.getByRole("link", { name: "Grace Mwale" })).toHaveAttribute("href", `/app/members/${GRACE}`);
    await expect(warning).toContainText("Active · GM-1");
    expect(api.calls).not.toContain("POST /api/v1/members");
    expect(sent(api, "POST /api/v1/duplicate-reviews/name-check").body).toEqual({ givenName: "Grace", familyName: "Mwale" });

    await warning.getByRole("button", { name: "Change the details" }).click();
    await expect(page.getByRole("textbox", { name: "Given name", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Add member" }).click();
    await main(page).getByRole("alertdialog").getByRole("button", { name: "Add anyway" }).click();

    await expect(page.getByRole("heading", { name: "Grace Mwale was added" })).toBeVisible();
    await expect(main(page).getByText(/flagged as a possible duplicate of 1 existing record/)).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Review possible duplicates" })).toHaveAttribute("href", "/app/duplicates");
    expect(api.calls.filter((key) => key === "POST /api/v1/members")).toHaveLength(1);
  });

  test("adds straight away when nothing matches", async ({ page }) => {
    const api = await open(page, "/app/members/new", SECRETARY, {
      "POST /api/v1/members": { status: 201, body: { ...created, possibleDuplicates: 0 } },
    });
    await page.getByRole("textbox", { name: "Given name", exact: true }).fill("Grace");
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page.getByRole("heading", { name: "Grace Mwale was added" })).toBeVisible();
    await expect(main(page).getByText(/possible duplicate/)).toHaveCount(0);
    expect(api.calls).toContain("POST /api/v1/duplicate-reviews/name-check");
  });
});

test.describe("a merged member record", () => {
  test("is read-only and its history links to the record that was kept", async ({ page }) => {
    const merged = {
      id: GRACE_AGAIN,
      membershipNumber: null,
      status: "MERGED",
      joinedAt: null,
      endedAt: "2027-03-01T10:00:00.000Z",
      person: { id: "p2", givenName: "Gráce", middleName: null, familyName: "Mwale", displayName: "Gráce Mwale" },
    };
    await open(page, `/app/members/${GRACE_AGAIN}`, SECRETARY, {
      [`GET /api/v1/members/${GRACE_AGAIN}`]: { status: 200, body: merged },
      [`GET /api/v1/members/${GRACE_AGAIN}/history`]: {
        status: 200,
        body: {
          items: [
            {
              id: "h2",
              event: "STATUS_CHANGED",
              fromStatus: "PENDING_APPROVAL",
              toStatus: "MERGED",
              changes: { mergedInto: GRACE, reviewId: REVIEW, membershipNumber: null },
              reason: "Same person, registered online",
              occurredAt: "2027-03-01T10:00:00.000Z",
              actorEmail: "second@example.test",
            },
          ],
        },
      },
    });
    const history = page.getByRole("region", { name: "Membership history" });
    await expect(history.getByText("Status: Pending Approval → Merged")).toBeVisible();
    await expect(history.getByRole("link", { name: "the record that was kept" })).toHaveAttribute("href", `/app/members/${GRACE}`);
    await expect(main(page).getByRole("button", { name: /Correct details|Make inactive|Terminate/ })).toHaveCount(0);
  });

  test("the kept record's history says what moved", async ({ page }) => {
    const kept = {
      id: GRACE,
      membershipNumber: "GM-1",
      status: "ACTIVE",
      joinedAt: "2020-01-05T00:00:00.000Z",
      endedAt: null,
      person: { id: "p1", givenName: "Grace", middleName: null, familyName: "Mwale", displayName: "Grace Mwale" },
    };
    await open(page, `/app/members/${GRACE}`, SECRETARY, {
      [`GET /api/v1/members/${GRACE}`]: { status: 200, body: kept },
      [`GET /api/v1/members/${GRACE}/history`]: {
        status: 200,
        body: {
          items: [
            {
              id: "h3",
              event: "MERGED",
              fromStatus: null,
              toStatus: null,
              changes: { mergedFrom: GRACE_AGAIN, reviewId: REVIEW, attendanceMarks: 3, ministryPlaces: 1, membershipNumber: false, signInLink: true },
              reason: "Same person, registered online",
              occurredAt: "2027-03-01T10:00:00.000Z",
              actorEmail: "second@example.test",
            },
          ],
        },
      },
    });
    const history = page.getByRole("region", { name: "Membership history" });
    await expect(history.getByText("A duplicate record of this person was merged into this one")).toBeVisible();
    await expect(history.getByText(/Moved here: 3 attendance marks, 1 ministry place, the sign-in account\./)).toBeVisible();
    await expect(history.getByRole("link", { name: "See the merged record" })).toHaveAttribute("href", `/app/members/${GRACE_AGAIN}`);
  });
});
