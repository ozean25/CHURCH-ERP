import { randomUUID } from 'node:crypto';
import {
  OrganizationStatus,
  OrganizationType,
  PrismaClient,
  TenantStatus,
} from '@prisma/client';
import {
  ELIGIBILITY_SELECT,
  assertEligibleAdministrator,
  assignFirstAdministrator,
  enableOperatorAccess,
  getOption,
  getRequiredOption,
  safeErrorMessage,
  validateOperator,
} from './first-administrator';

/**
 * Operator provisioning: creates a tenant and its organization (both active)
 * and assigns the organization's first administrator, in one transaction.
 * Nothing is created unless every check passes.
 */

const DEFAULT_TIME_ZONE = 'Africa/Lusaka';

function validateName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (trimmed.length < 2 || trimmed.length > 120 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('Organization name must be 2 to 120 characters.');
  }
  return trimmed;
}

function validateType(type: string): OrganizationType {
  const normalized = type.trim().toUpperCase();
  const types = Object.values(OrganizationType) as string[];
  if (!types.includes(normalized)) {
    throw new Error(`Organization type must be one of: ${types.join(', ')}.`);
  }
  return normalized as OrganizationType;
}

function validateTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format();
  } catch {
    throw new Error(`Unknown time zone: ${timeZone} (use an IANA name such as Africa/Lusaka).`);
  }
  return timeZone;
}

function validateEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Administrator email must be a valid email address.');
  }
  return normalized;
}

async function main(): Promise<void> {
  const name = validateName(getRequiredOption('--name'));
  const type = validateType(getRequiredOption('--type'));
  const adminEmail = validateEmail(getRequiredOption('--admin-email'));
  const operator = validateOperator(getRequiredOption('--operator'));
  const timeZone = validateTimeZone(getOption('--time-zone') ?? DEFAULT_TIME_ZONE);
  if (!process.argv.includes('--confirm-provision')) {
    throw new Error('Explicit confirmation is required for this operation.');
  }

  const connectionUrl = process.env.DIRECT_DATABASE_URL;
  if (!connectionUrl) {
    throw new Error(
      'DIRECT_DATABASE_URL is required; run the controlled PowerShell provisioning script.',
    );
  }

  const prisma = new PrismaClient({ datasources: { db: { url: connectionUrl } } });
  try {
    await prisma.$connect();
    const result = await prisma.$transaction(async (transaction) => {
      await enableOperatorAccess(transaction);
      // One provisioning at a time, so two runs cannot both pass the name check.
      await transaction.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended('organization-provisioning', 0))
          IS NULL AS "lock_acquired"
      `;

      // Check the administrator first: nothing is created for an ineligible one.
      const account = await transaction.userAccount.findUnique({
        where: { email: adminEmail },
        select: ELIGIBILITY_SELECT,
      });
      if (!account) {
        throw new Error(
          'No account uses that email address. The administrator must sign up and verify their email first.',
        );
      }
      assertEligibleAdministrator(account);

      const sameName = await transaction.organization.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (sameName) {
        throw new Error(
          `An organization named "${name}" already exists (${sameName.id}); nothing was created.`,
        );
      }

      const tenantId = randomUUID();
      const organizationId = randomUUID();
      await transaction.tenant.create({
        data: { id: tenantId, name, status: TenantStatus.ACTIVE },
        select: { id: true },
      });
      await transaction.organization.create({
        data: {
          id: organizationId,
          tenantId,
          name,
          type,
          timezone: timeZone,
          status: OrganizationStatus.ACTIVE,
        },
        select: { id: true },
      });
      await transaction.auditEvent.create({
        data: {
          tenantId,
          organizationId,
          eventType: 'organization.provisioned',
          targetType: 'organization',
          targetId: organizationId,
          metadata: {
            provisioningMethod: 'controlled_operator_provisioning',
            operator,
            organizationType: type,
            timeZone,
          },
        },
        select: { id: true },
      });

      await assignFirstAdministrator(transaction, {
        userAccountId: account.id,
        organizationId,
        operator,
        provisioningMethod: 'controlled_operator_provisioning',
      });
      return { organizationId };
    });

    console.log(`Organization "${name}" created and active (ID ${result.organizationId}).`);
    console.log(
      'First administrator assigned. Their sessions were signed out; they must sign in again with their authenticator code.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`Organization provisioning failed: ${safeErrorMessage(error)}`);
  process.exitCode = 1;
});
