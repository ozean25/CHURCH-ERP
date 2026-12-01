import { expect, test, type Page } from "@playwright/test";
import { stubApi } from "./support/api-stub";

/**
 * Pages follow the sign-in state: signed-out pages send a signed-in person to
 * their workspace, signed-in pages send a signed-out visitor to sign-in, and
 * signing in or out in one tab moves the browser's other tabs along.
 */

const signedOut = { status: 401, body: {} };
const signedInSession = {
  status: 200,
  body: {
    account: { email: "person@example.test", emailVerified: true, mfaEnabled: false },
    csrfToken: "csrf",
    idleExpiresAt: "2026-12-01T10:30:00.000Z",
    absoluteExpiresAt: "2026-12-08T10:00:00.000Z",
  },
};

async function signedInApi(page: Page) {
  return stubApi(page, {
    "GET /api/v1/auth/session": signedInSession,
    "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
  });
}

test.describe("signed-out pages", () => {
  for (const path of ["/", "/register", "/forgot-password", "/login"]) {
    test(`${path} sends someone signed in to their workspace`, async ({ page }) => {
      await signedInApi(page);
      await page.goto(path);
      await expect(page).toHaveURL(/\/organizations$/);
    });
  }

  test("the home page and sign-up stay put for a signed-out visitor", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": signedOut });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("More time for people.");
    await page.goto("/register");
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page).toHaveURL(/\/register$/);
  });

  test("the home page still shows when the API cannot be reached", async ({ page }) => {
    await page.route(/\/api\/v1\//, (route) => route.abort());
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("More time for people.");
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("signed-in pages", () => {
  test("choosing an organization while signed out goes to sign-in and comes back", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": signedOut });
    await page.goto("/organizations");
    await expect(page).toHaveURL(/\/login\?next=%2Forganizations$/);
  });

  test("a workspace address while signed out goes to sign-in", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": signedOut });
    await page.goto("/app/members");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fmembers$/);
  });
});

test.describe("other tabs", () => {
  test("signing out in one tab sends the browser's other workspace tabs to sign-in", async ({ context }) => {
    // One session shared by both tabs, as in a real browser: logout ends it.
    let signedIn = true;
    await context.route(/\/api\/v1\//, async (route) => {
      const request = route.request();
      const cors = {
        "access-control-allow-origin": (await request.headerValue("origin")) ?? "*",
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type, x-csrf-token, x-organization-id",
        "access-control-allow-methods": "GET, POST, OPTIONS",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const key = `${request.method()} ${new URL(request.url()).pathname}`;
      const json = (status: number, body?: unknown) =>
        route.fulfill({
          status,
          headers: { ...cors, "content-type": "application/json" },
          body: body === undefined ? "" : JSON.stringify(body),
        });
      if (key === "POST /api/v1/auth/logout") {
        signedIn = false;
        return json(204);
      }
      if (!signedIn) return json(401, {});
      if (key === "GET /api/v1/auth/session") return json(200, signedInSession.body);
      if (key === "GET /api/v1/tenants/available-organizations") return json(200, []);
      return json(599);
    });
    const first = await context.newPage();
    const second = await context.newPage();
    await second.goto("/organizations");
    // Loaded and listening: this state appears only after the page has run.
    await expect(second.getByRole("heading", { name: "No organization access yet" })).toBeVisible();
    await first.goto("/app/profile");

    await first.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
    await expect(first).toHaveURL(/\/login\?reason=signed-out$/);
    await expect(second).toHaveURL(/\/login\?next=%2Forganizations&reason=signed-out$/);
  });

  test("signing in from another tab moves a sign-up tab into the workspace", async ({ context }) => {
    const signUp = await context.newPage();
    await stubApi(signUp, {
      "GET /api/v1/auth/session": [signedOut, signedInSession],
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
    });
    await signUp.goto("/register");
    await expect(signUp.getByRole("heading", { name: "Create your account" })).toBeVisible();

    // Another tab of the same site announces a successful sign-in.
    const other = await context.newPage();
    await other.route(/\/api\/v1\//, (route) => route.abort());
    await other.goto("/privacy");
    await other.evaluate(() => {
      const channel = new BroadcastChannel("church-erp-auth");
      channel.postMessage({ event: "signed-in", tab: "another-tab" });
      channel.close();
    });

    await expect(signUp).toHaveURL(/\/organizations$/);
  });
});
