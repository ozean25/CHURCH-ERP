import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
  OrganizationRole,
  PrismaClient,
  TransferApprovalDecision,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { MembershipTransfersService } from './membership-transfers.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const integrationTestsEnabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

describe.skipIf(!integrationTestsEnabled)(
  'membership transfers (PostgreSQL)',
  () => {
    const tenantId = randomUUID();
    const sourceOrganizationId = randomUUID();
    const targetOrganizationId = randomUUID();
    const alternateTargetOrganizationId = randomUUID();
    const initiatingSecretaryId = randomUUID();
    const sourceReviewerId = randomUUID();
    const receivingSecretaryId = randomUUID();
    const memberAccountId = randomUUID();
    const memberPersonId = randomUUID();
    const memberMembershipId = randomUUID();
    const conflictPersonId = randomUUID();
    const conflictMembershipId = randomUUID();
    const userAccountIds = [
      initiatingSecretaryId,
      sourceReviewerId,
      receivingSecretaryId,
      memberAccountId,
    ];

    let runtime: PrismaService | undefined;
    let setup: PrismaClient | undefined;

    beforeAll(async () => {
      if (!runtimeDatabaseUrl || !setupDatabaseUrl) {
        throw new Error('Membership transfer integration databases are required.');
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
          'Membership transfer integration tests require the restricted runtime role on a dedicated *_test database.',
        );
      }

      await setup.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT set_config('app.assignment_admin', 'true', true)
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.member_data_admin', 'true', true)
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.membership_transfer_admin', 'true', true)
        `;
        const staleTenants = await transaction.tenant.findMany({
          where: {
            name: { startsWith: 'Transfer integration fixture ' },
          },
          select: { id: true },
        });
        const staleTenantIds = staleTenants.map(({ id }) => id);
        if (staleTenantIds.length === 0) return;
        const [assignments, transfers, personLinks] = await Promise.all([
          transaction.organizationAssignment.findMany({
            where: { tenantId: { in: staleTenantIds } },
            select: { userAccountId: true },
          }),
          transaction.membershipTransfer.findMany({
            where: { tenantId: { in: staleTenantIds } },
            select: {
              initiatedByAccountId: true,
              memberAccountId: true,
            },
          }),
          transaction.accountPersonLink.findMany({
            where: { tenantId: { in: staleTenantIds } },
            select: { userAccountId: true },
          }),
        ]);
        const staleAccountIds = [
          ...new Set([
            ...assignments.map(({ userAccountId }) => userAccountId),
            ...transfers.flatMap(({ initiatedByAccountId, memberAccountId }) =>
              memberAccountId
                ? [initiatedByAccountId, memberAccountId]
                : [initiatedByAccountId],
            ),
            ...personLinks.map(({ userAccountId }) => userAccountId),
          ]),
        ];
        await transaction.auditEvent.deleteMany({
          where: { tenantId: { in: staleTenantIds } },
        });
        await transaction.transferApproval.deleteMany({
          where: { tenantId: { in: staleTenantIds } },
        });
        await transaction.membershipTransfer.deleteMany({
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
        await transaction.userAccount.deleteMany({
          where: { id: { in: staleAccountIds } },
        });
        await transaction.tenant.deleteMany({
          where: { id: { in: staleTenantIds } },
        });
      });

      await setup.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT set_config('app.assignment_admin', 'true', true)
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.membership_transfer_admin', 'true', true)
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.member_data_admin', 'true', true)
        `;
        await transaction.tenant.create({
          data: {
            id: tenantId,
            name: `Transfer integration fixture ${randomUUID()}`,
            status: 'ACTIVE',
          },
        });
        await transaction.organization.createMany({
          data: [
            {
              id: sourceOrganizationId,
              tenantId,
              name: `Transfer source ${randomUUID()}`,
              type: 'CHURCH',
              status: 'ACTIVE',
            },
            {
              id: targetOrganizationId,
              tenantId,
              name: `Transfer target ${randomUUID()}`,
              type: 'CHURCH',
              status: 'ACTIVE',
            },
            {
              id: alternateTargetOrganizationId,
              tenantId,
              name: `Transfer alternate ${randomUUID()}`,
              type: 'CHURCH',
              status: 'ACTIVE',
            },
          ],
        });
        await transaction.userAccount.createMany({
          data: userAccountIds.map((id) => ({
            id,
            email: `transfer-${randomUUID()}@example.test`,
            passwordHash: 'integration-test-hash',
            status: UserAccountStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          })),
        });
        await transaction.organizationAssignment.createMany({
          data: [
            {
              userAccountId: initiatingSecretaryId,
              organizationId: sourceOrganizationId,
              tenantId,
              role: OrganizationRole.MEMBERSHIP_SECRETARY,
            },
            {
              userAccountId: sourceReviewerId,
              organizationId: sourceOrganizationId,
              tenantId,
              role: OrganizationRole.MEMBERSHIP_SECRETARY,
            },
            {
              userAccountId: receivingSecretaryId,
              organizationId: targetOrganizationId,
              tenantId,
              role: OrganizationRole.MEMBERSHIP_SECRETARY,
            },
          ],
        });
        await transaction.person.createMany({
          data: [
            {
              id: memberPersonId,
              tenantId,
              givenName: 'Amina',
              familyName: 'Banda',
            },
            {
              id: conflictPersonId,
              tenantId,
              givenName: 'Peter',
              familyName: 'Zulu',
            },
          ],
        });
        await transaction.membership.createMany({
          data: [
            {
              id: memberMembershipId,
              tenantId,
              organizationId: sourceOrganizationId,
              personId: memberPersonId,
              status: MembershipStatus.ACTIVE,
            },
            {
              id: conflictMembershipId,
              tenantId,
              organizationId: sourceOrganizationId,
              personId: conflictPersonId,
              status: MembershipStatus.ACTIVE,
            },
          ],
        });
        await transaction.accountPersonLink.create({
          data: {
            userAccountId: memberAccountId,
            personId: memberPersonId,
            tenantId,
          },
        });
      });
    });

    afterAll(async () => {
      try {
        if (setup) {
          await setup.$transaction(async (transaction) => {
            await transaction.$queryRaw`
              SELECT set_config('app.assignment_admin', 'true', true)
            `;
            await transaction.$queryRaw`
              SELECT set_config('app.member_data_admin', 'true', true)
            `;
            await transaction.$queryRaw`
              SELECT set_config('app.membership_transfer_admin', 'true', true)
            `;
            await transaction.auditEvent.deleteMany({ where: { tenantId } });
            await transaction.transferApproval.deleteMany({ where: { tenantId } });
            await transaction.membershipTransfer.deleteMany({ where: { tenantId } });
            await transaction.accountPersonLink.deleteMany({
              where: { userAccountId: memberAccountId },
            });
            // History references memberships (FK RESTRICT); remove it first.
            await transaction.membershipHistory.deleteMany({ where: { tenantId } });
            await transaction.membership.deleteMany({ where: { tenantId } });
            await transaction.person.deleteMany({ where: { tenantId } });
            await transaction.organizationAssignment.deleteMany({
              where: { tenantId },
            });
            await transaction.organization.deleteMany({ where: { tenantId } });
            await transaction.userAccount.deleteMany({
              where: { id: { in: userAccountIds } },
            });
            await transaction.tenant.deleteMany({ where: { id: tenantId } });
          });
        }
      } finally {
        await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
      }
    });

    it(
      'enforces the two-stage workflow, member disclosure, atomic completion, and one-open-transfer constraint',
      async () => {
        const client = runtime!;
        const authorization = new OrganizationContextService(client);
        const service = new MembershipTransfersService(
          client,
          new AuditService(client),
        );
        const memberContext = await authorization.resolve(
          memberAccountId,
          sourceOrganizationId,
        );
        const initiatingContext = await authorization.resolve(
          initiatingSecretaryId,
          sourceOrganizationId,
        );
        const sourceReviewContext = await authorization.resolve(
          sourceReviewerId,
          sourceOrganizationId,
        );
        const receivingContext = await authorization.resolve(
          receivingSecretaryId,
          targetOrganizationId,
        );

        const destinations = await service.listOrganizations(memberContext);
        expect(destinations.items.map(({ id }) =>
          id,
        )).toEqual(expect.arrayContaining([
          targetOrganizationId,
          alternateTargetOrganizationId,
        ]));
        expect(destinations.items).not.toContainEqual(
          expect.objectContaining({ tenantId }),
        );

        const created = await service.createTransfer(initiatingContext, {
          membershipId: memberMembershipId,
          targetOrganizationId,
          memberAuthorized: true,
        });
        expect(created.status).toBe('PENDING_SOURCE_APPROVAL');
        expect(created.member).toEqual({
          name: 'Amina Banda',
          sourceMembershipStatus: 'ACTIVE',
        });
        expect(Object.keys(created.member).sort()).toEqual([
          'name',
          'sourceMembershipStatus',
        ]);
        await expect(
          service.reviewTransfer(
            initiatingContext,
            created.id,
            TransferApprovalDecision.APPROVED,
          ),
        ).rejects.toThrow('cannot review this transfer');
        await expect(
          service.reviewTransfer(
            receivingContext,
            created.id,
            TransferApprovalDecision.APPROVED,
          ),
        ).rejects.toThrow('not awaiting a decision');

        const memberRead = await service.getTransfer(memberContext, created.id);
        expect(memberRead.member.name).toBe('Amina Banda');
        expect(memberRead.member).not.toHaveProperty('email');
        expect(memberRead.approvals).toHaveLength(0);

        const sourceReleased = await service.reviewTransfer(
          sourceReviewContext,
          created.id,
          TransferApprovalDecision.APPROVED,
        );
        expect(sourceReleased.status).toBe('PENDING_RECEIVING_APPROVAL');
        expect(sourceReleased.approvals).toHaveLength(1);

        const completed = await service.reviewTransfer(
          receivingContext,
          created.id,
          TransferApprovalDecision.APPROVED,
        );
        expect(completed.status).toBe('COMPLETED');
        expect(completed.approvals).toHaveLength(2);
        expect(completed.member.sourceMembershipStatus).toBe('TRANSFERRED');

        const sourceMembership = await client.withTenantOrganizationAndUserAccount(
          tenantId,
          sourceOrganizationId,
          sourceReviewContext.userAccountId,
          (transaction) =>
            transaction.membership.findFirst({
              where: { id: memberMembershipId },
              select: { status: true, endedAt: true },
            }),
        );
        const receivingMembership = await client.withTenantOrganizationAndUserAccount(
          tenantId,
          targetOrganizationId,
          receivingSecretaryId,
          (transaction) =>
            transaction.membership.findFirst({
              where: { personId: memberPersonId },
              select: { status: true, joinedAt: true },
            }),
        );
        expect(sourceMembership).toMatchObject({
          status: MembershipStatus.TRANSFERRED,
        });
        expect(sourceMembership?.endedAt).toBeInstanceOf(Date);
        expect(receivingMembership).toMatchObject({
          status: MembershipStatus.ACTIVE,
        });
        expect(receivingMembership?.joinedAt).toBeInstanceOf(Date);

        const conflictTransfer = await service.createTransfer(
          initiatingContext,
          {
            membershipId: conflictMembershipId,
            targetOrganizationId,
            memberAuthorized: true,
          },
        );
        await expect(
          service.createTransfer(initiatingContext, {
            membershipId: conflictMembershipId,
            targetOrganizationId: alternateTargetOrganizationId,
            memberAuthorized: true,
          }),
        ).rejects.toThrow('An open transfer already exists');
        const stillActive = await client.withTenantOrganizationAndUserAccount(
          tenantId,
          sourceOrganizationId,
          initiatingSecretaryId,
          (transaction) =>
            transaction.membership.findFirst({
              where: { id: conflictMembershipId },
              select: { status: true },
            }),
        );
        expect(stillActive?.status).toBe(MembershipStatus.ACTIVE);
        expect(conflictTransfer.status).toBe('PENDING_SOURCE_APPROVAL');
      },
      120_000,
    );
  },
);
