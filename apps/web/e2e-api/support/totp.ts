// The API's own implementation, so test codes cannot drift from what it accepts.
import { decodeBase32, generateTotpCode } from "../../../api/src/auth/mfa-crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { E2E_ADMIN_TOTP_SECRET, MAIL_SINK_FILE_ENV } from "./constants";

const PERIOD_SECONDS = 30;

/**
 * The last step used, kept in a file for the run: Playwright restarts its
 * worker after a failed test, and an in-memory value would then be lost and
 * the next sign-in could replay a step (and fail every later suite).
 */
const stepFile = () => `${process.env[MAIL_SINK_FILE_ENV] ?? "church-erp-e2e"}.totp-step`;
const readLastStep = () => (existsSync(stepFile()) ? Number(readFileSync(stepFile(), "utf8")) || -1 : -1);

/**
 * A code the API will accept now. The API accepts the current step ±1 but
 * rejects any step at or before the last one it accepted (replay protection),
 * so each sign-in uses a step later than the previous one, waiting if needed.
 */
export async function nextAdminTotpCode(): Promise<string> {
  for (;;) {
    const current = Math.floor(Date.now() / 1000 / PERIOD_SECONDS);
    const step = Math.max(current, readLastStep() + 1);
    if (step <= current + 1) {
      writeFileSync(stepFile(), String(step));
      return generateTotpCode(decodeBase32(E2E_ADMIN_TOTP_SECRET), step);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}
