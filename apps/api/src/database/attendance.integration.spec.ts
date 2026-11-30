import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
  OrganizationRole,
  Prisma,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

const RLS_VIOLATION = /row-level security/;
const R = OrganizationRole;

function runtimeClient() {
  const url = new URL(runtimeDatabaseUrl!);
  url.searchParams.set('connection_limit', '1');
  return new PrismaService({ datasources: { db: { url: url.toString() } } });
}

/**
 * PostgreSQL enforcement of attendance (migration 20261130190000_attendance;
 * DEC-091 to DEC-094), exercised through the restricted runtime role.
 */
describe.skipIf(!enabled)('attendance (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    administrator: randomUUID(),
    administratorWithoutMfa: randomUUID(),
    pastor: randomUUID(),
    secretary: randomUUID(),
    secondSecretary: randomUUID(),
    auditor: randomUUID(),
    ministryLeader: randomUUID(),
    secretaryB: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor];
  const member = {
    active: randomUUID(),
    secondActive: randomUUID(),
    inactive: randomUUID(),
    terminated: randomUUID(),
    pending: randomUUID(),
    otherOrganization: randomUUID(),
  };

  const asRole = <T>(
    actor: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { organizationId?: string; purpose?: boolean; client?: PrismaService } = {},
  ) =>
    (options.client ?? runtime).withTenantOrganizationAndUserAccount(
      tenantId,
      options.organizationId ?? orgA,
      actor,
      async (transaction) => {
        if (options.purpose !== false) {
          await transaction.$queryRaw`SELECT set_config('app.attendance_action', 'true', true)`;
        }
        return operation(transaction);
      },
    );

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  let minute = 0;
  /** A session at a distinct time so tests do not collide on DEC-094 uniqueness. */
  const recordSession = (
    actor: string,
    data: { headcountTotal?: number; visitorCount?: number; gatheringName?: string; occurredAt?: Date } = {},
    options: { organizationId?: string; purpose?: boolean; recordedBy?: string } = {},
  ) =>
    asRole(
      actor,
      (transaction) =>
        transaction.attendanceSession.create({
          data: {
            tenantId,
            organizationId: options.organizationId ?? orgA,
            gatheringName: data.gatheringName ?? 'Sunday service',
            occurredAt: data.occurredAt ?? new Date(Date.UTC(2026, 10, 1, 7, minute++)),
            headcountTotal: data.headcountTotal ?? 50,
            visitorCount: data.visitorCount ?? 0,
            recordedByAccountId: options.recordedBy ?? actor,
          },
          select: { id: true },
        }),
      options,
    );

  const mark = (actor: string, sessionId: string, membershipId: string, client?: PrismaService) =>
    asRole(
      actor,
      (transaction) =>
        transaction.attendanceRecord.create({
          data: { tenantId, organizationId: orgA, sessionId, membershipId, recordedByAccountId: actor },
          select: { id: true },
        }),
      { client },
    );

  beforeAll(async () => {
    runtime = runtimeClient();
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) {
      throw new Error('Attendance tests require a *_test database.');
    }

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Attendance ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Attendance A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Attendance B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `attendance-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: withMfa.map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      const assign = (userAccountId: string, role: OrganizationRole, organizationId = orgA) => ({
        userAccountId,
        organizationId,
        tenantId,
        role,
      });
      await transaction.organizationAssignment.createMany({
        data: [
          assign(account.administrator, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.administratorWithoutMfa, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.pastor, R.PASTOR_CHURCH_LEADER),
          assign(account.secretary, R.MEMBERSHIP_SECRETARY),
          assign(account.secondSecretary, R.MEMBERSHIP_SECRETARY),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.ministryLeader, R.MINISTRY_LEADER),
          assign(account.secretaryB, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });
      const statuses: Array<[string, MembershipStatus, string]> = [
        [member.active, MembershipStatus.ACTIVE, orgA],
        [member.secondActive, MembershipStatus.ACTIVE, orgA],
        [member.inactive, MembershipStatus.INACTIVE, orgA],
        [member.terminated, MembershipStatus.TERMINATED, orgA],
        [member.pending, MembershipStatus.PENDING_APPROVAL, orgA],
        [member.otherOrganization, MembershipStatus.ACTIVE, orgB],
      ];
      for (const [id, status, organizationId] of statuses) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Attendee' } });
        await transaction.membership.create({ data: { id, tenantId, organizationId, personId, status } });
      }
    });
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.attendanceHistory.deleteMany({ where: { tenantId } });
        await transaction.attendanceRecord.deleteMany({ where: { tenantId } });
        await transaction.attendanceSession.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: withMfa } } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  describe('sessions and totals', () => {
    it.each([
      ['an Organization Administrator', account.administrator],
      ['a Pastor', account.pastor],
      ['a Membership Secretary', account.secretary],
    ])('lets %s record a session (DEC-092)', async (_label, actor) => {
      await expect(recordSession(actor)).resolves.toEqual({ id: expect.any(String) });
    });

    it.each([
      ['a Read-only Auditor', account.auditor, {}],
      ['a Ministry Leader', account.ministryLeader, {}],
      ['an administrator without MFA', account.administratorWithoutMfa, {}],
      ['a recorder without the purpose flag', account.secretary, { purpose: false }],
      ['a recorder naming someone else as recorder', account.secretary, { recordedBy: account.secondSecretary }],
      ['a secretary of another organization', account.secretaryB, {}],
    ])('denies a session recorded by %s', async (_label, actor, options) => {
      await expect(recordSession(actor, {}, options)).rejects.toThrow(RLS_VIOLATION);
    });

    it('rejects the same gathering at the same time (case-insensitive), allowing other times and organizations', async () => {
      const occurredAt = new Date('2026-11-08T07:00:00Z');
      await recordSession(account.secretary, { gatheringName: 'Sunday Service', occurredAt });
      await expect(
        recordSession(account.pastor, { gatheringName: ' sunday service ', occurredAt }),
      ).rejects.toMatchObject({ code: 'P2002' });
      await expect(
        recordSession(account.pastor, { gatheringName: 'Sunday Service', occurredAt: new Date('2026-11-08T09:00:00Z') }),
      ).resolves.toEqual({ id: expect.any(String) });
      await expect(
        recordSession(account.secretaryB, { gatheringName: 'Sunday Service', occurredAt }, { organizationId: orgB }),
      ).resolves.toEqual({ id: expect.any(String) });
    });

    it('rejects impossible counts', async () => {
      await expect(recordSession(account.secretary, { headcountTotal: 5, visitorCount: 6 })).rejects.toThrow(
        /attendance_sessions_counts_check/,
      );
      await expect(recordSession(account.secretary, { headcountTotal: -1 })).rejects.toThrow(
        /attendance_sessions_counts_check/,
      );
    });

    it('shows totals to auditors and hides them from other roles and organizations', async () => {
      const { id } = await recordSession(account.secretary);
      const visible = (actor: string, organizationId = orgA) =>
        asRole(actor, (transaction) => transaction.attendanceSession.findMany({ where: { id }, select: { id: true } }), {
          organizationId,
        });
      await expect(visible(account.auditor)).resolves.toHaveLength(1);
      await expect(visible(account.ministryLeader)).resolves.toEqual([]);
      await expect(visible(account.secretaryB, orgB)).resolves.toEqual([]);
    });

    it('never lets the runtime role move a session or change its recorder', async () => {
      const { id } = await recordSession(account.secretary);
      for (const data of [{ organizationId: orgB }, { recordedByAccountId: account.pastor }, { tenantId: randomUUID() }]) {
        await expect(
          asRole(account.secretary, (transaction) => transaction.attendanceSession.updateMany({ where: { id }, data })),
        ).rejects.toThrow(/permission denied/);
      }
    });
  });

  describe('who attended', () => {
    it('lets Pastors and Secretaries mark current members, and only they can see the marks', async () => {
      const { id } = await recordSession(account.secretary, { headcountTotal: 10 });
      await expect(mark(account.secretary, id, member.active)).resolves.toEqual({ id: expect.any(String) });
      await expect(mark(account.pastor, id, member.inactive)).resolves.toEqual({ id: expect.any(String) });

      const marks = (actor: string) =>
        asRole(actor, (transaction) => transaction.attendanceRecord.findMany({ where: { sessionId: id }, select: { membershipId: true } }));
      await expect(marks(account.pastor)).resolves.toHaveLength(2);
      // DEC-093: totals-only roles never see who attended.
      await expect(marks(account.administrator)).resolves.toEqual([]);
      await expect(marks(account.auditor)).resolves.toEqual([]);
    });

    it('does not let an Administrator mark or unmark members (DEC-092)', async () => {
      const { id } = await recordSession(account.administrator, { headcountTotal: 10 });
      await expect(mark(account.administrator, id, member.active)).rejects.toThrow(RLS_VIOLATION);
      await mark(account.secretary, id, member.active);
      await expect(
        asRole(account.administrator, (transaction) => transaction.attendanceRecord.deleteMany({ where: { sessionId: id } })),
      ).resolves.toEqual({ count: 0 });
    });

    it.each([
      ['terminated', member.terminated],
      ['pending approval', member.pending],
    ])('refuses to mark a %s member', async (_label, membershipId) => {
      const { id } = await recordSession(account.secretary, { headcountTotal: 10 });
      await expect(mark(account.secretary, id, membershipId)).rejects.toThrow(/Only active or inactive members/);
    });

    it("refuses another organization's member and a second mark for the same member", async () => {
      const { id } = await recordSession(account.secretary, { headcountTotal: 10 });
      await expect(mark(account.secretary, id, member.otherOrganization)).rejects.toThrow();
      await mark(account.secretary, id, member.active);
      await expect(mark(account.secondSecretary, id, member.active)).rejects.toMatchObject({ code: 'P2002' });
    });

    it('keeps headcount >= visitors + marked members, including corrections by an Administrator', async () => {
      const { id } = await recordSession(account.secretary, { headcountTotal: 3, visitorCount: 1 });
      await mark(account.secretary, id, member.active);
      await mark(account.secretary, id, member.inactive);
      await expect(mark(account.secretary, id, member.secondActive)).rejects.toThrow(/cannot exceed the headcount/);

      // The Administrator cannot see the two marks, but the check still counts them.
      await expect(
        asRole(account.administrator, (transaction) =>
          transaction.attendanceSession.updateMany({ where: { id }, data: { headcountTotal: 2 } }),
        ),
      ).rejects.toThrow(/cannot exceed the headcount/);
      await expect(
        asRole(account.administrator, (transaction) =>
          transaction.attendanceSession.updateMany({ where: { id }, data: { headcountTotal: 4 } }),
        ),
      ).resolves.toEqual({ count: 1 });
    });

    it('lets only one of two concurrent marks take the last place', async () => {
      const { id } = await recordSession(account.secretary, { headcountTotal: 1 });
      const second = runtimeClient();
      await second.$connect();
      let release!: () => void;
      const mayCommit = new Promise<void>((resolve) => {
        release = resolve;
      });
      let markedFirst!: () => void;
      const firstMarked = new Promise<void>((resolve) => {
        markedFirst = resolve;
      });
      try {
        const first = asRole(account.secretary, async (transaction) => {
          await transaction.attendanceRecord.create({
            data: { tenantId, organizationId: orgA, sessionId: id, membershipId: member.active, recordedByAccountId: account.secretary },
          });
          markedFirst();
          await mayCommit;
        });
        await firstMarked;
        const competing = mark(account.secondSecretary, id, member.secondActive, second).then(
          () => 'committed',
          (error: unknown) => String(error),
        );
        await expect
          .poll(async () => {
            const [row] = await setup.$queryRaw<Array<{ waiting: bigint }>>`
              SELECT count(*) AS waiting FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
            `;
            return Number(row?.waiting ?? 0);
          }, { timeout: 4_000, interval: 50 })
          .toBeGreaterThan(0);
        release();
        await first;
        await expect(competing).resolves.toMatch(/cannot exceed the headcount/);
      } finally {
        release?.();
        await second.$disconnect();
      }
    });
  });

  describe('attendance history', () => {
    const write = (actor: string, sessionId: string, data: Partial<Prisma.AttendanceHistoryUncheckedCreateInput>) =>
      asRole(actor, (transaction) =>
        transaction.attendanceHistory.create({
          data: {
            tenantId,
            organizationId: orgA,
            sessionId,
            event: 'CORRECTED',
            changes: { headcountTotal: { from: 50, to: 52 } },
            reason: 'Late arrivals counted',
            actorAccountId: actor,
            ...data,
          },
          select: { id: true },
        }),
      );

    it('requires a reason and changes for corrections, and counts only for member changes', async () => {
      const { id } = await recordSession(account.secretary);
      await expect(write(account.administrator, id, {})).resolves.toEqual({ id: expect.any(String) });
      await expect(write(account.secretary, id, { reason: null })).rejects.toThrow(/attendance_history_correction_shape/);
      await expect(
        write(account.secretary, id, { event: 'MEMBERS_UPDATED', changes: { added: 2 }, reason: null }),
      ).resolves.toEqual({ id: expect.any(String) });
      // Removing members needs a reason; member identities are never stored.
      await expect(
        write(account.secretary, id, { event: 'MEMBERS_UPDATED', changes: { removed: 1 }, reason: null }),
      ).rejects.toThrow(/attendance_history_members_shape/);
      await expect(
        write(account.secretary, id, { event: 'MEMBERS_UPDATED', changes: { added: 1, membershipIds: ['x'] } }),
      ).rejects.toThrow(/attendance_history_members_shape/);
    });

    it('is written only by recorders as themselves and is append-only', async () => {
      const { id } = await recordSession(account.secretary);
      await expect(write(account.auditor, id, {})).rejects.toThrow(RLS_VIOLATION);
      await expect(write(account.secretary, id, { actorAccountId: account.pastor })).rejects.toThrow(RLS_VIOLATION);
      const entry = await write(account.secretary, id, {});
      await expect(
        asRole(account.secretary, (transaction) =>
          transaction.attendanceHistory.updateMany({ where: { id: entry.id }, data: { reason: 'Rewritten' } }),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        asRole(account.secretary, (transaction) => transaction.attendanceHistory.deleteMany({ where: { id: entry.id } })),
      ).rejects.toThrow(/permission denied/);
      await expect(
        asRole(account.auditor, (transaction) => transaction.attendanceHistory.findMany({ where: { id: entry.id } })),
      ).resolves.toHaveLength(1);
    });
  });
});
