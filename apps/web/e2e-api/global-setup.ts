import { MAIL_SINK_FILE_ENV, MAIL_SINK_PORT } from "./support/constants";
import { connectSetupClient, FIXTURE_ENV, seed } from "./support/fixtures";
import { startMailSink } from "./support/mail-sink";

export default async function globalSetup() {
  // Kept on globalThis so global teardown (same process) can close it.
  (globalThis as { __churchErpMailSink?: unknown }).__churchErpMailSink = await startMailSink(
    MAIL_SINK_PORT,
    process.env[MAIL_SINK_FILE_ENV]!,
  );
  const client = await connectSetupClient();
  try {
    const fixture = await seed(client);
    // Workers inherit environment variables set during global setup.
    process.env[FIXTURE_ENV] = JSON.stringify(fixture);
  } finally {
    await client.$disconnect();
  }
}
