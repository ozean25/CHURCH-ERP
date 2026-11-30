import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OrganizationRole, Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { permissionsForRole } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { AttendanceService, DUPLICATE_SESSION_MESSAGE, HEADCOUNT_EXCEEDED_MESSAGE } from './attendance.service';

const SESSION = '55555555-5555-4555-8555-555555555555';
const M1 = '66666666-6666-4666-8666-666666666661';
const M2 = '66666666-6666-4666-8666-666666666662';

const contextFor = (role: OrganizationRole): OrganizationContext => ({
  userAccountId: '11111111-1111-4111-8111-111111111111',
  tenantId: '33333333-3333-4333-8333-333333333333',
  organizationId: '22222222-2222-4222-8222-222222222222',
  role,
  personId: null,
  permissions: permissionsForRole(role),
});
const secretary = contextFor(OrganizationRole.MEMBERSHIP_SECRETARY);
const administrator = contextFor(OrganizationRole.ORGANIZATION_ADMINISTRATOR);
const auditor = contextFor(OrganizationRole.READ_ONLY_AUDITOR);

const session = {
  id: SESSION,
  gatheringName: 'Sunday service',
  occurredAt: new Date('2026-11-29T07:00:00.000Z'),
  headcountTotal: 50,
  visitorCount: 5,
};

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('database error', { code, clientVersion: 'test' });

function createHarness() {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: SESSION, marked: 2 }]),
    organization: { findFirst: vi.fn().mockResolvedValue({ timezone: 'Africa/Lusaka' }) },
    attendanceSession: {
      create: vi.fn().mockResolvedValue(session),
      findFirst: vi.fn().mockResolvedValue(session),
      findMany: vi.fn().mockResolvedValue([session]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    attendanceRecord: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    attendanceHistory: {
      create: vi.fn().mockResolvedValue({ id: 'h' }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    membership: { count: vi.fn().mockResolvedValue(1) },
    userAccount: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const prisma = {
    withTenantOrganizationAndUserAccount: vi.fn((_t: string, _o: string, _u: string, operation) =>
      operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  return { transaction, audit, service: new AttendanceService(prisma, audit as unknown as AuditService) };
}

const recordInput = (overrides: Record<string, unknown> = {}) => ({
  gatheringName: 'Sunday service',
  occurredOn: '2026-11-29',
  occurredTime: '09:00',
  headcountTotal: 50,
  visitorCount: 5,
  ...overrides,
});

describe('AttendanceService', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => {
    h = createHarness();
  });

  describe('recordSession', () => {
    it('converts the local time with the organization time zone and records history and audit', async () => {
      const result = await h.service.recordSession(secretary, recordInput({ membershipIds: [M1] }));

      expect(h.transaction.attendanceSession.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ occurredAt: new Date('2026-11-29T07:00:00.000Z'), recordedByAccountId: secretary.userAccountId }),
        }),
      );
      expect(String(h.transaction.$queryRaw.mock.calls[0][0])).toContain('app.attendance_action');
      expect(h.transaction.attendanceRecord.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ sessionId: SESSION, membershipId: M1 })],
      });
      const events = h.transaction.attendanceHistory.create.mock.calls.map(([call]) => call.data.event);
      expect(events).toEqual(['RECORDED', 'MEMBERS_UPDATED']);
      // Audit metadata holds counts, never member identities.
      expect(h.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'attendance.session.recorded',
          metadata: { headcountTotal: 50, visitorCount: 5, membersMarked: 1 },
        }),
        h.transaction,
      );
      expect(result).toMatchObject({ occurredOn: '2026-11-29', occurredTime: '09:00', timeZone: 'Africa/Lusaka', markedMemberCount: 1 });
    });

    it('lets an Administrator record totals but not mark members (DEC-092)', async () => {
      await expect(h.service.recordSession(administrator, recordInput())).resolves.toMatchObject({ id: SESSION });
      await expect(h.service.recordSession(administrator, recordInput({ membershipIds: [M1] }))).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('refuses auditors', async () => {
      await expect(h.service.recordSession(auditor, recordInput())).rejects.toThrow(ForbiddenException);
    });

    it('checks visitors + members against the headcount before touching the database', async () => {
      await expect(
        h.service.recordSession(secretary, recordInput({ headcountTotal: 5, visitorCount: 5, membershipIds: [M1] })),
      ).rejects.toThrow(new BadRequestException(HEADCOUNT_EXCEEDED_MESSAGE));
      expect(h.transaction.attendanceSession.create).not.toHaveBeenCalled();
    });

    it('reports a duplicate gathering at the same time as a conflict', async () => {
      h.transaction.attendanceSession.create.mockRejectedValue(prismaError('P2002'));
      await expect(h.service.recordSession(secretary, recordInput())).rejects.toThrow(
        new ConflictException(DUPLICATE_SESSION_MESSAGE),
      );
    });

    it('refuses members who are not current members of the organization', async () => {
      h.transaction.membership.count.mockResolvedValue(1);
      await expect(
        h.service.recordSession(secretary, recordInput({ membershipIds: [M1, M2] })),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(h.transaction.attendanceRecord.createMany).not.toHaveBeenCalled();
    });

    it('refuses gatherings more than a day ahead', async () => {
      await expect(h.service.recordSession(secretary, recordInput({ occurredOn: '2099-01-01' }))).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('correctSession', () => {
    it('records only changed fields, with the local time shown before and after', async () => {
      await h.service.correctSession(secretary, SESSION, {
        occurredTime: '10:30',
        headcountTotal: 52,
        visitorCount: 5,
        reason: 'Second service time',
      });
      expect(h.transaction.attendanceSession.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { occurredAt: new Date('2026-11-29T08:30:00.000Z'), headcountTotal: 52 },
        }),
      );
      expect(h.transaction.attendanceHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            event: 'CORRECTED',
            changes: { occurred: { from: '2026-11-29 09:00', to: '2026-11-29 10:30' }, headcountTotal: { from: 50, to: 52 } },
            reason: 'Second service time',
          }),
        }),
      );
    });

    it('rejects a correction that changes nothing', async () => {
      await expect(
        h.service.correctSession(secretary, SESSION, { headcountTotal: 50, reason: 'No change' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('maps the database headcount rule to a conflict (marks hidden from the caller still count)', async () => {
      h.transaction.attendanceSession.updateMany.mockRejectedValue(
        new Error('ERROR: Marked members and visitors cannot exceed the headcount total.'),
      );
      await expect(
        h.service.correctSession(administrator, SESSION, { headcountTotal: 6, reason: 'Recount' }),
      ).rejects.toThrow(new ConflictException(HEADCOUNT_EXCEEDED_MESSAGE));
    });
  });

  describe('updateMembers', () => {
    it('skips members already marked and only removes members who are marked', async () => {
      h.transaction.attendanceRecord.findMany.mockResolvedValue([{ membershipId: M1 }]);
      await h.service.updateMembers(secretary, SESSION, { add: [M1, M2], remove: ['77777777-7777-4777-8777-777777777777'], reason: 'Mistaken mark' });
      expect(h.transaction.attendanceRecord.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ membershipId: M2 })],
      });
      expect(h.transaction.attendanceRecord.deleteMany).not.toHaveBeenCalled();
      expect(h.transaction.attendanceHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ changes: { added: 1 }, reason: null }) }),
      );
    });

    it('requires a reason for removals', async () => {
      await expect(h.service.updateMembers(secretary, SESSION, { remove: [M1] })).rejects.toThrow(BadRequestException);
    });

    it('is not available to Administrators', async () => {
      await expect(h.service.updateMembers(administrator, SESSION, { add: [M1] })).rejects.toThrow(ForbiddenException);
    });
  });

  describe('reads', () => {
    it('returns who attended only with attendance.read (DEC-093)', async () => {
      h.transaction.attendanceRecord.findMany.mockResolvedValue([
        { membershipId: M1, membership: { membershipNumber: 'GR-1', person: { givenName: 'Ruth', middleName: null, familyName: 'Banda' } } },
      ]);
      await expect(h.service.getSession(secretary, SESSION)).resolves.toMatchObject({
        members: [{ membershipId: M1, displayName: 'Ruth Banda', membershipNumber: 'GR-1' }],
        markedMemberCount: 2,
      });

      const forAdministrator = await h.service.getSession(administrator, SESSION);
      expect(forAdministrator).not.toHaveProperty('members');
      expect(forAdministrator.markedMemberCount).toBe(2);
    });

    it('summarises a range by gathering', async () => {
      h.transaction.attendanceSession.findMany.mockResolvedValue([
        { gatheringName: 'Sunday service', headcountTotal: 60, visitorCount: 6 },
        { gatheringName: 'sunday service ', headcountTotal: 40, visitorCount: 4 },
        { gatheringName: 'Midweek', headcountTotal: 20, visitorCount: 0 },
      ]);
      await expect(h.service.summary(auditor, { from: '2026-11-01', to: '2026-11-30' })).resolves.toMatchObject({
        sessions: 3,
        headcountTotal: 120,
        visitorCount: 10,
        averageHeadcount: 40,
        byGathering: [
          { gatheringName: 'Sunday service', sessions: 2, headcountTotal: 100, averageHeadcount: 50 },
          { gatheringName: 'Midweek', sessions: 1, headcountTotal: 20, averageHeadcount: 20 },
        ],
      });
    });

    it('limits summary ranges to 366 days', async () => {
      await expect(h.service.summary(auditor, { from: '2024-01-01', to: '2025-12-31' })).rejects.toThrow(BadRequestException);
    });
  });
});
