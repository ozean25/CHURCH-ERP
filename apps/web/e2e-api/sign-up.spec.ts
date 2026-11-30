import { expect, test, type Page } from "@playwright/test";
import { readFixture, type E2EFixture } from "./support/fixtures";
import { linkIn, mailCount, waitForMail } from "./support/inbox";

/**
 * A new person's whole account life cycle against the real API, database and
 * emails (captured by the local SMTP sink): sign up, verify by the emailed
 * link, sign in, change the password (security notice), forget it and reset
 * it by the emailed link, then sign in with the new one. Steps run in order.
 */
test.describe.configure({ mode: "serial" });

let fixture: E2EFixture;
let email = "";
let page: Page;
const FIRST_PASSWORD = "a first long sign-up password";
const SECOND_PASSWORD = "a second long changed password";
const THIRD_PASSWORD = "a third long password after reset";

test.beforeAll(async ({ browser }) => {
  fixture = readFixture();
  email = `${fixture.signUpEmailPrefix}@example.test`;
  page = await (await browser.newContext()).newPage();
});

test.afterAll(async () => {
  await page?.context().close();
});

const main = () => page.getByRole("main");

async function signIn(password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("a new person signs up and gets a verification email", async () => {
  const before = mailCount();
  await page.goto("/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(FIRST_PASSWORD);
  await page.getByLabel("Confirm password").fill(FIRST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Registration request received" })).toBeVisible();

  const mail = await waitForMail(email, "Verify your Church ERP email", before);
  expect(linkIn(mail, "verify-email")).toContain("/verify-email?token=");
});

test("signing in before verifying explains it and sends a fresh link", async () => {
  const before = mailCount();
  await signIn(FIRST_PASSWORD);
  await expect(main().getByRole("alert")).toContainText("not verified yet. We sent you a new verification link");
  await waitForMail(email, "Verify your Church ERP email", before);
});

test("the emailed link verifies the address, and the person can sign in", async () => {
  const mail = await waitForMail(email, "Verify your Church ERP email");
  await page.goto(linkIn(mail, "verify-email"));
  // The token is removed from the address bar but still used.
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(main().getByRole("status")).toContainText("Your email is verified");

  // Using the same link again says so.
  await page.goto(linkIn(mail, "verify-email"));
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(main().getByRole("alert")).toContainText("already been used");

  await signIn(FIRST_PASSWORD);
  await expect(page).toHaveURL(/\/organizations$/);
});

test("changing the password sends a security notice", async () => {
  const before = mailCount();
  await page.goto("/app/security");
  await main().getByRole("button", { name: "Change password" }).click();
  await page.getByLabel("Current password", { exact: true }).fill(FIRST_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(SECOND_PASSWORD);
  await page.getByLabel("Confirm new password").fill(SECOND_PASSWORD);
  await main().getByRole("button", { name: "Change password" }).click();
  await expect(main().getByRole("status").filter({ hasText: "changed" })).toContainText("Your password has been changed");

  const notice = await waitForMail(email, "Your Church ERP password was changed", before);
  expect(notice.text).toContain("If this was not you, reset your password now:");
});

test("signing out from the workspace returns to sign-in", async () => {
  await page.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?reason=signed-out$/);
  // The session really ended: the workspace sends us back to sign in.
  await page.goto("/app/security");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fsecurity$/);
});

test("a forgotten password is reset through the emailed link", async () => {
  const before = mailCount();
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send recovery link" }).click();
  const mail = await waitForMail(email, "Reset your Church ERP password", before);

  await page.goto(linkIn(mail, "reset-password"));
  await page.getByLabel("New password", { exact: true }).fill(THIRD_PASSWORD);
  await page.getByLabel("Confirm new password").fill(THIRD_PASSWORD);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(main().getByRole("status")).toContainText("Your password has been updated");
  await waitForMail(email, "Your Church ERP password was reset", before);

  // The old password no longer works; the new one does, and sign-in returns
  // to the page that asked for it.
  await signIn(SECOND_PASSWORD);
  await expect(main().getByRole("alert")).toHaveText("The email address or password is not correct.");
  await page.goto("/login?next=%2Fapp%2Fsecurity");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(THIRD_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/security$/);
  await expect(main().getByRole("list", { name: "Signed-in devices" }).getByRole("listitem")).toHaveCount(1);
});
