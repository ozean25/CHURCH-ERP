import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
  OrganizationRole,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { MembershipRequestsService } from './membership-requests.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const integrationTestsEnabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

describe.skipIf(!integrationTestsEnabled)(
  'membership requests (PostgreSQL)',
  () => {
    const tenantId = randomUUID();
    const organizationId = randomUUID();
    const requesterId = randomUUID();
    const reviewerId = randomUUID();
    const otherAccountId = randomUUID();
    const fixtureName = `Membership request integration fixture ${randomUUID()}`;
    const accountIds = [requesterId, reviewerId, otherAccountId];

    let runtime: PrismaService | undefined;
    let setup: PrismaClient | undefined;

    beforeAll(async () => {
      if (!runtimeDatabaseUrl || !setupDatabaseUrl) {
        throw new Error('Membership request integration databases are required.');
      }

      const isolatedRuntimeUrl = new URL(runtimeDatabaseUrl);
      isolatedRuntimeUrl.searchParams.set('connection_limit', '1');
      runtime = new PrismaService({
        datasources: { db: { url: isolatedRuntimeUrl.toString() } },
      });
      setup = new PrismaClient({
        datasources: { db: { url: setupDatabaseUrl } },
      });
      await Promise.all([runtime.$connect(), setup.$connect()]);

      const [identity] = await runtime.$queryRaw<
        Array<{ role: string; database_name: string; bypass_rls: boolean }>
      >`
        SELECT current_user AS role,
               current_database() AS database_name,
               r.rolbypassrls AS bypass_rls
        FROM pg_roles AS r
        WHERE r.rolname = current_user
      `;
      if (
        identity?.role !== 'church_erp_runtime' ||
        identity.bypass_rls ||
        !identity.database_name.toLowerCase().endsWith('_test')
      ) {
        throw new Error(
          'Membership request integration tests require the restricted runtime role on a dedicated *_test database.',
        );
      }

      await setup.$transaction(
        async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;
          await transaction.$queryRaw`
            SELECT set_config('app.member_data_admin', 'true', true)
          `;
          const staleTenants = await transaction.tenant.findMany({
            where: {
              name: {
                startsWith: 'Membership request integration fixture ',
              },
            },
            select: { id: true },
          });
          const staleTenantIds = staleTenants.map(({ id }) => id);
          if (staleTenantIds.length > 0) {
            await transaction.auditEvent.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.accountPersonLink.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            // History references memberships (FK RESTRICT); remove it first.
            await transaction.membershipHistory.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.membership.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.person.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.organizationAssignment.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.organization.deleteMany({
              where: { tenantId: { in: staleTenantIds } },
            });
            await transaction.tenant.deleteMany({
              where: { id: { in: staleTenantIds } },
            });
          }
          await transaction.userAccount.deleteMany({
            where: { email: { startsWith: 'membership-request-' } },
          });
        },
        { timeout: 30_000 },
      );

      await setup.$transaction(
        async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;
          await transaction.$queryRaw`
            SELECT set_config('app.member_data_admin', 'true', true)
          `;
          await transaction.tenant.create({
            data: {
              id: tenantId,
              name: fixtureName,
              status: 'ACTIVE',
            },
          });
          await transaction.organization.create({
            data: {
              id: organizationId,
              tenantId,
              name: `Membership request church ${randomUUID()}`,
              type: 'CHURCH',
              status: 'ACTIVE',
            },
          });
          await transaction.userAccount.createMany({
            data: accountIds.map((id) => ({
              id,
              email: `membership-request-${randomUUID()}@example.test`,
              passwordHash: 'integration-test-hash',
              status: UserAccountStatus.ACTIVE,
              emailVerifiedAt: new Date(),
            })),
          });
          await transaction.organizationAssignment.createMany({
            data: [requesterId, reviewerId].map((userAccountId) => ({
              userAccountId,
              organizationId,
              tenantId,
              role: OrganizationRole.MEMBERSHIP_SECRETARY,
            })),
          });
        },
        { timeout: 30_000 },
      );
    });

    afterAll(async () => {
      try {
        if (setup) {
          await setup.$transaction(
            async (transaction) => {
              await transaction.$queryRaw`
                SELECT set_config('app.assignment_admin', 'true', true)
              `;
              await transaction.$queryRaw`
                SELECT set_config('app.member_data_admin', 'true', true)
              `;
              await transaction.auditEvent.deleteMany({
                where: { tenantId },
              });
              await transaction.accountPersonLink.deleteMany({
                where: { tenantId },
              });
              // History references memberships (FK RESTRICT); remove it first.
              await transaction.membershipHistory.deleteMany({ where: { tenantId } });
              await transaction.membership.deleteMany({ where: { tenantId } });
              await transaction.person.deleteMany({ where: { tenantId } });
              await transaction.organizationAssignment.deleteMany({
                where: { tenantId },
              });
              await transaction.organization.deleteMany({
                where: { tenantId },
              });
              await transaction.userAccount.deleteMany({
                where: { id: { in: accountIds } },
              });
              await transaction.tenant.deleteMany({ where: { id: tenantId } });
            },
            { timeout: 30_000 },
          );
        }
      } finally {
        await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
      }
    });

    it(
      'enforces verified submission, requester ownership, secretary review, and transactional audit',
      async () => {
        const client = runtime!;
        const authorization = new OrganizationContextService(client);
        const service = new MembershipRequestsService(
          client,
          new AuditService(client),
        );

        const organizations = await service.listRequestableOrganizations({});
        expect(organizations.items).toContainEqual(
          expect.objectContaining({ id: organizationId }),
        );

        const created = await service.createRequest(requesterId, {
          organizationId,
          givenName: 'Amina',
          familyName: 'Banda',
        });
        expect(created).toMatchObject({
          organizationId,
          status: MembershipStatus.PENDING_VERIFICATION,
          person: { displayName: 'Amina Banda' },
        });

        await expect(
          service.getMyRequest(otherAccountId, created.id),
        ).rejects.toThrow('Membership request was not found.');
        await expect(
          service.verifyRequest(
            await authorization.resolve(
              requesterId,
              organizationId,
            ),
            created.id,
          ),
        ).rejects.toThrow('You cannot decide your own membership request.');

        const ownedRequest = await service.getMyRequest(requesterId, created.id);
        expect(ownedRequest).toMatchObject({
          id: created.id,
          organizationName: expect.stringContaining('Membership request church'),
          status: MembershipStatus.PENDING_VERIFICATION,
        });

        const reviewerContext = await authorization.resolve(
          reviewerId,
          organizationId,
        );
        const queue = await service.listRequests(reviewerContext, {});
        expect(queue.items.map(({ id }) => id)).toContain(created.id);

        const verified = await service.verifyRequest(
          reviewerContext,
          created.id,
        );
        expect(verified.status).toBe(MembershipStatus.PENDING_APPROVAL);

        const approved = await service.approveRequest(
          reviewerContext,
          created.id,
        );
        expect(approved.status).toBe(MembershipStatus.ACTIVE);
        expect(approved.joinedAt).toBeInstanceOf(Date);

        const events = await setup!.auditEvent.findMany({
          where: { tenantId, targetId: created.id },
          select: { eventType: true },
          orderBy: { occurredAt: 'asc' },
        });
        expect(events.map(({ eventType }) => eventType)).toEqual([
          'membership.request.submitted',
          'membership.request.verified',
          'membership.request.approved',
        ]);
      },
      120_000,
    );
  },
);
