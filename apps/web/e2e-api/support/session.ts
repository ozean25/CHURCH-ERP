import { expect, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./constants";
import { nextAdminTotpCode } from "./totp";

/** Signs in through the real login screen (TOTP for the seeded administrator). */
export async function signIn(page: Page, email: string, options: { mfa?: boolean } = {}) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (options.mfa) {
    await page.getByLabel("Authenticator or recovery code").fill(await nextAdminTotpCode());
    await page.getByRole("button", { name: "Verify and sign in" }).click();
  }
  // Sign-in continues to the organization list.
  await expect(page).toHaveURL(/\/organizations$/);
}

/** Selects and verifies an organization on the organization screen. */
export async function selectOrganization(page: Page, organizationName: string) {
  if (!/\/organizations$/.test(page.url())) await page.goto("/organizations");
  await page.getByRole("button", { name: new RegExp(organizationName) }).click();
  await expect(page.locator(".organization-details").getByText("Access verified")).toBeVisible();
}
