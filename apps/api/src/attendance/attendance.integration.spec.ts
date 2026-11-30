import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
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
import { AttendanceService, DUPLICATE_SESSION_MESSAGE, HEADCOUNT_EXCEEDED_MESSAGE } from './attendance.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/** Attendance end to end against PostgreSQL through the real resolver and service. */
describe.skipIf(!enabled)('attendance API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let attendance: AttendanceService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    secretary: randomUUID(),
    pastor: randomUUID(),
    administrator: randomUUID(),
    auditor: randomUUID(),
    secretaryB: randomUUID(),
  };
  const member = { active: randomUUID(), inactive: randomUUID(), terminated: randomUUID() };
  const ctx = {} as Record<keyof typeof account, OrganizationContext>;
  let sessionId = '';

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
    attendance = new AttendanceService(runtime, new AuditService(runtime));

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Attendance API ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Attendance API A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE', timezone: 'Africa/Lusaka' },
          { id: orgB, tenantId, name: `Attendance API B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `attendance-api-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: [account.pastor, account.administrator].map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.secretary, organizationId: orgA, tenantId, role: R.MEMBERSHIP_SECRETARY },
          { userAccountId: account.pastor, organizationId: orgA, tenantId, role: R.PASTOR_CHURCH_LEADER },
          { userAccountId: account.administrator, organizationId: orgA, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { userAccountId: account.auditor, organizationId: orgA, tenantId, role: R.READ_ONLY_AUDITOR },
          { userAccountId: account.secretaryB, organizationId: orgB, tenantId, role: R.MEMBERSHIP_SECRETARY },
        ],
      });
      for (const [id, status, givenName] of [
        [member.active, MembershipStatus.ACTIVE, 'Ruth'],
        [member.inactive, MembershipStatus.INACTIVE, 'Amos'],
        [member.terminated, MembershipStatus.TERMINATED, 'Esther'],
      ] as const) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName, familyName: 'Banda' } });
        await transaction.membership.create({ data: { id, tenantId, organizationId: orgA, personId, status } });
      }
    });

    const contexts = new OrganizationContextService(runtime);
    ctx.secretary = await contexts.resolve(account.secretary, orgA);
    ctx.pastor = await contexts.resolve(account.pastor, orgA);
    ctx.administrator = await contexts.resolve(account.administrator, orgA);
    ctx.auditor = await contexts.resolve(account.auditor, orgA);
    ctx.secretaryB = await contexts.resolve(account.secretaryB, orgB);
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.attendanceHistory.deleteMany({ where: { tenantId } });
        await transaction.attendanceRecord.deleteMany({ where: { tenantId } });
        await transaction.attendanceSession.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: Object.values(account) } } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('records a gathering in the organization time zone with members present', async () => {
    const recorded = await attendance.recordSession(ctx.secretary, {
      gatheringName: 'Sunday service',
      occurredOn: '2026-11-29',
      occurredTime: '09:00',
      headcountTotal: 30,
      visitorCount: 3,
      membershipIds: [member.active, member.inactive],
    });
    sessionId = recorded.id;
    expect(recorded).toMatchObject({ occurredOn: '2026-11-29', occurredTime: '09:00', timeZone: 'Africa/Lusaka', markedMemberCount: 2 });
    expect(new Date(recorded.occurredAt).toISOString()).toBe('2026-11-29T07:00:00.000Z');

    await expect(
      attendance.recordSession(ctx.pastor, {
        gatheringName: 'SUNDAY SERVICE',
        occurredOn: '2026-11-29',
        occurredTime: '09:00',
        headcountTotal: 10,
        visitorCount: 0,
      }),
    ).rejects.toThrow(new ConflictException(DUPLICATE_SESSION_MESSAGE));
  });

  it('shows names to Pastors and Secretaries only (DEC-093)', async () => {
    const forPastor = await attendance.getSession(ctx.pastor, sessionId);
    expect(forPastor.members?.map(({ displayName }) => displayName)).toEqual(['Amos Banda', 'Ruth Banda']);

    for (const context of [ctx.administrator, ctx.auditor]) {
      const view = await attendance.getSession(context, sessionId);
      expect(view).not.toHaveProperty('members');
      expect(view.markedMemberCount).toBe(2);
    }
  });

  it('lets an Administrator correct totals, still counting marks they cannot see', async () => {
    await expect(
      attendance.correctSession(ctx.administrator, sessionId, { headcountTotal: 4, reason: 'Recount' }),
    ).rejects.toThrow(new ConflictException(HEADCOUNT_EXCEEDED_MESSAGE));
    await expect(
      attendance.correctSession(ctx.administrator, sessionId, { headcountTotal: 35, reason: 'Late arrivals counted' }),
    ).resolves.toMatchObject({ headcountTotal: 35 });
    await expect(attendance.updateMembers(ctx.administrator, sessionId, { add: [member.active] })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('marks and unmarks members, refusing those who are not current members', async () => {
    await expect(
      attendance.updateMembers(ctx.secretary, sessionId, { remove: [member.inactive], reason: 'Marked by mistake' }),
    ).resolves.toMatchObject({ markedMemberCount: 1 });
    await expect(attendance.updateMembers(ctx.secretary, sessionId, { add: [member.terminated] })).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('keeps a history readable with totals, recording counts rather than names', async () => {
    const { history } = await attendance.getSession(ctx.auditor, sessionId);
    expect(history.map(({ event }) => event)).toEqual(['MEMBERS_UPDATED', 'CORRECTED', 'MEMBERS_UPDATED', 'RECORDED']);
    expect(history[0]).toMatchObject({ changes: { removed: 1 }, reason: 'Marked by mistake' });
    expect(history[1]).toMatchObject({ changes: { headcountTotal: { from: 30, to: 35 } }, reason: 'Late arrivals counted' });
    expect(JSON.stringify(history)).not.toContain(member.active);

    const audit = await setup.auditEvent.findMany({ where: { tenantId, targetId: sessionId }, select: { eventType: true, metadata: true } });
    expect(audit.map(({ eventType }) => eventType).sort()).toEqual(
      ['attendance.members.updated', 'attendance.session.corrected', 'attendance.session.recorded'].sort(),
    );
    expect(JSON.stringify(audit)).not.toContain(member.active);
  });

  it('summarises the month for auditors, who cannot record', async () => {
    await expect(attendance.summary(ctx.auditor, { from: '2026-11-01', to: '2026-11-30' })).resolves.toMatchObject({
      sessions: 1,
      headcountTotal: 35,
      visitorCount: 3,
      byGathering: [{ gatheringName: 'Sunday service', sessions: 1 }],
    });
    await expect(attendance.summary(ctx.auditor, { from: '2026-12-01', to: '2026-12-31' })).resolves.toMatchObject({ sessions: 0 });
    await expect(
      attendance.recordSession(ctx.auditor, { gatheringName: 'Midweek', occurredOn: '2026-11-25', occurredTime: '18:00', headcountTotal: 5, visitorCount: 0 }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('does not reach sessions of another organization', async () => {
    await expect(attendance.getSession(ctx.secretaryB, sessionId)).rejects.toThrow(NotFoundException);
  });
});
