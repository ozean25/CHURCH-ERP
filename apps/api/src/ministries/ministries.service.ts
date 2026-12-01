import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { NotificationService } from '../communications/notification.service';
import {
  MembershipStatus,
  MinistryParticipationEnd,
  OrganizationStatus,
  Prisma,
  TenantStatus,
  UserAccountStatus,
} from '@prisma/client';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { AuditService, MINISTRY_AUDIT_EVENT, MinistryAuditEvent } from '../auth/audit.service';
import { hasAnyPermission, hasPermission, OrganizationContext } from '../authorization/organization-context';
import { PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import {
  AddLeaderDto,
  AddParticipantDto,
  CandidateQueryDto,
  CreateMinistryDto,
  ListMinistriesQueryDto,
  UpdateMinistryDto,
} from './ministries.dto';

export const MINISTRY_NOT_FOUND_MESSAGE = 'Ministry was not found.';
export const MINISTRY_NAME_TAKEN_MESSAGE = 'Another current ministry already uses that name.';
export const MINISTRY_ARCHIVED_MESSAGE = 'This ministry is archived and can no longer be changed.';
export const MINISTRY_NOT_AUTHORIZED_MESSAGE = 'This ministry action is not authorized for your role.';
/** One answer for every ineligible email, so lookups reveal nothing (as DEC-084). */
export const LEADER_TARGET_UNAVAILABLE_MESSAGE =
  'No eligible account was found for that email address. A ministry leader needs an active, verified account with a role in this organization.';
export const LEADER_CONFLICT_MESSAGE = 'That person already leads this ministry.';
export const LEADER_NOT_FOUND_MESSAGE = 'That leader was not found on this ministry.';
export const PARTICIPANT_NOT_ELIGIBLE_MESSAGE =
  'Only active or inactive members of this organization can take part in a ministry.';
export const PARTICIPANT_CONFLICT_MESSAGE = 'That member already takes part in this ministry.';
export const PARTICIPANT_NOT_FOUND_MESSAGE = 'That participant was not found on this ministry.';

/** Leader lookups per account, to slow email probing (as for assignments). */
export const LEADER_ADD_RATE_LIMIT = { limit: 30, windowSeconds: 15 * 60 };
const MAX_CANDIDATES = 20;
const MAX_PARTICIPANTS = 2000;

const ministrySelect = {
  id: true,
  name: true,
  description: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MinistrySelect;

type MinistryRow = Prisma.MinistryGetPayload<{ select: typeof ministrySelect }>;
type MinistryFacts = { participantCount: number | null; isLeader: boolean; isParticipant: boolean };

function displayName(person: { givenName: string; middleName: string | null; familyName: string | null }) {
  return [person.givenName, person.middleName, person.familyName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(' ');
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function isRowSecurityViolation(error: unknown) {
  return error instanceof Error && error.message.includes('row-level security');
}

/** Maps the ministry triggers' rule violations to client errors. */
function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('archived ministry')) return new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
  if (text.includes('must hold a role in this organization')) {
    return new UnprocessableEntityException(LEADER_TARGET_UNAVAILABLE_MESSAGE);
  }
  if (text.includes('Only active or inactive members')) {
    return new UnprocessableEntityException(PARTICIPANT_NOT_ELIGIBLE_MESSAGE);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    return new UnprocessableEntityException(PARTICIPANT_NOT_ELIGIBLE_MESSAGE);
  }
  if (isRowSecurityViolation(error)) return new ForbiddenException(MINISTRY_NOT_AUTHORIZED_MESSAGE);
  return null;
}

/**
 * Ministries (DEC-102 to DEC-104). Writes run with the app.ministry_action
 * purpose flag; the database independently enforces who sees and changes
 * what, eligibility, uniqueness and archiving. A ministry's own leaders may
 * read and manage its participants whatever their organization role: that
 * is decided here per ministry and checked again by the database.
 */
@Injectable()
export class MinistriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rateLimit: AuthRateLimitService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /** DEC-118, after the change has committed. */
  private notify(context: OrganizationContext, ministryId: string, audience: { accounts: string[] } | { membershipId: string }, title: string, dedupeKey: string) {
    return this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      audience,
      { category: 'MINISTRY', title, link: `/app/ministries/${ministryId}`, dedupeKey },
    );
  }

  /** Ministries the caller may see (the database decides which). */
  async list(context: OrganizationContext, query: ListMinistriesQueryDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ, PERMISSION.MINISTRY_READ_OWN]);
    return this.inContext(context, false, async (transaction) => {
      const ministries = await transaction.ministry.findMany({
        where: this.scope(context, query.includeArchived ? {} : { archivedAt: null }),
        orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }, { id: 'asc' }],
        select: ministrySelect,
      });
      const facts = await this.facts(transaction, ministries.map(({ id }) => id));
      return {
        canManage: hasPermission(context, PERMISSION.MINISTRY_MANAGE),
        items: ministries.map((ministry) => this.toSummary(context, ministry, facts.get(ministry.id))),
      };
    });
  }

  async get(context: OrganizationContext, ministryId: string) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ, PERMISSION.MINISTRY_READ_OWN]);
    return this.inContext(context, false, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      const facts = (await this.facts(transaction, [ministry.id])).get(ministry.id);
      // Leaders are readable by the four organization-wide roles and
      // co-leaders; others get an empty list from the database.
      const leaders = await transaction.ministryLeader.findMany({
        where: this.scope(context, { ministryId: ministry.id, removedAt: null }),
        orderBy: [{ assignedAt: 'asc' }, { id: 'asc' }],
        select: { id: true, userAccountId: true, assignedAt: true },
      });
      const emails = await this.accountEmails(transaction, leaders.map(({ userAccountId }) => userAccountId));
      return {
        ...this.toSummary(context, ministry, facts),
        leaders: leaders.map(({ id, userAccountId, assignedAt }) => ({
          id,
          email: emails.get(userAccountId) ?? null,
          assignedAt,
        })),
      };
    });
  }

  async create(context: OrganizationContext, input: CreateMinistryDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_MANAGE]);
    return this.inContext(context, true, async (transaction) => {
      let ministry: MinistryRow;
      try {
        ministry = await transaction.ministry.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            name: input.name,
            description: input.description ?? null,
            createdByAccountId: context.userAccountId,
          },
          select: ministrySelect,
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(MINISTRY_NAME_TAKEN_MESSAGE);
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, MINISTRY_AUDIT_EVENT.CREATED, 'ministry', ministry.id, {});
      return this.toSummary(context, ministry, { participantCount: 0, isLeader: false, isParticipant: false });
    });
  }

  async update(context: OrganizationContext, ministryId: string, input: UpdateMinistryDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_MANAGE]);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.findMinistry(transaction, context, ministryId);
      if (current.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      const data: Prisma.MinistryUpdateManyMutationInput = {};
      if (input.name !== undefined && input.name !== current.name) data.name = input.name;
      if (input.description !== undefined && (input.description ?? null) !== current.description) {
        data.description = input.description ?? null;
      }
      const fields = Object.keys(data);
      if (fields.length === 0) throw new BadRequestException('The change does not alter anything.');

      try {
        const updated = await transaction.ministry.updateMany({
          where: this.scope(context, { id: current.id, archivedAt: null }),
          data,
        });
        if (updated.count !== 1) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(MINISTRY_NAME_TAKEN_MESSAGE);
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, MINISTRY_AUDIT_EVENT.UPDATED, 'ministry', current.id, { fields });
    });
    return this.get(context, ministryId);
  }

  /** DEC-104: archived, never deleted; archiving is final. */
  async archive(context: OrganizationContext, ministryId: string) {
    this.requireAny(context, [PERMISSION.MINISTRY_MANAGE]);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.findMinistry(transaction, context, ministryId);
      if (current.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      try {
        const updated = await transaction.ministry.updateMany({
          where: this.scope(context, { id: current.id, archivedAt: null }),
          data: { archivedAt: new Date(), archivedByAccountId: context.userAccountId },
        });
        if (updated.count !== 1) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, MINISTRY_AUDIT_EVENT.ARCHIVED, 'ministry', current.id, {});
    });
    return this.get(context, ministryId);
  }

  /** DEC-102: names a leader by the verified email of an account assigned here. */
  async addLeader(context: OrganizationContext, ministryId: string, input: AddLeaderDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_MANAGE]);
    await this.rateLimit.assertAllowed(
      'ministry.leader.add',
      [{ value: context.userAccountId, limit: LEADER_ADD_RATE_LIMIT.limit }],
      LEADER_ADD_RATE_LIMIT.windowSeconds,
    );
    const named = await this.inContext(context, true, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      if (ministry.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      const target = await transaction.userAccount.findUnique({
        where: { email: input.email },
        select: { id: true, status: true, emailVerifiedAt: true },
      });
      if (!target || target.status !== UserAccountStatus.ACTIVE || !target.emailVerifiedAt) {
        throw new UnprocessableEntityException(LEADER_TARGET_UNAVAILABLE_MESSAGE);
      }
      let leaderId: string;
      try {
        // Whether the account holds a role here is checked by the database,
        // which can see assignments the caller cannot.
        ({ id: leaderId } = await transaction.ministryLeader.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            ministryId: ministry.id,
            userAccountId: target.id,
            assignedByAccountId: context.userAccountId,
          },
          select: { id: true },
        }));
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(LEADER_CONFLICT_MESSAGE);
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, MINISTRY_AUDIT_EVENT.LEADER_ADDED, 'ministry_leader', leaderId, {
        ministryId: ministry.id,
      });
      return { leaderId, accountId: target.id, name: ministry.name };
    });
    await this.notify(context, ministryId, { accounts: [named.accountId] }, `You now lead ${named.name}`, `ministry-leader:${named.leaderId}:added`);
    return this.get(context, ministryId);
  }

  async removeLeader(context: OrganizationContext, ministryId: string, leaderId: string) {
    this.requireAny(context, [PERMISSION.MINISTRY_MANAGE]);
    const removed = await this.inContext(context, true, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      if (ministry.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      const leader = await transaction.ministryLeader.findFirst({
        where: this.scope(context, { id: leaderId, ministryId: ministry.id, removedAt: null }),
        select: { userAccountId: true },
      });
      try {
        const updated = await transaction.ministryLeader.updateMany({
          where: this.scope(context, { id: leaderId, ministryId: ministry.id, removedAt: null }),
          data: { removedAt: new Date(), removedByAccountId: context.userAccountId },
        });
        if (updated.count !== 1) throw new NotFoundException(LEADER_NOT_FOUND_MESSAGE);
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, MINISTRY_AUDIT_EVENT.LEADER_REMOVED, 'ministry_leader', leaderId, {
        ministryId: ministry.id,
      });
      return { accountId: leader?.userAccountId ?? null, name: ministry.name };
    });
    if (removed.accountId) {
      await this.notify(context, ministryId, { accounts: [removed.accountId] }, `You no longer lead ${removed.name}`, `ministry-leader:${leaderId}:removed`);
    }
    return this.get(context, ministryId);
  }

  /** DEC-103: names for Pastors, Secretaries and the ministry's own leaders. */
  async listParticipants(context: OrganizationContext, ministryId: string) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ]);
    return this.inContext(context, false, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      await this.requireParticipantAccess(transaction, context, ministry.id, PERMISSION.MINISTRY_PARTICIPANT_READ);
      const rows = await transaction.ministryParticipant.findMany({
        where: this.scope(context, { ministryId: ministry.id, removedAt: null }),
        take: MAX_PARTICIPANTS,
        select: {
          id: true,
          membershipId: true,
          addedAt: true,
          membership: {
            select: {
              status: true,
              membershipNumber: true,
              person: { select: { givenName: true, middleName: true, familyName: true } },
            },
          },
        },
      });
      return {
        items: rows
          .map(({ id, membershipId, addedAt, membership }) => ({
            id,
            membershipId,
            displayName: displayName(membership.person),
            membershipNumber: membership.membershipNumber,
            membershipStatus: membership.status,
            addedAt,
          }))
          .sort((left, right) => left.displayName.localeCompare(right.displayName)),
      };
    });
  }

  /** Members who could join: active or inactive, not already taking part. */
  async candidates(context: OrganizationContext, ministryId: string, query: CandidateQueryDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ]);
    return this.inContext(context, false, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      if (ministry.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      await this.requireParticipantAccess(transaction, context, ministry.id, PERMISSION.MINISTRY_PARTICIPANT_MANAGE);
      const match = { contains: query.q, mode: Prisma.QueryMode.insensitive };
      const where: Prisma.MembershipWhereInput = {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        status: { in: [MembershipStatus.ACTIVE, MembershipStatus.INACTIVE] },
        ministryParticipations: { none: { ministryId: ministry.id, removedAt: null } },
        OR: [
          { membershipNumber: match },
          { person: { givenName: match } },
          { person: { middleName: match } },
          { person: { familyName: match } },
        ],
      };
      const memberships = await transaction.membership.findMany({
        where,
        take: MAX_CANDIDATES,
        orderBy: [{ person: { familyName: 'asc' } }, { person: { givenName: 'asc' } }, { id: 'asc' }],
        select: {
          id: true,
          status: true,
          membershipNumber: true,
          person: { select: { givenName: true, middleName: true, familyName: true } },
        },
      });
      return {
        items: memberships.map(({ id, status, membershipNumber, person }) => ({
          membershipId: id,
          displayName: displayName(person),
          membershipNumber,
          membershipStatus: status,
        })),
      };
    });
  }

  async addParticipant(context: OrganizationContext, ministryId: string, input: AddParticipantDto) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ]);
    const added = await this.inContext(context, true, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      if (ministry.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      await this.requireParticipantAccess(transaction, context, ministry.id, PERMISSION.MINISTRY_PARTICIPANT_MANAGE);
      let participantId: string;
      try {
        ({ id: participantId } = await transaction.ministryParticipant.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            ministryId: ministry.id,
            membershipId: input.membershipId,
            addedByAccountId: context.userAccountId,
          },
          select: { id: true },
        }));
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException(PARTICIPANT_CONFLICT_MESSAGE);
        throw databaseRuleError(error) ?? error;
      }
      await this.record(
        transaction,
        context,
        MINISTRY_AUDIT_EVENT.PARTICIPANT_ADDED,
        'ministry_participant',
        participantId,
        { ministryId: ministry.id },
      );
      return { participantId, name: ministry.name };
    });
    await this.notify(context, ministryId, { membershipId: input.membershipId }, `You were added to ${added.name}`, `ministry-participant:${added.participantId}:added`);
    return this.listParticipants(context, ministryId);
  }

  async removeParticipant(context: OrganizationContext, ministryId: string, participantId: string) {
    this.requireAny(context, [PERMISSION.MINISTRY_READ]);
    const removed = await this.inContext(context, true, async (transaction) => {
      const ministry = await this.findMinistry(transaction, context, ministryId);
      if (ministry.archivedAt) throw new ConflictException(MINISTRY_ARCHIVED_MESSAGE);
      await this.requireParticipantAccess(transaction, context, ministry.id, PERMISSION.MINISTRY_PARTICIPANT_MANAGE);
      const participant = await transaction.ministryParticipant.findFirst({
        where: this.scope(context, { id: participantId, ministryId: ministry.id, removedAt: null }),
        select: { membershipId: true },
      });
      try {
        const updated = await transaction.ministryParticipant.updateMany({
          where: this.scope(context, { id: participantId, ministryId: ministry.id, removedAt: null }),
          data: {
            removedAt: new Date(),
            removedByAccountId: context.userAccountId,
            endCause: MinistryParticipationEnd.REMOVED,
          },
        });
        if (updated.count !== 1) throw new NotFoundException(PARTICIPANT_NOT_FOUND_MESSAGE);
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(
        transaction,
        context,
        MINISTRY_AUDIT_EVENT.PARTICIPANT_REMOVED,
        'ministry_participant',
        participantId,
        { ministryId: ministry.id },
      );
      return { membershipId: participant?.membershipId ?? null, name: ministry.name };
    });
    if (removed.membershipId) {
      await this.notify(context, ministryId, { membershipId: removed.membershipId }, `You were removed from ${removed.name}`, `ministry-participant:${participantId}:removed`);
    }
    return this.listParticipants(context, ministryId);
  }

  private toSummary(context: OrganizationContext, ministry: MinistryRow, facts?: MinistryFacts) {
    const isLeader = facts?.isLeader ?? false;
    const archived = ministry.archivedAt !== null;
    return {
      id: ministry.id,
      name: ministry.name,
      description: ministry.description,
      archivedAt: ministry.archivedAt,
      createdAt: ministry.createdAt,
      participantCount: facts?.participantCount ?? null,
      isLeader,
      isParticipant: facts?.isParticipant ?? false,
      canManage: !archived && hasPermission(context, PERMISSION.MINISTRY_MANAGE),
      canReadParticipants: hasPermission(context, PERMISSION.MINISTRY_PARTICIPANT_READ) || isLeader,
      canManageParticipants:
        !archived && (hasPermission(context, PERMISSION.MINISTRY_PARTICIPANT_MANAGE) || isLeader),
    };
  }

  /** Counts (DEC-103) and the caller's own relation to each ministry. */
  private async facts(transaction: Prisma.TransactionClient, ids: string[]) {
    const result = new Map<string, MinistryFacts>();
    if (ids.length === 0) return result;
    const rows = await transaction.$queryRaw<
      Array<{ id: string; participant_count: number | null; is_leader: boolean; is_participant: boolean }>
    >`
      SELECT m.id,
             "ministry_participant_count"(m.id) AS participant_count,
             "app_current_account_leads_ministry"(m.id) AS is_leader,
             "app_current_account_participates_in_ministry"(m.id) AS is_participant
        FROM unnest(${ids}::uuid[]) AS m(id)
    `;
    for (const row of rows) {
      result.set(row.id, {
        participantCount: row.participant_count,
        isLeader: row.is_leader,
        isParticipant: row.is_participant,
      });
    }
    return result;
  }

  /** The permission, or leadership of this ministry (DEC-103, DEC-104). */
  private async requireParticipantAccess(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    ministryId: string,
    permission: typeof PERMISSION.MINISTRY_PARTICIPANT_READ | typeof PERMISSION.MINISTRY_PARTICIPANT_MANAGE,
  ) {
    if (hasPermission(context, permission)) return;
    const [row] = await transaction.$queryRaw<Array<{ leads: boolean }>>`
      SELECT "app_current_account_leads_ministry"(${ministryId}::uuid) AS leads
    `;
    if (!row?.leads) throw new ForbiddenException(MINISTRY_NOT_AUTHORIZED_MESSAGE);
  }

  private async findMinistry(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    ministryId: string,
  ): Promise<MinistryRow> {
    const ministry = await transaction.ministry.findFirst({
      where: this.scope(context, { id: ministryId }),
      select: ministrySelect,
    });
    if (!ministry) throw new NotFoundException(MINISTRY_NOT_FOUND_MESSAGE);
    return ministry;
  }

  private async accountEmails(transaction: Prisma.TransactionClient, ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map<string, string>();
    const accounts = await transaction.userAccount.findMany({
      where: { id: { in: unique } },
      select: { id: true, email: true },
    });
    return new Map(accounts.map(({ id, email }) => [id, email]));
  }

  private record(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    eventType: MinistryAuditEvent,
    targetType: string,
    targetId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return this.audit.record(
      {
        eventType,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        actorAccountId: context.userAccountId,
        targetType,
        targetId,
        metadata,
      },
      transaction,
    );
  }

  private scope<T extends object>(context: OrganizationContext, where: T) {
    return { tenantId: context.tenantId, organizationId: context.organizationId, ...where };
  }

  private requireAny(context: OrganizationContext, permissions: Parameters<typeof hasAnyPermission>[1]) {
    if (!hasAnyPermission(context, permissions)) {
      throw new ForbiddenException(MINISTRY_NOT_AUTHORIZED_MESSAGE);
    }
  }

  /** Runs in the organization's tenant transaction (active organization only). */
  private inContext<T>(
    context: OrganizationContext,
    write: boolean,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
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
          select: { id: true },
        });
        if (!organization) throw new ForbiddenException(MINISTRY_NOT_AUTHORIZED_MESSAGE);
        if (write) {
          await transaction.$queryRaw`SELECT set_config('app.ministry_action', 'true', true)`;
        }
        return operation(transaction);
      },
    );
  }
}
