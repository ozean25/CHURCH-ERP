import { expect, test } from "@playwright/test";
import { stubApi } from "./support/api-stub";

/**
 * Emailed links carry a one-time token. The pages remove it from the address
 * bar, and must still use it afterwards.
 */
const TOKEN = "a".repeat(43);

test.describe("emailed authentication links", () => {
  test("a verification link verifies the email", async ({ page }) => {
    const api = await stubApi(page, {
      "POST /api/v1/auth/registration/complete": { status: 200, body: { message: "ok" } },
    });
    await page.goto(`/verify-email?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/verify-email$/);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Your email is verified");
    expect(api.requests.find(({ key }) => key.endsWith("registration/complete"))?.body).toEqual({ token: TOKEN });
  });

  test("a password reset link resets the password", async ({ page }) => {
    const api = await stubApi(page, {
      "POST /api/v1/auth/password-recovery/complete": { status: 200, body: { message: "ok" } },
    });
    await page.goto(`/reset-password?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/reset-password$/);
    await page.getByLabel("New password", { exact: true }).fill("a long enough new password");
    await page.getByLabel("Confirm new password").fill("a long enough new password");
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.getByRole("main").getByRole("status")).toContainText("Your password has been updated");
    expect(api.requests.find(({ key }) => key.endsWith("password-recovery/complete"))?.body).toEqual({
      token: TOKEN,
      password: "a long enough new password",
    });
  });

  test("an email change link confirms the change", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/email-change/complete": { status: 200, body: { message: "Your email address has been updated." } },
    });
    await page.goto(`/verify-email-change?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/verify-email-change$/);
    await expect(page.getByRole("main").getByRole("status")).toContainText("Your email address has been updated.");
  });

  test("a used or expired verification link says so and points to sign-in", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/registration/complete": { status: 400, body: { statusCode: 400 } },
    });
    await page.goto(`/verify-email?token=${TOKEN}`);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("invalid, has expired or has already been used");
    await expect(page.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
    await expect(page.getByRole("button", { name: "Verify email" })).toHaveCount(0);
  });

  test("a used or expired reset link says so and offers a new one", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/password-recovery/complete": { status: 400, body: { statusCode: 400 } },
    });
    await page.goto(`/reset-password?token=${TOKEN}`);
    await page.getByLabel("New password", { exact: true }).fill("a long enough new password");
    await page.getByLabel("Confirm new password").fill("a long enough new password");
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("invalid, has expired or has already been used");
    await expect(page.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
  });

  test("an email change link is confirmed only once", async ({ page }) => {
    const api = await stubApi(page, {
      "POST /api/v1/auth/email-change/complete": { status: 200, body: { message: "Your email address has been updated." } },
    });
    await page.goto(`/verify-email-change?token=${TOKEN}`);
    await expect(page.getByRole("main").getByRole("status")).toContainText("Your email address has been updated.");
    expect(api.calls.filter((key) => key.endsWith("email-change/complete"))).toHaveLength(1);
  });

  test("a used email change link says so", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/email-change/complete": { status: 400, body: { statusCode: 400 } },
    });
    await page.goto(`/verify-email-change?token=${TOKEN}`);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("invalid, has expired or has already been used");
  });

  test("a breached password on the reset page keeps the link usable", async ({ page }) => {
    await stubApi(page, {
      "POST /api/v1/auth/password-recovery/complete": { status: 400, body: { statusCode: 400, code: "PASSWORD_BREACHED" } },
    });
    await page.goto(`/reset-password?token=${TOKEN}`);
    await page.getByLabel("New password", { exact: true }).fill("password1234567890");
    await page.getByLabel("Confirm new password").fill("password1234567890");
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("appeared in a data breach");
    await expect(page.getByRole("button", { name: "Update password" })).toBeVisible();
  });
});
