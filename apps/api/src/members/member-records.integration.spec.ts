import { ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
  OrganizationRole,
  Prisma,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { MembershipRequestsService } from '../membership-requests/membership-requests.service';
import {
  ACTIVE_ELSEWHERE_MESSAGE,
  MEMBERSHIP_NUMBER_TAKEN_MESSAGE,
  MemberRecordsService,
} from './member-records.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const S = MembershipStatus;

/**
 * Member record management end to end against PostgreSQL: the real context
 * resolver, services, RLS policies and triggers under the runtime role.
 */
describe.skipIf(!enabled)('member record API services (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let records: MemberRecordsService;
  let requests: MembershipRequestsService;
  let contexts: OrganizationContextService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    secretary: randomUUID(),
    secondSecretary: randomUUID(),
    secretaryB: randomUUID(),
    administrator: randomUUID(),
  };
  const ctx = {} as Record<keyof typeof account, OrganizationContext>;
  let memberId = '';

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const audit = new AuditService(runtime);
    records = new MemberRecordsService(runtime, audit);
    requests = new MembershipRequestsService(runtime, audit);
    contexts = new OrganizationContextService(runtime);

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Records API ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `API A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `API B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `records-api-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.create({
        data: { userAccountId: account.administrator, encryptedSecret: 'test', enabledAt: new Date() },
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.secretary, organizationId: orgA, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.secondSecretary, organizationId: orgA, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.secretaryB, organizationId: orgB, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.administrator, organizationId: orgA, tenantId, role: OrganizationRole.ORGANIZATION_ADMINISTRATOR },
        ],
      });
    });

    ctx.secretary = await contexts.resolve(account.secretary, orgA);
    ctx.secondSecretary = await contexts.resolve(account.secondSecretary, orgA);
    ctx.secretaryB = await contexts.resolve(account.secretaryB, orgB);
    ctx.administrator = await contexts.resolve(account.administrator, orgA);
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.membershipHistory.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: account.administrator } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('adds a member that waits for another secretary in the approval queue', async () => {
    const created = await records.create(ctx.secretary, {
      givenName: 'Ruht',
      familyName: 'Banda',
      membershipNumber: 'GR-7',
      joinedOn: '2019-03-10',
    });
    memberId = created.id;
    expect(created).toMatchObject({ status: S.PENDING_APPROVAL, membershipNumber: 'GR-7' });

    const queue = await requests.listRequests(ctx.secondSecretary, {});
    expect(queue.items.find(({ id }) => id === memberId)).toMatchObject({
      source: 'STAFF_ADDED',
      status: S.PENDING_APPROVAL,
    });

    await expect(requests.approveRequest(ctx.secretary, memberId)).rejects.toThrow(ForbiddenException);
    const approved = await requests.approveRequest(ctx.secondSecretary, memberId);
    expect(approved.status).toBe(S.ACTIVE);
    // The staff-entered join date is kept on approval.
    expect(new Date(approved.joinedAt!).toISOString()).toBe('2019-03-10T00:00:00.000Z');
  });

  it('corrects names with the previous value kept in history', async () => {
    const corrected = await records.correct(ctx.secretary, memberId, {
      givenName: 'Ruth',
      reason: 'Spelling corrected from baptism record',
    });
    expect(corrected.person.displayName).toBe('Ruth Banda');
  });

  it('runs the lifecycle and keeps TERMINATED final', async () => {
    const steps: Array<[MembershipStatus, string]> = [
      [S.INACTIVE, 'Moved to another town'],
      [S.ACTIVE, 'Returned to the congregation'],
      [S.TERMINATED, 'Member asked to end membership'],
    ];
    for (const [status, reason] of steps) {
      await expect(
        records.changeStatus(ctx.secretary, memberId, { status: status as 'ACTIVE', reason }),
      ).resolves.toMatchObject({ status });
    }
    await expect(
      records.changeStatus(ctx.secretary, memberId, { status: 'ACTIVE', reason: 'Wants to rejoin' }),
    ).rejects.toThrow(ConflictException);
  });

  it('returns the full history, newest first, with reasons where required', async () => {
    const { items } = await records.history(ctx.secretary, memberId);
    expect(items.map(({ event, fromStatus, toStatus }) => [event, fromStatus, toStatus])).toEqual([
      ['STATUS_CHANGED', S.ACTIVE, S.TERMINATED],
      ['STATUS_CHANGED', S.INACTIVE, S.ACTIVE],
      ['STATUS_CHANGED', S.ACTIVE, S.INACTIVE],
      ['CORRECTED', null, null],
      ['STATUS_CHANGED', S.PENDING_APPROVAL, S.ACTIVE],
      ['CREATED', null, S.PENDING_APPROVAL],
    ]);
    expect(items[3]).toMatchObject({
      changes: { givenName: { from: 'Ruht', to: 'Ruth' } },
      reason: 'Spelling corrected from baptism record',
    });
    expect(items[4].reason).toBeNull();
    expect(items.every(({ actorEmail }) => typeof actorEmail === 'string')).toBe(true);

    const auditTypes = await setup.auditEvent.findMany({
      where: { tenantId, targetId: memberId },
      select: { eventType: true },
    });
    expect(auditTypes.map(({ eventType }) => eventType).sort()).toEqual(
      [
        'membership.record.created',
        'membership.request.approved',
        'membership.record.corrected',
        'membership.status.changed',
        'membership.status.changed',
        'membership.status.changed',
      ].sort(),
    );
  });

  it('keeps membership numbers unique per organization', async () => {
    await expect(
      records.create(ctx.secondSecretary, { givenName: 'Ama', membershipNumber: 'gr-7' }),
    ).rejects.toThrow(new ConflictException(MEMBERSHIP_NUMBER_TAKEN_MESSAGE));
    await expect(
      records.create(ctx.secretaryB, { givenName: 'Ama', membershipNumber: 'GR-7' }),
    ).resolves.toMatchObject({ status: S.PENDING_APPROVAL });
  });

  it('refuses reactivation while the person is active in another organization of the church', async () => {
    const personId = randomUUID();
    const inactiveHere = randomUUID();
    await asOperator(async (transaction) => {
      await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Kofi' } });
      await transaction.membership.createMany({
        data: [
          { id: inactiveHere, tenantId, organizationId: orgA, personId, status: S.INACTIVE },
          { tenantId, organizationId: orgB, personId, status: S.ACTIVE },
        ],
      });
    });
    await expect(
      records.changeStatus(ctx.secretary, inactiveHere, { status: 'ACTIVE', reason: 'Returned' }),
    ).rejects.toThrow(new ConflictException(ACTIVE_ELSEWHERE_MESSAGE));
  });

  it('gives administrators read access only (DEC-089)', async () => {
    await expect(records.create(ctx.administrator, { givenName: 'Ama' })).rejects.toThrow(ForbiddenException);
    await expect(
      records.changeStatus(ctx.administrator, memberId, { status: 'INACTIVE', reason: 'Attempt' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(records.history(ctx.administrator, memberId)).rejects.toThrow(ForbiddenException);
  });

  it('does not reach members of another organization', async () => {
    await expect(records.history(ctx.secretaryB, memberId)).rejects.toThrow('Member was not found.');
  });
});
