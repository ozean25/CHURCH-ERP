// The API's own implementation, so test codes cannot drift from what it accepts.
import { decodeBase32, generateTotpCode } from "../../../api/src/auth/mfa-crypto";
import { E2E_ADMIN_TOTP_SECRET } from "./constants";

const PERIOD_SECONDS = 30;
let lastUsedStep = -1;

/**
 * A code the API will accept now. The API accepts the current step ±1 but
 * rejects any step at or before the last one it accepted (replay protection),
 * so each sign-in uses a step later than the previous one, waiting if needed.
 */
export async function nextAdminTotpCode(): Promise<string> {
  for (;;) {
    const current = Math.floor(Date.now() / 1000 / PERIOD_SECONDS);
    const step = Math.max(current, lastUsedStep + 1);
    if (step <= current + 1) {
      lastUsedStep = step;
      return generateTotpCode(decodeBase32(E2E_ADMIN_TOTP_SECRET), step);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}
