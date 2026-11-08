import {
  OrganizationRole,
  OrganizationStatus,
  PrismaClient,
  TenantStatus,
  UserAccountStatus,
} from '@prisma/client';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getRequiredOption(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing required option: ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  const userAccountId = getRequiredOption('--user-account-id');
  const organizationId = getRequiredOption('--organization-id');
  const operator = getRequiredOption('--operator').trim();

  if (!UUID_PATTERN.test(userAccountId) || !UUID_PATTERN.test(organizationId)) {
    throw new Error('User account and organization identifiers must be UUIDs.');
  }
  if (operator.length < 3 || operator.length > 100 || /[\r\n]/.test(operator)) {
    throw new Error('Operator identity must be 3 to 100 characters.');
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
      await transaction.$queryRaw`
        SELECT set_config('app.assignment_admin', 'true', true)
      `;
      await transaction.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))
          IS NULL AS "lock_acquired"
      `;

      const account = await transaction.userAccount.findUnique({
        where: { id: userAccountId },
        select: {
          id: true,
          status: true,
          emailVerifiedAt: true,
          mfaCredential: { select: { enabledAt: true } },
        },
      });
      if (
        !account ||
        account.status !== UserAccountStatus.ACTIVE ||
        !account.emailVerifiedAt ||
        !account.mfaCredential?.enabledAt
      ) {
        throw new Error(
          'The administrator account must be active, email-verified, and enrolled in MFA.',
        );
      }

      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: {
          id: true,
          tenantId: true,
          status: true,
          tenant: { select: { status: true } },
        },
      });
      if (
        !organization ||
        organization.status !== OrganizationStatus.ACTIVE ||
        organization.tenant.status !== TenantStatus.ACTIVE
      ) {
        throw new Error('The organization and its tenant must both be active.');
      }

      const existingAdministrator =
        await transaction.organizationAssignment.findFirst({
          where: {
            organizationId,
            tenantId: organization.tenantId,
            role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
            revokedAt: null,
          },
          select: { id: true },
        });
      if (existingAdministrator) {
        throw new Error(
          'An active organization administrator already exists; this bootstrap is first-admin only.',
        );
      }

      const assignment = await transaction.organizationAssignment.create({
        data: {
          userAccountId,
          organizationId,
          tenantId: organization.tenantId,
          role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
        },
        select: { id: true },
      });

      await transaction.userSession.updateMany({
        where: { userAccountId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await transaction.auditEvent.create({
        data: {
          tenantId: organization.tenantId,
          organizationId,
          eventType: 'organization.assignment.first_admin_bootstrapped',
          targetType: 'organization_assignment',
          targetId: assignment.id,
          metadata: {
            provisioningMethod: 'controlled_operator_bootstrap',
            operator,
            targetAccountId: userAccountId,
            sessionsRevoked: true,
          },
        },
        select: { id: true },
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
  const connectionUrl = process.env.DIRECT_DATABASE_URL;
  const detail =
    error instanceof Error
      ? error.message.replace(connectionUrl ?? '\u0000', '[redacted database URL]')
      : 'Unexpected provisioning error.';
  console.error(`First administrator assignment failed: ${detail}`);
  process.exitCode = 1;
});
