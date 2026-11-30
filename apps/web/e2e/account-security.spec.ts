import { expect, test, type Page } from "@playwright/test";
import { stubApi, type ApiStubs } from "./support/api-stub";

const session = (mfaEnabled = false) => ({
  status: 200,
  body: {
    account: { email: "person@example.test", emailVerified: true, mfaEnabled },
    csrfToken: "csrf-token",
    idleExpiresAt: "2026-12-01T10:30:00.000Z",
    absoluteExpiresAt: "2026-12-08T10:00:00.000Z",
  },
});

async function openSecurity(page: Page, stubs: ApiStubs = {}) {
  const api = await stubApi(page, {
    "GET /api/v1/auth/session": session(),
    ...stubs,
  });
  await page.goto("/app/security");
  await expect(page.getByRole("heading", { name: "Account security", level: 1 })).toBeVisible();
  return api;
}

const main = (page: Page) => page.getByRole("main");

test.describe("account security", () => {
  test("requests an email change with the current password", async ({ page }) => {
    const api = await openSecurity(page, {
      "POST /api/v1/auth/email-change/request": { status: 202, body: { message: "ok" } },
    });
    await expect(main(page)).toContainText("You sign in with person@example.test");
    await main(page).getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email address").fill("new@example.test");
    await page.getByLabel("Current password", { exact: true }).fill("a long current password");
    await page.getByRole("button", { name: "Send confirmation link" }).click();
    await expect(main(page).getByRole("status")).toContainText("we sent it a confirmation link");
    const request = api.requests.find(({ key }) => key.endsWith("email-change/request"))!;
    expect(request.body).toEqual({ newEmail: "new@example.test", currentPassword: "a long current password" });
    expect(request.headers["x-csrf-token"]).toBe("csrf-token");
  });

  test("explains a wrong password", async ({ page }) => {
    await openSecurity(page, {
      "POST /api/v1/auth/email-change/request": { status: 401, body: {} },
    });
    await main(page).getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email address").fill("new@example.test");
    await page.getByLabel("Current password", { exact: true }).fill("a wrong long password");
    await page.getByRole("button", { name: "Send confirmation link" }).click();
    await expect(main(page).getByRole("alert")).toHaveText("The current password is not correct.");
  });

  test("turns on two-step verification and shows recovery codes once", async ({ page }) => {
    const codes = ["AAAA1111-BBBB2222-CCCC3333-DDDD4444", "EEEE5555-FFFF6666-AAAA7777-BBBB8888"];
    const api = await openSecurity(page, {
      "POST /api/v1/auth/mfa/enrollment/start": {
        status: 200,
        body: { secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", provisioningUri: "otpauth://totp/Church%20ERP:person?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" },
      },
      "POST /api/v1/auth/mfa/enrollment/complete": { status: 200, body: { recoveryCodes: codes } },
    });
    await expect(main(page).getByRole("region", { name: "Two-step verification" })).toContainText("Off");
    await main(page).getByRole("button", { name: "Turn on two-step verification" }).click();
    await page.getByLabel("Confirm your password to continue").fill("a long current password");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(main(page).getByText("JBSW Y3DP EHPK 3PXP")).toBeVisible();
    await page.getByLabel("Six-digit code").fill("123 456");
    await page.getByRole("button", { name: "Turn on", exact: true }).click();
    const list = main(page).getByRole("list", { name: "Recovery codes" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(main(page).getByRole("link", { name: "Download codes" })).toHaveAttribute("download", "church-erp-recovery-codes.txt");
    await expect(main(page).getByRole("link", { name: /sign in again/ })).toHaveAttribute("href", "/login?next=%2Fapp%2Fsecurity");
    // Spaces in a copied code are removed before sending.
    expect(api.requests.find(({ key }) => key.endsWith("enrollment/complete"))?.body).toEqual({ code: "123456" });
  });

  test("shows two-step verification as on", async ({ page }) => {
    await stubApi(page, { "GET /api/v1/auth/session": session(true) });
    await page.goto("/app/security");
    const section = main(page).getByRole("region", { name: "Two-step verification" });
    await expect(section).toContainText("On. Signing in needs your password and a code");
    await expect(section.getByRole("button", { name: "Turn on two-step verification" })).toHaveCount(0);
  });
});
