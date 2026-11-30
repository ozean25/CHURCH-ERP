import { connectSetupClient, FIXTURE_ENV, seed } from "./support/fixtures";

export default async function globalSetup() {
  const client = await connectSetupClient();
  try {
    const fixture = await seed(client);
    // Workers inherit environment variables set during global setup.
    process.env[FIXTURE_ENV] = JSON.stringify(fixture);
  } finally {
    await client.$disconnect();
  }
}
