import { expect } from "@playwright/test";
import { MAIL_SINK_FILE_ENV } from "./constants";
import { readMail, type CapturedMail } from "./mail-sink";

/** Waits for a message to `to` whose subject contains `subject`, newest first. */
export async function waitForMail(to: string, subject: string, after = 0): Promise<CapturedMail> {
  const file = process.env[MAIL_SINK_FILE_ENV];
  if (!file) throw new Error("The test mail sink is not configured.");
  let found: CapturedMail | undefined;
  await expect
    .poll(
      () => {
        found = readMail(file)
          .slice(after)
          .reverse()
          .find((mail) => mail.to.includes(to.toLowerCase()) && mail.subject.includes(subject));
        return Boolean(found);
      },
      { timeout: 15_000, message: `No "${subject}" email reached ${to}` },
    )
    .toBe(true);
  return found!;
}

/** How many messages have been captured so far (to wait only for newer ones). */
export function mailCount(): number {
  const file = process.env[MAIL_SINK_FILE_ENV];
  return file ? readMail(file).length : 0;
}

/** The link in a message that points at `path` on the web app. */
export function linkIn(mail: CapturedMail, path: string): string {
  const match = new RegExp(`https?://[^\\s]+/${path}\\?token=[A-Za-z0-9_-]{43}`).exec(mail.text);
  if (!match) throw new Error(`The email has no /${path} link.`);
  return match[0];
}
