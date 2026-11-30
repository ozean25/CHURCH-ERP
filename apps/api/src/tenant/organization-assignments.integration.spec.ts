import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  OrganizationRole,
  Prisma,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { OrganizationAssignmentsService } from './organization-assignments.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

const R = OrganizationRole;

/**
 * The assignment API path end to end against PostgreSQL: the real context
 * resolver and service under the restricted runtime role and RLS. Rate
 * limiting is stubbed here; it has its own tests.
 */
describe.skipIf(!enabled)('organization assignment API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let contexts: OrganizationContextService;
  let assignments: OrganizationAssignmentsService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    admin: randomUUID(),
    adminB: randomUUID(),
    pastor: randomUUID(),
    unverified: randomUUID(),
  };
  const email = (id: string) => `assignment-api-${id}@example.test`;
  const adminBAssignment = randomUUID();

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      return operation(transaction);
    });

  const adminContext = () => contexts.resolve(account.admin, orgA);

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);

    contexts = new OrganizationContextService(runtime);
    assignments = new OrganizationAssignmentsService(
      runtime,
      new AuditService(runtime),
      { assertAllowed: async () => undefined } as unknown as AuthRateLimitService,
    );

    await asOperator(async (transaction) => {
      await transaction.tenant.create({
        data: { id: tenantId, name: `Assignment API ${randomUUID()}`, status: 'ACTIVE' },
      });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `API org A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `API org B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: email(id),
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: id === account.unverified ? null : new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: [account.admin, account.adminB, account.pastor].map((userAccountId) => ({
          userAccountId,
          encryptedSecret: 'integration-test-secret',
          enabledAt: new Date(),
        })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.admin, organizationId: orgA, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { id: adminBAssignment, userAccountId: account.adminB, organizationId: orgB, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
        ],
      });
    });
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({
          where: { organizationId: { in: [orgA, orgB] } },
        });
        await transaction.organizationAssignment.deleteMany({
          where: { organizationId: { in: [orgA, orgB] } },
        });
        await transaction.mfaCredential.deleteMany({
          where: { userAccountId: { in: Object.values(account) } },
        });
        await transaction.userAccount.deleteMany({
          where: { id: { in: Object.values(account) } },
        });
        await transaction.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('resolves an MFA-enrolled administrator with the assignment permissions', async () => {
    await expect(adminContext()).resolves.toMatchObject({
      role: R.ORGANIZATION_ADMINISTRATOR,
      permissions: expect.arrayContaining([
        'organization.assignment.read',
        'organization.assignment.create',
        'organization.assignment.revoke',
      ]),
    });
  });

  let pastorAssignmentId = '';

  it('assigns a role by verified email and records the audit event in the same transaction', async () => {
    const created = await assignments.create(await adminContext(), {
      email: email(account.pastor),
      role: R.PASTOR_CHURCH_LEADER,
    });
    pastorAssignmentId = created.id;
    expect(created).toMatchObject({
      userAccountId: account.pastor,
      email: email(account.pastor),
      role: R.PASTOR_CHURCH_LEADER,
    });

    const events = await setup.auditEvent.findMany({
      where: { targetId: created.id, eventType: 'organization.assignment.created' },
      select: { actorAccountId: true, tenantId: true, organizationId: true, metadata: true },
    });
    expect(events).toEqual([
      {
        actorAccountId: account.admin,
        tenantId,
        organizationId: orgA,
        metadata: { targetAccountId: account.pastor, role: R.PASTOR_CHURCH_LEADER },
      },
    ]);

    // The new assignment takes effect on the pastor's next request.
    await expect(contexts.resolve(account.pastor, orgA)).resolves.toMatchObject({
      role: R.PASTOR_CHURCH_LEADER,
    });
  });

  it('lists the organization assignments with account emails', async () => {
    const { items } = await assignments.list(await adminContext());
    expect(items.map(({ email: value, role }) => [value, role]).sort()).toEqual(
      [
        [email(account.admin), R.ORGANIZATION_ADMINISTRATOR],
        [email(account.pastor), R.PASTOR_CHURCH_LEADER],
      ].sort(),
    );
  });

  it('reports a duplicate active assignment as a conflict', async () => {
    await expect(
      assignments.create(await adminContext(), {
        email: email(account.pastor),
        role: R.READ_ONLY_AUDITOR,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it.each([
    ['an unknown email', 'nobody-here@example.test'],
    ['an unverified account', ''],
  ])('gives the same unavailable response for %s', async (_label, value) => {
    await expect(
      assignments.create(await adminContext(), {
        email: value || email(account.unverified),
        role: R.READ_ONLY_AUDITOR,
      }),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('does not reach assignments in another organization', async () => {
    await expect(
      assignments.revoke(await adminContext(), adminBAssignment),
    ).rejects.toThrow(NotFoundException);
  });

  it('refuses self-revocation', async () => {
    const context = await adminContext();
    const { items } = await assignments.list(context);
    const own = items.find(({ userAccountId }) => userAccountId === account.admin)!;
    await expect(assignments.revoke(context, own.id)).rejects.toThrow(ForbiddenException);
  });

  it('revokes with an audit event, removes access on the next request, and allows reassignment', async () => {
    const revoked = await assignments.revoke(await adminContext(), pastorAssignmentId);
    expect(revoked).toMatchObject({ id: pastorAssignmentId, revokedAt: expect.any(Date) });

    await expect(
      setup.auditEvent.count({
        where: { targetId: pastorAssignmentId, eventType: 'organization.assignment.revoked' },
      }),
    ).resolves.toBe(1);
    await expect(contexts.resolve(account.pastor, orgA)).rejects.toThrow(
      'Organization access is not authorized.',
    );
    await expect(
      assignments.revoke(await adminContext(), pastorAssignmentId),
    ).rejects.toThrow(NotFoundException);

    await expect(
      assignments.create(await adminContext(), {
        email: email(account.pastor),
        role: R.READ_ONLY_AUDITOR,
      }),
    ).resolves.toMatchObject({ role: R.READ_ONLY_AUDITOR });
  });
});
