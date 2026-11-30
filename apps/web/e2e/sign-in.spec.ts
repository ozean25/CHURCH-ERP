import { expect, test, type Page } from "@playwright/test";
import { stubApi, type ApiStubs } from "./support/api-stub";

async function openLogin(page: Page, stubs: ApiStubs) {
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": { status: 401, body: { statusCode: 401 } },
    ...stubs,
  });
  await page.goto("/login");
  await page.getByLabel("Email address").fill("person@example.test");
  await page.getByLabel("Password").fill("a long enough password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  return api;
}

test.describe("signing in", () => {
  test("a wrong email or password gets a plain message", async ({ page }) => {
    await openLogin(page, { "POST /api/v1/auth/login": { status: 401, body: { statusCode: 401 } } });
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("The email address or password is not correct.");
    await expect(page.getByRole("main").getByRole("alert")).not.toContainText("Mailtrap");
  });

  test("an unverified account with the right password is told a new link was sent (DEC-095)", async ({ page }) => {
    await openLogin(page, {
      "POST /api/v1/auth/login": {
        status: 403,
        body: { statusCode: 403, code: "EMAIL_NOT_VERIFIED", verificationEmailSent: true },
      },
    });
    await expect(page.getByRole("main").getByRole("alert")).toContainText("not verified yet. We sent you a new verification link");
    await expect(page.getByLabel("Password")).toHaveValue("");
  });

  test("says when a new verification link could not be sent", async ({ page }) => {
    await openLogin(page, {
      "POST /api/v1/auth/login": {
        status: 403,
        body: { statusCode: 403, code: "EMAIL_NOT_VERIFIED", verificationEmailSent: false },
      },
    });
    await expect(page.getByRole("main").getByRole("alert")).toContainText("wait a few minutes and sign in again");
  });
});

const signedIn = { status: 200, body: { account: { email: "person@example.test", emailVerified: true, mfaEnabled: false }, csrfToken: "csrf", idleExpiresAt: "2026-12-01T10:30:00.000Z", absoluteExpiresAt: "2026-12-08T10:00:00.000Z" } };

test.describe("arriving at and leaving sign-in", () => {
  test("someone already signed in goes straight to where they were heading", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": signedIn,
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
    });
    await page.goto("/login?next=%2Fapp%2Fprofile");
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("a next address on another site is ignored", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": signedIn,
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
    });
    await page.goto("/login?next=%2F%2Fevil.example%2F");
    await expect(page).toHaveURL(/\/organizations$/);
  });

  test("signing in returns to the page that asked for it", async ({ page }) => {
    await stubApi(page, {
      "GET /api/v1/auth/session": [{ status: 401, body: {} }, signedIn],
      "POST /api/v1/auth/login": { status: 200, body: { csrfToken: "csrf", expiresAt: "2026-12-08T10:00:00.000Z" } },
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
    });
    await page.goto("/login?next=%2Fapp%2Fprofile");
    await expect(page.getByRole("main").getByRole("status")).toHaveText("Sign in to continue.");
    await page.getByLabel("Email address").fill("person@example.test");
    await page.getByLabel("Password", { exact: true }).fill("a long enough password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("the password can be shown and hidden", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": { status: 401, body: {} } });
    await page.goto("/login");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill("secret passphrase");
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
  });

  test("a signed-out visit to the workspace goes to sign-in and remembers the page", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": { status: 401, body: {} } });
    await page.goto("/app/profile");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fprofile$/);
  });

  test("signing out from the workspace ends the session and forgets the organization", async ({ page }) => {
    await page.addInitScript(() => {
      if (!window.sessionStorage.getItem("seeded")) {
        window.sessionStorage.setItem("seeded", "1");
        window.sessionStorage.setItem("church-erp.activeOrganizationId", "22222222-2222-4222-8222-222222222222");
      }
    });
    const api = await stubApi(page, {
      "GET /api/v1/auth/session": [signedIn, signedIn, signedIn, { status: 401, body: {} }],
      "GET /api/v1/tenants/available-organizations": { status: 200, body: [] },
      "POST /api/v1/auth/logout": { status: 204 },
    });
    await page.goto("/app/profile");
    await page.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out$/);
    await expect(page.getByRole("main").getByRole("status")).toHaveText("You have been signed out.");
    const logout = api.requests.find(({ key }) => key === "POST /api/v1/auth/logout")!;
    expect(logout.headers["x-csrf-token"]).toBe("csrf");
    expect(await page.evaluate(() => window.sessionStorage.getItem("church-erp.activeOrganizationId"))).toBeNull();
  });
});

test.describe("registration", () => {
  test("guides password length and explains a breached password", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/registration/request": { status: 400, body: { statusCode: 400, code: "PASSWORD_BREACHED" } },
    });
    await page.goto("/register");
    await page.getByLabel("Email address").fill("new@example.test");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill("password");
    await expect(page.getByText("At least 15 characters (8 so far)")).toBeVisible();
    await password.fill("password1234567890");
    await page.getByLabel("Confirm password").fill("password1234567890");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("appeared in a data breach");
  });
});
