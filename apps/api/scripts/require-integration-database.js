// Fails `npm run test:integration` when the PostgreSQL URLs are missing. The
// integration suites skip themselves without these variables (so the unit run
// can include them), which would otherwise turn this script into a silent pass.
const missing = ['TENANT_ISOLATION_TEST_DATABASE_URL', 'TENANT_ISOLATION_SETUP_DATABASE_URL']
  .filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Integration tests need ${missing.join(' and ')} (see README "Validate").`);
  process.exit(1);
}
