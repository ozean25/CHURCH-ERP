import {
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TenantStatus,
  UserAccountStatus,
} from '@prisma/client';

/**
 * Shared operator logic for assigning an organization's first administrator.
 * Used by the first-administrator bootstrap and by organization provisioning.
 * Callers run it inside a transaction as the migration role.
 */

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getOption(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : undefined;
}

export function getRequiredOption(name: string): string {
  const value = getOption(name);
  if (!value) {
    throw new Error(`Missing required option: ${name}`);
  }
  return value;
}

export function validateOperator(operator: string): string {
  const trimmed = operator.trim();
  if (trimmed.length < 3 || trimmed.length > 100 || /[\r\n]/.test(trimmed)) {
    throw new Error('Operator identity must be 3 to 100 characters.');
  }
  return trimmed;
}

/** Turns on the operator policies for this transaction only. */
export async function enableOperatorAccess(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  await transaction.$queryRaw`
    SELECT set_config('app.assignment_admin', 'true', true)
  `;
}

/** Throws unless the account may become a first administrator (DEC-082). */
export function assertEligibleAdministrator(
  account: {
    status: UserAccountStatus;
    emailVerifiedAt: Date | null;
    mfaCredential: { enabledAt: Date | null } | null;
  } | null,
): void {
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
}

export const ELIGIBILITY_SELECT = {
  id: true,
  status: true,
  emailVerifiedAt: true,
  mfaCredential: { select: { enabledAt: true } },
} as const;

/**
 * Assigns the first administrator, signs the account out everywhere and
 * records the audit event. Refuses when the organization already has one.
 */
export async function assignFirstAdministrator(
  transaction: Prisma.TransactionClient,
  input: {
    userAccountId: string;
    organizationId: string;
    operator: string;
    provisioningMethod: string;
  },
): Promise<{ assignmentId: string }> {
  const { userAccountId, organizationId, operator } = input;
  await transaction.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))
      IS NULL AS "lock_acquired"
  `;

  assertEligibleAdministrator(
    await transaction.userAccount.findUnique({
      where: { id: userAccountId },
      select: ELIGIBILITY_SELECT,
    }),
  );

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

  const existingAdministrator = await transaction.organizationAssignment.findFirst({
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

  // The new role takes effect, with MFA, from the next sign-in.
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
        provisioningMethod: input.provisioningMethod,
        operator,
        targetAccountId: userAccountId,
        sessionsRevoked: true,
      },
    },
    select: { id: true },
  });

  return { assignmentId: assignment.id };
}

/** Error text safe to print: the database URL (with its password) is removed. */
export function safeErrorMessage(error: unknown): string {
  const connectionUrl = process.env.DIRECT_DATABASE_URL;
  return error instanceof Error
    ? error.message.split(connectionUrl || '\u0000').join('[redacted database URL]')
    : 'Unexpected provisioning error.';
}
