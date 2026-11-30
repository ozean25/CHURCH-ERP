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
