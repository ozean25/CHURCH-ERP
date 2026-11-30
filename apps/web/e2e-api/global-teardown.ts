import { cleanup, connectSetupClient, FIXTURE_ENV, type E2EFixture } from "./support/fixtures";

export default async function globalTeardown() {
  const value = process.env[FIXTURE_ENV];
  if (!value) return;
  const client = await connectSetupClient();
  try {
    await cleanup(client, JSON.parse(value) as E2EFixture);
  } finally {
    await client.$disconnect();
  }
}
