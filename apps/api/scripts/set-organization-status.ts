import { OrganizationStatus, PrismaClient } from '@prisma/client';
import {
  UUID_PATTERN,
  enableOperatorAccess,
  getRequiredOption,
  safeErrorMessage,
  validateOperator,
} from './first-administrator';

/**
 * Operator lifecycle actions (DEC-115): suspend, reactivate or close an
 * organization, with a reason, audited. A suspended or closed organization
 * cannot be opened by anyone, because the API resolves only active
 * organizations. Closure is final, and a church with current branches or
 * congregations is closed only after them.
 */

const ACTIONS = {
  suspend: { from: [OrganizationStatus.ACTIVE], to: OrganizationStatus.SUSPENDED, event: 'organization.suspended' },
  reactivate: { from: [OrganizationStatus.SUSPENDED], to: OrganizationStatus.ACTIVE, event: 'organization.reactivated' },
  close: {
    from: [OrganizationStatus.ACTIVE, OrganizationStatus.SUSPENDED],
    to: OrganizationStatus.CLOSED,
    event: 'organization.closed',
  },
} as const;

type Action = keyof typeof ACTIONS;

async function main(): Promise<void> {
  const organizationId = getRequiredOption('--organization-id');
  const action = getRequiredOption('--action') as Action;
  const reason = getRequiredOption('--reason').trim();
  const operator = validateOperator(getRequiredOption('--operator'));

  if (!UUID_PATTERN.test(organizationId)) throw new Error('The organization identifier must be a UUID.');
  if (!(action in ACTIONS)) throw new Error('Action must be suspend, reactivate or close.');
  if (reason.length < 3 || reason.length > 500 || /[\r\n]/.test(reason)) {
    throw new Error('Reason must be 3 to 500 characters on one line.');
  }
  if (!process.argv.includes('--confirm-status-change')) {
    throw new Error('Explicit confirmation is required for this operation.');
  }
  const connectionUrl = process.env.DIRECT_DATABASE_URL;
  if (!connectionUrl) {
    throw new Error('DIRECT_DATABASE_URL is required; run the controlled PowerShell script.');
  }

  const rule = ACTIONS[action];
  const prisma = new PrismaClient({ datasources: { db: { url: connectionUrl } } });
  try {
    await prisma.$connect();
    const result = await prisma.$transaction(async (transaction) => {
      await enableOperatorAccess(transaction);
      await transaction.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0)) IS NULL AS "lock_acquired"
      `;
      const organization = await transaction.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, tenantId: true, status: true },
      });
      if (!organization) throw new Error('No organization has that identifier.');
      if (!(rule.from as readonly OrganizationStatus[]).includes(organization.status)) {
        throw new Error(`Cannot ${action} an organization that is ${organization.status}.`);
      }

      if (action === 'close') {
        const openUnits = await transaction.$queryRaw<Array<{ name: string }>>`
          SELECT o.name
            FROM "organization_relationships" AS r
            JOIN "organizations" AS o ON o.id = r.child_organization_id
           WHERE r.parent_organization_id = ${organizationId}::uuid
             AND r.ended_at IS NULL
             AND o.status <> 'CLOSED'
        `;
        if (openUnits.length > 0) {
          throw new Error(
            `Close its branches and congregations first: ${openUnits.map(({ name }) => name).join(', ')}.`,
          );
        }
      }

      await transaction.organization.update({ where: { id: organizationId }, data: { status: rule.to } });
      // A closed unit leaves its parent: the relationship ends, its history stays.
      if (action === 'close') {
        await transaction.organizationRelationship.updateMany({
          where: { childOrganizationId: organizationId, endedAt: null },
          data: { endedAt: new Date() },
        });
      }
      await transaction.auditEvent.create({
        data: {
          tenantId: organization.tenantId,
          organizationId,
          eventType: rule.event,
          targetType: 'organization',
          targetId: organizationId,
          metadata: { operator, reason, previousStatus: organization.status, provisioningMethod: 'controlled_operator_lifecycle' },
        },
        select: { id: true },
      });
      return { name: organization.name, from: organization.status };
    });
    console.log(`"${result.name}" changed from ${result.from} to ${rule.to}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`Organization status change failed: ${safeErrorMessage(error)}`);
  process.exitCode = 1;
});
