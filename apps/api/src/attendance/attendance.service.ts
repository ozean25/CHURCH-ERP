import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AttendanceHistoryEvent,
  MembershipStatus,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { ATTENDANCE_AUDIT_EVENT, AuditService } from '../auth/audit.service';
import { hasPermission, OrganizationContext } from '../authorization/organization-context';
import { Permission, PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import {
  AttendanceRangeQueryDto,
  CorrectSessionDto,
  RecordSessionDto,
  UpdateSessionMembersDto,
} from './attendance.dto';
import { instantToLocal, localDayRange, localToInstant } from './organization-time';

export const SESSION_NOT_FOUND_MESSAGE = 'Attendance session was not found.';
export const DUPLICATE_SESSION_MESSAGE =
  'This gathering is already recorded at that date and time.';
export const HEADCOUNT_EXCEEDED_MESSAGE =
  'Visitors and marked members cannot be more than the headcount total.';
export const MEMBER_NOT_ELIGIBLE_MESSAGE =
  'Only active or inactive members of this organization can be marked present.';
const MAX_RANGE_DAYS = 366;
const MAX_LISTED_SESSIONS = 500;

/** Statuses that may be marked present (settled in A1; enforced by the database). */
const MARKABLE_STATUSES = [MembershipStatus.ACTIVE, MembershipStatus.INACTIVE];

const sessionSelect = {
  id: true,
  gatheringName: true,
  occurredAt: true,
  headcountTotal: true,
  visitorCount: true,
} satisfies Prisma.AttendanceSessionSelect;

type SessionRow = Prisma.AttendanceSessionGetPayload<{ select: typeof sessionSelect }>;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Maps the attendance triggers' rule violations to client errors. */
function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('cannot exceed the headcount')) return new ConflictException(HEADCOUNT_EXCEEDED_MESSAGE);
  if (text.includes('Only active or inactive members')) {
    return new UnprocessableEntityException(MEMBER_NOT_ELIGIBLE_MESSAGE);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    return new UnprocessableEntityException(MEMBER_NOT_ELIGIBLE_MESSAGE);
  }
  return null;
}

function displayName(person: { givenName: string; middleName: string | null; familyName: string | null }) {
  return [person.givenName, person.middleName, person.familyName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(' ');
}

/**
 * Attendance (DEC-091 to DEC-094). Writes run with the app.attendance_action
 * purpose flag; the database independently enforces roles, uniqueness,
 * eligibility and headcount consistency.
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listSessions(context: OrganizationContext, range: AttendanceRangeQueryDto) {
    this.require(context, PERMISSION.ATTENDANCE_SUMMARY_READ);
    return this.inContext(context, false, async (transaction, timeZone) => {
      const { start, end } = this.range(range, timeZone);
      const sessions = await transaction.attendanceSession.findMany({
        where: this.scope(context, { occurredAt: { gte: start, lt: end } }),
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        take: MAX_LISTED_SESSIONS,
        select: sessionSelect,
      });
      const marked = await this.markedCounts(transaction, sessions.map(({ id }) => id));
      return {
        timeZone,
        items: sessions.map((session) => this.toResponse(session, timeZone, marked.get(session.id) ?? 0)),
      };
    });
  }

  async getSession(context: OrganizationContext, sessionId: string) {
    this.require(context, PERMISSION.ATTENDANCE_SUMMARY_READ);
    return this.inContext(context, false, async (transaction, timeZone) => {
      const session = await this.findSession(transaction, context, sessionId);
      const marked = await this.markedCounts(transaction, [session.id]);
      const history = await transaction.attendanceHistory.findMany({
        where: this.scope(context, { sessionId: session.id }),
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: 200,
        select: { id: true, event: true, changes: true, reason: true, occurredAt: true, actorAccountId: true },
      });
      const actors = await this.actorEmails(transaction, history.map(({ actorAccountId }) => actorAccountId));

      // Who attended is returned only with attendance.read (DEC-093).
      let members: Array<{ membershipId: string; displayName: string; membershipNumber: string | null }> | undefined;
      if (hasPermission(context, PERMISSION.ATTENDANCE_READ)) {
        const records = await transaction.attendanceRecord.findMany({
          where: this.scope(context, { sessionId: session.id }),
          select: {
            membershipId: true,
            membership: {
              select: {
                membershipNumber: true,
                person: { select: { givenName: true, middleName: true, familyName: true } },
              },
            },
          },
        });
        members = records
          .map(({ membershipId, membership }) => ({
            membershipId,
            displayName: displayName(membership.person),
            membershipNumber: membership.membershipNumber,
          }))
          .sort((left, right) => left.displayName.localeCompare(right.displayName));
      }

      return {
        ...this.toResponse(session, timeZone, marked.get(session.id) ?? 0),
        ...(members ? { members } : {}),
        history: history.map(({ actorAccountId, ...entry }) => ({
          ...entry,
          actorEmail: actorAccountId ? (actors.get(actorAccountId) ?? null) : null,
        })),
      };
    });
  }

  /** DEC-091: totals, plus members present when the caller may mark them. */
  async recordSession(context: OrganizationContext, input: RecordSessionDto) {
    this.require(context, PERMISSION.ATTENDANCE_RECORD);
    const membershipIds = input.membershipIds ?? [];
    if (membershipIds.length > 0) this.require(context, PERMISSION.ATTENDANCE_MEMBER_MARK);
    this.assertCounts(input.headcountTotal, input.visitorCount, membershipIds.length);

    return this.inContext(context, true, async (transaction, timeZone) => {
      const occurredAt = localToInstant(input.occurredOn, input.occurredTime, timeZone);
      if (occurredAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        throw new BadRequestException('Attendance cannot be recorded for a gathering more than a day ahead.');
      }

      let session: SessionRow;
      try {
        session = await transaction.attendanceSession.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            gatheringName: input.gatheringName,
            occurredAt,
            headcountTotal: input.headcountTotal,
            visitorCount: input.visitorCount,
            recordedByAccountId: context.userAccountId,
          },
          select: sessionSelect,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(DUPLICATE_SESSION_MESSAGE);
        throw error;
      }

      await this.history(transaction, context, session.id, AttendanceHistoryEvent.RECORDED, {
        changes: { headcountTotal: input.headcountTotal, visitorCount: input.visitorCount },
      });
      if (membershipIds.length > 0) {
        await this.assertMarkable(transaction, context, membershipIds);
        await this.insertMarks(transaction, context, session.id, membershipIds);
        await this.history(transaction, context, session.id, AttendanceHistoryEvent.MEMBERS_UPDATED, {
          changes: { added: membershipIds.length },
        });
      }
      await this.audit.record(
        {
          eventType: ATTENDANCE_AUDIT_EVENT.RECORDED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'attendance_session',
          targetId: session.id,
          metadata: {
            headcountTotal: input.headcountTotal,
            visitorCount: input.visitorCount,
            membersMarked: membershipIds.length,
          },
        },
        transaction,
      );
      return this.toResponse(session, timeZone, membershipIds.length);
    });
  }

  /** DEC-092: corrections keep previous values in history, with a reason. */
  async correctSession(context: OrganizationContext, sessionId: string, input: CorrectSessionDto) {
    this.require(context, PERMISSION.ATTENDANCE_UPDATE);
    return this.inContext(context, true, async (transaction, timeZone) => {
      const current = await this.findSession(transaction, context, sessionId);
      const local = instantToLocal(current.occurredAt, timeZone);
      const data: Prisma.AttendanceSessionUpdateManyMutationInput = {};
      const changes: Record<string, { from: string | number; to: string | number }> = {};

      if (input.gatheringName !== undefined && input.gatheringName !== current.gatheringName) {
        changes.gatheringName = { from: current.gatheringName, to: input.gatheringName };
        data.gatheringName = input.gatheringName;
      }
      if (input.occurredOn !== undefined || input.occurredTime !== undefined) {
        const date = input.occurredOn ?? local.date;
        const time = input.occurredTime ?? local.time;
        if (date !== local.date || time !== local.time) {
          changes.occurred = { from: `${local.date} ${local.time}`, to: `${date} ${time}` };
          data.occurredAt = localToInstant(date, time, timeZone);
        }
      }
      for (const field of ['headcountTotal', 'visitorCount'] as const) {
        const next = input[field];
        if (next !== undefined && next !== current[field]) {
          changes[field] = { from: current[field], to: next };
          data[field] = next;
        }
      }
      if (Object.keys(changes).length === 0) {
        throw new BadRequestException('The correction does not change anything.');
      }
      if ((data.visitorCount ?? current.visitorCount) > (data.headcountTotal ?? current.headcountTotal)) {
        throw new BadRequestException('Visitors cannot be more than the headcount total.');
      }

      try {
        const updated = await transaction.attendanceSession.updateMany({
          where: this.scope(context, { id: current.id }),
          data,
        });
        if (updated.count !== 1) throw new NotFoundException(SESSION_NOT_FOUND_MESSAGE);
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(DUPLICATE_SESSION_MESSAGE);
        throw databaseRuleError(error) ?? error;
      }

      await this.history(transaction, context, current.id, AttendanceHistoryEvent.CORRECTED, {
        changes,
        reason: input.reason,
      });
      await this.audit.record(
        {
          eventType: ATTENDANCE_AUDIT_EVENT.CORRECTED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'attendance_session',
          targetId: current.id,
          metadata: { fields: Object.keys(changes) },
        },
        transaction,
      );
      const session = await this.findSession(transaction, context, current.id);
      const marked = await this.markedCounts(transaction, [session.id]);
      return this.toResponse(session, timeZone, marked.get(session.id) ?? 0);
    });
  }

  /** Marks and unmarks members; removals need a reason (DEC-092). */
  async updateMembers(context: OrganizationContext, sessionId: string, input: UpdateSessionMembersDto) {
    this.require(context, PERMISSION.ATTENDANCE_MEMBER_MARK);
    const add = input.add ?? [];
    const remove = input.remove ?? [];
    if (add.length === 0 && remove.length === 0) {
      throw new BadRequestException('Choose members to add or remove.');
    }
    if (add.some((id) => remove.includes(id))) {
      throw new BadRequestException('A member cannot be added and removed in the same change.');
    }
    if (remove.length > 0 && !input.reason) {
      throw new BadRequestException('A reason is required when removing members.');
    }

    return this.inContext(context, true, async (transaction, timeZone) => {
      const session = await this.findSession(transaction, context, sessionId);
      const existing = new Set(
        (
          await transaction.attendanceRecord.findMany({
            where: this.scope(context, { sessionId: session.id }),
            select: { membershipId: true },
          })
        ).map(({ membershipId }) => membershipId),
      );
      // Idempotent: already-marked members are not added twice, and members
      // who are not marked are not "removed".
      const toAdd = add.filter((id) => !existing.has(id));
      const toRemove = remove.filter((id) => existing.has(id));

      if (toRemove.length > 0) {
        await transaction.attendanceRecord.deleteMany({
          where: this.scope(context, { sessionId: session.id, membershipId: { in: toRemove } }),
        });
      }
      if (toAdd.length > 0) {
        await this.assertMarkable(transaction, context, toAdd);
        await this.insertMarks(transaction, context, session.id, toAdd);
      }
      if (toAdd.length > 0 || toRemove.length > 0) {
        await this.history(transaction, context, session.id, AttendanceHistoryEvent.MEMBERS_UPDATED, {
          changes: { ...(toAdd.length ? { added: toAdd.length } : {}), ...(toRemove.length ? { removed: toRemove.length } : {}) },
          reason: toRemove.length > 0 ? input.reason : undefined,
        });
        await this.audit.record(
          {
            eventType: ATTENDANCE_AUDIT_EVENT.MEMBERS_UPDATED,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            actorAccountId: context.userAccountId,
            targetType: 'attendance_session',
            targetId: session.id,
            metadata: { added: toAdd.length, removed: toRemove.length },
          },
          transaction,
        );
      }
      const marked = await this.markedCounts(transaction, [session.id]);
      return this.toResponse(session, timeZone, marked.get(session.id) ?? 0);
    });
  }

  /** Totals for a local date range: a month or a custom range (A2). */
  async summary(context: OrganizationContext, range: AttendanceRangeQueryDto) {
    this.require(context, PERMISSION.ATTENDANCE_SUMMARY_READ);
    return this.inContext(context, false, async (transaction, timeZone) => {
      const { start, end } = this.range(range, timeZone);
      const sessions = await transaction.attendanceSession.findMany({
        where: this.scope(context, { occurredAt: { gte: start, lt: end } }),
        select: { gatheringName: true, headcountTotal: true, visitorCount: true },
      });
      const byGathering = new Map<string, { gatheringName: string; sessions: number; headcountTotal: number }>();
      for (const session of sessions) {
        const key = session.gatheringName.trim().toLowerCase();
        const entry = byGathering.get(key) ?? { gatheringName: session.gatheringName, sessions: 0, headcountTotal: 0 };
        entry.sessions += 1;
        entry.headcountTotal += session.headcountTotal;
        byGathering.set(key, entry);
      }
      const headcountTotal = sessions.reduce((sum, { headcountTotal: value }) => sum + value, 0);
      const visitorCount = sessions.reduce((sum, { visitorCount: value }) => sum + value, 0);
      return {
        from: range.from,
        to: range.to,
        timeZone,
        sessions: sessions.length,
        headcountTotal,
        visitorCount,
        averageHeadcount: sessions.length ? Math.round((headcountTotal / sessions.length) * 10) / 10 : 0,
        byGathering: [...byGathering.values()]
          .map((entry) => ({ ...entry, averageHeadcount: Math.round((entry.headcountTotal / entry.sessions) * 10) / 10 }))
          .sort((left, right) => right.headcountTotal - left.headcountTotal),
      };
    });
  }

  private toResponse(session: SessionRow, timeZone: string, markedMemberCount: number) {
    const local = instantToLocal(session.occurredAt, timeZone);
    return {
      id: session.id,
      gatheringName: session.gatheringName,
      occurredAt: session.occurredAt,
      occurredOn: local.date,
      occurredTime: local.time,
      timeZone,
      headcountTotal: session.headcountTotal,
      visitorCount: session.visitorCount,
      markedMemberCount,
    };
  }

  private range(range: AttendanceRangeQueryDto, timeZone: string) {
    const bounds = localDayRange(range.from, range.to, timeZone);
    if (bounds.end.getTime() - bounds.start.getTime() > (MAX_RANGE_DAYS + 1) * 24 * 60 * 60 * 1000) {
      throw new BadRequestException(`Choose a range of at most ${MAX_RANGE_DAYS} days.`);
    }
    return bounds;
  }

  private assertCounts(headcountTotal: number, visitorCount: number, marked: number) {
    if (visitorCount + marked > headcountTotal) {
      throw new BadRequestException(HEADCOUNT_EXCEEDED_MESSAGE);
    }
  }

  /** Counts marked members through the definer function (rows may be hidden). */
  private async markedCounts(transaction: Prisma.TransactionClient, sessionIds: string[]) {
    if (sessionIds.length === 0) return new Map<string, number>();
    const rows = await transaction.$queryRaw<Array<{ id: string; marked: number }>>`
      SELECT s.id::text AS id, attendance_session_marked_count(s.id) AS marked
      FROM attendance_sessions AS s
      WHERE s.id = ANY(${sessionIds}::uuid[])
    `;
    return new Map(rows.map(({ id, marked }) => [id, Number(marked)]));
  }

  private async assertMarkable(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    membershipIds: string[],
  ) {
    const eligible = await transaction.membership.count({
      where: this.scope(context, { id: { in: membershipIds }, status: { in: MARKABLE_STATUSES } }),
    });
    if (eligible !== membershipIds.length) {
      throw new UnprocessableEntityException(MEMBER_NOT_ELIGIBLE_MESSAGE);
    }
  }

  private async insertMarks(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    sessionId: string,
    membershipIds: string[],
  ) {
    try {
      await transaction.attendanceRecord.createMany({
        data: membershipIds.map((membershipId) => ({
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          sessionId,
          membershipId,
          recordedByAccountId: context.userAccountId,
        })),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Attendance changed while you were editing. Refresh and try again.');
      }
      throw databaseRuleError(error) ?? error;
    }
  }

  private history(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    sessionId: string,
    event: AttendanceHistoryEvent,
    entry: { changes: Prisma.InputJsonValue; reason?: string },
  ) {
    return transaction.attendanceHistory.create({
      data: {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        sessionId,
        event,
        changes: entry.changes,
        reason: entry.reason ?? null,
        actorAccountId: context.userAccountId,
      },
      select: { id: true },
    });
  }

  private async actorEmails(transaction: Prisma.TransactionClient, ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) return new Map<string, string>();
    const accounts = await transaction.userAccount.findMany({
      where: { id: { in: unique } },
      select: { id: true, email: true },
    });
    return new Map(accounts.map(({ id, email }) => [id, email]));
  }

  private async findSession(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    sessionId: string,
  ): Promise<SessionRow> {
    const session = await transaction.attendanceSession.findFirst({
      where: this.scope(context, { id: sessionId }),
      select: sessionSelect,
    });
    if (!session) throw new NotFoundException(SESSION_NOT_FOUND_MESSAGE);
    return session;
  }

  private scope<T extends object>(context: OrganizationContext, where: T) {
    return { tenantId: context.tenantId, organizationId: context.organizationId, ...where };
  }

  private require(context: OrganizationContext, permission: Permission) {
    if (!hasPermission(context, permission)) {
      throw new ForbiddenException('This attendance action is not authorized for your role.');
    }
  }

  /** Runs in the organization's tenant transaction; returns its time zone. */
  private inContext<T>(
    context: OrganizationContext,
    write: boolean,
    operation: (transaction: Prisma.TransactionClient, timeZone: string) => Promise<T>,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        const organization = await transaction.organization.findFirst({
          where: {
            id: context.organizationId,
            tenantId: context.tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { timezone: true },
        });
        if (!organization) {
          throw new ForbiddenException('This attendance action is not authorized for your role.');
        }
        if (write) {
          await transaction.$queryRaw`SELECT set_config('app.attendance_action', 'true', true)`;
        }
        return operation(transaction, organization.timezone);
      },
    );
  }
}
