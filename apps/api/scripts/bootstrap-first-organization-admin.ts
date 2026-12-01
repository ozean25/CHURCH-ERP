import { PrismaClient } from '@prisma/client';
import {
  UUID_PATTERN,
  assignFirstAdministrator,
  enableOperatorAccess,
  getRequiredOption,
  safeErrorMessage,
  validateOperator,
} from './first-administrator';

async function main(): Promise<void> {
  const userAccountId = getRequiredOption('--user-account-id');
  const organizationId = getRequiredOption('--organization-id');
  const operator = validateOperator(getRequiredOption('--operator'));

  if (!UUID_PATTERN.test(userAccountId) || !UUID_PATTERN.test(organizationId)) {
    throw new Error('User account and organization identifiers must be UUIDs.');
  }
  if (!process.argv.includes('--confirm-first-admin')) {
    throw new Error('Explicit confirmation is required for this operation.');
  }

  const connectionUrl = process.env.DIRECT_DATABASE_URL;
  if (!connectionUrl) {
    throw new Error(
      'DIRECT_DATABASE_URL is required; run the controlled PowerShell bootstrap script.',
    );
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: connectionUrl } },
  });

  try {
    await prisma.$connect();
    await prisma.$transaction(async (transaction) => {
      await enableOperatorAccess(transaction);
      await assignFirstAdministrator(transaction, {
        userAccountId,
        organizationId,
        operator,
        provisioningMethod: 'controlled_operator_bootstrap',
      });
    });

    console.log(
      'First organization administrator assigned. Existing sessions were revoked; the administrator must sign in with MFA.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`First administrator assignment failed: ${safeErrorMessage(error)}`);
  process.exitCode = 1;
});
