import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import {
  API_ORIGIN,
  API_PORT,
  MAIL_SINK_FILE_ENV,
  MAIL_SINK_PORT,
  WEB_ORIGIN,
  WEB_PORT,
} from "./e2e-api/support/constants";

/**
 * End-to-end browser tests against the real API and a seeded PostgreSQL
 * `*_test` database. Prerequisites: `npm run build:api`, `npm run build:web`,
 * migrations applied to the test database, and:
 *
 * - TENANT_ISOLATION_TEST_DATABASE_URL: restricted runtime role, test database
 *   (the API runs with it, as in production).
 * - TENANT_ISOLATION_SETUP_DATABASE_URL: migration role, test database (used
 *   only to seed and remove fixtures).
 *
 * The web build's default API URL is http://localhost:4000, so the API is
 * started there and the web app on localhost as well: same site, so the
 * SameSite=Lax session cookie flows as it does in a real deployment.
 * reuseExistingServer is off so a running development API on port 4000 makes
 * the suite fail instead of silently testing against the development database.
 */
const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
if (!runtimeDatabaseUrl || !setupDatabaseUrl) {
  throw new Error(
    "Real-API browser tests need TENANT_ISOLATION_TEST_DATABASE_URL and TENANT_ISOLATION_SETUP_DATABASE_URL (see scripts/validate-local.ps1).",
  );
}


// Throwaway secrets for this run only. Set on process.env so global setup and
// workers (child processes) see the same values the API was started with.
process.env.E2E_MFA_ENCRYPTION_KEY ??= randomBytes(32).toString("base64url");
process.env.E2E_CSRF_SECRET ??= randomBytes(32).toString("base64url");
process.env.E2E_RATE_LIMIT_SECRET ??= randomBytes(32).toString("base64url");
// Emails the API sends during the run are captured here (support/mail-sink.ts).
process.env[MAIL_SINK_FILE_ENV] ??= join(tmpdir(), `church-erp-e2e-mail-${randomBytes(6).toString("hex")}.jsonl`);

export default defineConfig({
  testDir: "./e2e-api",
  globalSetup: "./e2e-api/global-setup.ts",
  globalTeardown: "./e2e-api/global-teardown.ts",
  // One worker: the tests share seeded accounts and change their access.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report-api" }]] : "list",
  outputDir: "test-results-api",
  use: {
    baseURL: WEB_ORIGIN,
    trace: "retain-on-failure",
  },
  projects: [{ name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node dist/main",
      cwd: resolve(__dirname, "../api"),
      url: `${API_ORIGIN}/api/v1/health/ready`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: runtimeDatabaseUrl,
        PORT: String(API_PORT),
        CORS_ORIGINS: WEB_ORIGIN,
        MFA_ENCRYPTION_KEY: process.env.E2E_MFA_ENCRYPTION_KEY,
        CSRF_SECRET: process.env.E2E_CSRF_SECRET,
        AUTH_RATE_LIMIT_SECRET: process.env.E2E_RATE_LIMIT_SECRET,
        // No outbound calls from browser tests (DEC-098 is unit-tested).
        PASSWORD_BREACH_CHECK: "disabled",
        // Real emails, delivered to the local capturing server.
        SMTP_URL: `smtp://127.0.0.1:${MAIL_SINK_PORT}`,
        EMAIL_FROM: "Church ERP <no-reply@example.test>",
        // Notification emails go through the outbox worker; poll every second.
        EMAIL_WORKER_INTERVAL_SECONDS: "1",
        PUBLIC_APP_URL: WEB_ORIGIN,
        NODE_ENV: "test",
      },
    },
    {
      command: `npm run start -- --port ${WEB_PORT}`,
      url: WEB_ORIGIN,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
