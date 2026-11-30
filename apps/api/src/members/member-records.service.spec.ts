import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { MembershipStatus, OrganizationRole, Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { permissionsForRole } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import {
  ACTIVE_ELSEWHERE_MESSAGE,
  MEMBER_STATUS_TRANSITIONS,
  MEMBERSHIP_NUMBER_TAKEN_MESSAGE,
  MemberRecordsService,
  parseJoinedOn,
} from './member-records.service';

const S = MembershipStatus;
const memberId = '44444444-4444-4444-8444-444444444444';
const personId = '55555555-5555-4555-8555-555555555555';

const secretary: OrganizationContext = {
  userAccountId: '11111111-1111-4111-8111-111111111111',
  tenantId: '33333333-3333-4333-8333-333333333333',
  organizationId: '22222222-2222-4222-8222-222222222222',
  role: OrganizationRole.MEMBERSHIP_SECRETARY,
  personId: null,
  permissions: permissionsForRole(OrganizationRole.MEMBERSHIP_SECRETARY),
};
const administrator: OrganizationContext = {
  ...secretary,
  role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  permissions: permissionsForRole(OrganizationRole.ORGANIZATION_ADMINISTRATOR),
};

const record = (overrides: Record<string, unknown> = {}) => ({
  id: memberId,
  status: S.ACTIVE,
  membershipNumber: 'GR-1',
  joinedAt: new Date('2019-03-10T00:00:00.000Z'),
  endedAt: null,
  personId,
  person: { givenName: 'Ruht', middleName: null, familyName: 'Banda' },
  ...overrides,
});

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

function createHarness() {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    organization: { findFirst: vi.fn().mockResolvedValue({ id: secretary.organizationId }) },
    person: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    membership: {
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve(record({ id: memberId, status: data.status, membershipNumber: data.membershipNumber, joinedAt: data.joinedAt, personId: data.personId })),
      ),
      findFirst: vi.fn().mockResolvedValue(record()),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    membershipHistory: {
      create: vi.fn().mockResolvedValue({ id: 'history' }),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  const prisma = {
    withTenantOrganizationAndUserAccount: vi.fn(
      (_t: string, _o: string, _u: string, operation) =>
        operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  return {
    transaction,
    audit,
    service: new MemberRecordsService(prisma, audit as unknown as AuditService),
  };
}

describe('parseJoinedOn', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  it('accepts a past calendar date as midnight UTC', () => {
    expect(parseJoinedOn('2019-03-10', now)?.toISOString()).toBe('2019-03-10T00:00:00.000Z');
    expect(parseJoinedOn(null, now)).toBeNull();
  });
  it.each(['2019-02-30', '2026-12-01', '1899-12-31'])('rejects %s', (value) => {
    expect(() => parseJoinedOn(value, now)).toThrow(BadRequestException);
  });
});

describe('MemberRecordsService', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => {
    h = createHarness();
  });

  describe('create', () => {
    it('adds a PENDING_APPROVAL member with the purpose flag, history and audit', async () => {
      const result = await h.service.create(secretary, {
        givenName: 'Ruth',
        familyName: 'Banda',
        membershipNumber: 'GR-1',
        joinedOn: '2019-03-10',
      });

      expect(result).toMatchObject({ status: S.PENDING_APPROVAL, membershipNumber: 'GR-1' });
      expect(String(h.transaction.$queryRaw.mock.calls[0][0])).toContain('app.member_record_action');
      // People are inserted without RETURNING (createMany).
      expect(h.transaction.person.createMany).toHaveBeenCalledWith({
        data: expect.objectContaining({ tenantId: secretary.tenantId, givenName: 'Ruth', middleName: null }),
      });
      expect(h.transaction.membership.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: S.PENDING_APPROVAL,
            createdByAccountId: secretary.userAccountId,
            joinedAt: new Date('2019-03-10T00:00:00.000Z'),
          }),
        }),
      );
      expect(h.transaction.membershipHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ event: 'CREATED', toStatus: S.PENDING_APPROVAL }) }),
      );
      expect(h.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'membership.record.created', targetId: memberId }),
        h.transaction,
      );
    });

    it('reports a duplicate membership number as a conflict', async () => {
      h.transaction.membership.create.mockRejectedValue(uniqueViolation());
      await expect(h.service.create(secretary, { givenName: 'Ruth', membershipNumber: 'GR-1' })).rejects.toThrow(
        new ConflictException(MEMBERSHIP_NUMBER_TAKEN_MESSAGE),
      );
      expect(h.audit.record).not.toHaveBeenCalled();
    });

    it('requires member.create', async () => {
      await expect(h.service.create(administrator, { givenName: 'Ruth' })).rejects.toThrow(ForbiddenException);
      expect(h.transaction.person.createMany).not.toHaveBeenCalled();
    });
  });

  describe('correct', () => {
    it('applies only changed fields and keeps previous values in history, not in the audit trail', async () => {
      await h.service.correct(secretary, memberId, {
        givenName: 'Ruth',
        familyName: 'Banda',
        reason: 'Spelling corrected from baptism record',
      });

      expect(h.transaction.person.updateMany).toHaveBeenCalledWith({
        where: { id: personId, tenantId: secretary.tenantId },
        data: { givenName: 'Ruth' },
      });
      expect(h.transaction.membership.updateMany).not.toHaveBeenCalled();
      expect(h.transaction.membershipHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            event: 'CORRECTED',
            changes: { givenName: { from: 'Ruht', to: 'Ruth' } },
            reason: 'Spelling corrected from baptism record',
          }),
        }),
      );
      expect(h.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'membership.record.corrected', metadata: { fields: ['givenName'] } }),
        h.transaction,
      );
    });

    it('clears optional fields with null and corrects the join date', async () => {
      await h.service.correct(secretary, memberId, {
        membershipNumber: null,
        joinedOn: '2018-01-07',
        reason: 'Number withdrawn; date from register',
      });
      expect(h.transaction.membership.updateMany).toHaveBeenCalledWith({
        where: { id: memberId, status: S.ACTIVE },
        data: { membershipNumber: null, joinedAt: new Date('2018-01-07T00:00:00.000Z') },
      });
    });

    it('rejects a correction that changes nothing', async () => {
      await expect(
        h.service.correct(secretary, memberId, { givenName: 'Ruht', reason: 'No real change' }),
      ).rejects.toThrow(BadRequestException);
      expect(h.transaction.membershipHistory.create).not.toHaveBeenCalled();
    });

    it.each([S.TRANSFERRED, S.REJECTED])('refuses to correct a %s membership', async (status) => {
      h.transaction.membership.findFirst.mockResolvedValue(record({ status }));
      await expect(
        h.service.correct(secretary, memberId, { givenName: 'Ruth', reason: 'Spelling' }),
      ).rejects.toThrow(ConflictException);
    });

    it('returns not found for a member of another organization', async () => {
      h.transaction.membership.findFirst.mockResolvedValue(null);
      await expect(
        h.service.correct(secretary, memberId, { givenName: 'Ruth', reason: 'Spelling' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('changeStatus', () => {
    it('matches the DEC-089/DEC-090 transition table', () => {
      expect(MEMBER_STATUS_TRANSITIONS).toEqual({
        ACTIVE: [S.INACTIVE, S.TERMINATED],
        INACTIVE: [S.ACTIVE, S.TERMINATED],
      });
    });

    it('terminates with an end date, history and audit', async () => {
      await h.service.changeStatus(secretary, memberId, { status: S.TERMINATED, reason: 'Member asked to leave' });
      expect(h.transaction.membership.updateMany).toHaveBeenCalledWith({
        where: { id: memberId, status: S.ACTIVE },
        data: { status: S.TERMINATED, endedAt: expect.any(Date) },
      });
      expect(h.transaction.membershipHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            event: 'STATUS_CHANGED',
            fromStatus: S.ACTIVE,
            toStatus: S.TERMINATED,
            reason: 'Member asked to leave',
          }),
        }),
      );
    });

    it.each([
      [S.TERMINATED, S.ACTIVE],
      [S.PENDING_APPROVAL, S.ACTIVE],
      [S.ACTIVE, S.ACTIVE],
      [S.TRANSFERRED, S.INACTIVE],
    ])('refuses %s -> %s', async (from, to) => {
      h.transaction.membership.findFirst.mockResolvedValue(record({ status: from }));
      await expect(
        h.service.changeStatus(secretary, memberId, { status: to as 'ACTIVE', reason: 'Attempted change' }),
      ).rejects.toThrow(ConflictException);
      expect(h.transaction.membership.updateMany).not.toHaveBeenCalled();
    });

    it('explains a reactivation blocked by an active membership elsewhere', async () => {
      h.transaction.membership.findFirst.mockResolvedValue(record({ status: S.INACTIVE }));
      h.transaction.membership.updateMany.mockRejectedValue(uniqueViolation());
      await expect(
        h.service.changeStatus(secretary, memberId, { status: S.ACTIVE, reason: 'Returned to church' }),
      ).rejects.toThrow(new ConflictException(ACTIVE_ELSEWHERE_MESSAGE));
    });

    it('treats a concurrent change as a conflict without history or audit', async () => {
      h.transaction.membership.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        h.service.changeStatus(secretary, memberId, { status: S.INACTIVE, reason: 'Moved away' }),
      ).rejects.toThrow(ConflictException);
      expect(h.transaction.membershipHistory.create).not.toHaveBeenCalled();
      expect(h.audit.record).not.toHaveBeenCalled();
    });

    it('requires membership.status.manage', async () => {
      await expect(
        h.service.changeStatus(administrator, memberId, { status: S.INACTIVE, reason: 'Moved away' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('history', () => {
    it('returns entries with the actor email, newest first', async () => {
      h.transaction.membershipHistory.findMany.mockResolvedValue([
        { id: 'h1', event: 'CREATED', fromStatus: null, toStatus: S.PENDING_APPROVAL, changes: null, reason: null, occurredAt: new Date(), actorAccount: { email: 'secretary@example.test' } },
      ]);
      await expect(h.service.history(secretary, memberId)).resolves.toEqual({
        items: [expect.objectContaining({ id: 'h1', actorEmail: 'secretary@example.test' })],
      });
      expect(h.transaction.membershipHistory.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }] }),
      );
    });

    it('requires membership.history.read', async () => {
      await expect(h.service.history(administrator, memberId)).rejects.toThrow(ForbiddenException);
    });
  });
});
