import { rmSync } from "node:fs";
import type { Server } from "node:net";
import { MAIL_SINK_FILE_ENV } from "./support/constants";
import { cleanup, connectSetupClient, FIXTURE_ENV, type E2EFixture } from "./support/fixtures";

export default async function globalTeardown() {
  const sink = (globalThis as { __churchErpMailSink?: Server }).__churchErpMailSink;
  await new Promise<void>((resolve) => (sink ? sink.close(() => resolve()) : resolve()));
  const mailFile = process.env[MAIL_SINK_FILE_ENV];
  if (mailFile) {
    rmSync(mailFile, { force: true });
    rmSync(`${mailFile}.totp-step`, { force: true });
  }

  const value = process.env[FIXTURE_ENV];
  if (!value) return;
  const client = await connectSetupClient();
  try {
    await cleanup(client, JSON.parse(value) as E2EFixture);
  } finally {
    await client.$disconnect();
  }
}
