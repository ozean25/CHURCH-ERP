import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  MembershipHistoryEvent,
  MembershipStatus,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { AuditService, MEMBER_RECORD_AUDIT_EVENT } from '../auth/audit.service';
import { hasPermission, OrganizationContext } from '../authorization/organization-context';
import { Permission, PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { DuplicateReviewsService } from '../duplicates/duplicates.service';
import { ChangeMemberStatusDto, CorrectMemberDto, CreateMemberDto } from './members.dto';

const S = MembershipStatus;

/**
 * Lifecycle moves a Membership Secretary may make (CH-06 §7.1, DEC-089,
 * DEC-090). Approval and rejection go through the request queue; transfers
 * through the transfer workflow. TERMINATED has no outgoing move. The database
 * trigger memberships_enforce_status_transition enforces the full table too.
 */
export const MEMBER_STATUS_TRANSITIONS: Readonly<
  Partial<Record<MembershipStatus, readonly MembershipStatus[]>>
> = {
  [S.ACTIVE]: [S.INACTIVE, S.TERMINATED],
  [S.INACTIVE]: [S.ACTIVE, S.TERMINATED],
};

export const MEMBER_NOT_FOUND_MESSAGE = 'Member was not found.';
export const MEMBERSHIP_NUMBER_TAKEN_MESSAGE =
  'Another member in this organization already has that membership number.';
export const ACTIVE_ELSEWHERE_MESSAGE =
  'This person already has an active membership in another organization of this church.';

const memberSelect = {
  id: true,
  status: true,
  membershipNumber: true,
  joinedAt: true,
  endedAt: true,
  personId: true,
  person: { select: { givenName: true, middleName: true, familyName: true } },
} satisfies Prisma.MembershipSelect;

type MemberRecord = Prisma.MembershipGetPayload<{ select: typeof memberSelect }>;

function toResponse(record: MemberRecord) {
  const { person } = record;
  return {
    id: record.id,
    status: record.status,
    membershipNumber: record.membershipNumber,
    joinedAt: record.joinedAt,
    endedAt: record.endedAt,
    person: {
      id: record.personId,
      givenName: person.givenName,
      middleName: person.middleName,
      familyName: person.familyName,
      displayName: [person.givenName, person.middleName, person.familyName]
        .filter((name): name is string => Boolean(name?.trim()))
        .join(' '),
    },
  };
}

/** Parses YYYY-MM-DD into midnight UTC, rejecting impossible and future dates. */
export function parseJoinedOn(value: string | null | undefined, now = new Date()): Date | null {
  if (value === null || value === undefined) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('joinedOn is not a valid date.');
  }
  if (date.getTime() > now.getTime()) {
    throw new BadRequestException('joinedOn cannot be in the future.');
  }
  if (date.getUTCFullYear() < 1900) {
    throw new BadRequestException('joinedOn must be in 1900 or later.');
  }
  return date;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Maps database rule violations raised by the member-record triggers. */
function databaseRuleMessage(error: unknown): string | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('Membership status cannot change')) {
    return 'The membership changed before this action was recorded. Refresh and try again.';
  }
  return null;
}

/**
 * Member record management (DEC-087 to DEC-090). Every operation runs in the
 * selected organization's tenant-scoped transaction with the
 * app.member_record_action purpose flag; the database independently requires
 * an assigned Membership Secretary.
 */
@Injectable()
export class MemberRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly duplicates?: DuplicateReviewsService,
  ) {}

  /** DEC-087: a staff-added member starts PENDING_APPROVAL. */
  async create(context: OrganizationContext, input: CreateMemberDto) {
    this.require(context, PERMISSION.MEMBER_CREATE);
    const joinedAt = parseJoinedOn(input.joinedOn);

    const created = await this.inRecordAction(context, async (transaction) => {
      // No RETURNING on people: a person without a membership is not yet
      // visible under the people read policies (see CH-04 §8.3).
      const personId = randomUUID();
      await transaction.person.createMany({
        data: {
          id: personId,
          tenantId: context.tenantId,
          givenName: input.givenName,
          middleName: input.middleName ?? null,
          familyName: input.familyName ?? null,
        },
      });

      let record: MemberRecord;
      try {
        record = await transaction.membership.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            personId,
            status: S.PENDING_APPROVAL,
            createdByAccountId: context.userAccountId,
            membershipNumber: input.membershipNumber ?? null,
            joinedAt,
          },
          select: memberSelect,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException(MEMBERSHIP_NUMBER_TAKEN_MESSAGE);
        }
        throw error;
      }

      await transaction.membershipHistory.create({
        data: {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          membershipId: record.id,
          event: MembershipHistoryEvent.CREATED,
          toStatus: S.PENDING_APPROVAL,
          actorAccountId: context.userAccountId,
        },
        select: { id: true },
      });
      await this.audit.record(
        {
          eventType: MEMBER_RECORD_AUDIT_EVENT.CREATED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'membership',
          targetId: record.id,
          metadata: { status: S.PENDING_APPROVAL },
        },
        transaction,
      );
      return toResponse(record);
    });
    // DEC-121: flagged after saving; the Secretary was warned before adding.
    const possibleDuplicates =
      (await this.duplicates?.flagNew(
        { tenantId: context.tenantId, organizationId: context.organizationId, userAccountId: context.userAccountId },
        created.id,
        'ENTRY',
      )) ?? 0;
    return { ...created, possibleDuplicates };
  }

  /** CH-06 §7.2: corrections keep the previous values in history. */
  async correct(context: OrganizationContext, memberId: string, input: CorrectMemberDto) {
    this.require(context, PERMISSION.MEMBER_UPDATE);
    const joinedAt =
      input.joinedOn === undefined ? undefined : parseJoinedOn(input.joinedOn);

    return this.inRecordAction(context, async (transaction) => {
      const current = await this.findMember(transaction, context, memberId);
      if (current.status === S.TRANSFERRED || current.status === S.REJECTED || current.status === S.MERGED) {
        throw new ConflictException('Transferred, rejected and merged memberships cannot be corrected.');
      }

      const personChanges: Prisma.PersonUpdateManyMutationInput = {};
      const membershipChanges: Prisma.MembershipUpdateManyMutationInput = {};
      const changes: Record<string, { from: string | null; to: string | null }> = {};
      const compare = (
        field: string,
        before: string | null,
        after: string | null | undefined,
        apply: (value: string | null) => void,
      ) => {
        if (after === undefined || after === before) return;
        changes[field] = { from: before, to: after };
        apply(after);
      };

      compare('givenName', current.person.givenName, input.givenName, (v) => {
        personChanges.givenName = v as string;
      });
      compare('middleName', current.person.middleName, input.middleName, (v) => {
        personChanges.middleName = v;
      });
      compare('familyName', current.person.familyName, input.familyName, (v) => {
        personChanges.familyName = v;
      });
      compare('membershipNumber', current.membershipNumber, input.membershipNumber, (v) => {
        membershipChanges.membershipNumber = v;
      });
      compare(
        'joinedOn',
        current.joinedAt ? current.joinedAt.toISOString().slice(0, 10) : null,
        joinedAt === undefined ? undefined : joinedAt?.toISOString().slice(0, 10) ?? null,
        () => {
          membershipChanges.joinedAt = joinedAt;
        },
      );

      if (Object.keys(changes).length === 0) {
        throw new BadRequestException('The correction does not change anything.');
      }

      if (Object.keys(personChanges).length > 0) {
        const updated = await transaction.person.updateMany({
          where: { id: current.personId, tenantId: context.tenantId },
          data: personChanges,
        });
        if (updated.count !== 1) throw new NotFoundException(MEMBER_NOT_FOUND_MESSAGE);
      }
      if (Object.keys(membershipChanges).length > 0) {
        try {
          const updated = await transaction.membership.updateMany({
            where: { id: current.id, status: current.status },
            data: membershipChanges,
          });
          if (updated.count !== 1) {
            throw new ConflictException(
              'The membership changed before this correction was recorded. Refresh and try again.',
            );
          }
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictException(MEMBERSHIP_NUMBER_TAKEN_MESSAGE);
          }
          throw error;
        }
      }

      await transaction.membershipHistory.create({
        data: {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          membershipId: current.id,
          event: MembershipHistoryEvent.CORRECTED,
          changes,
          reason: input.reason,
          actorAccountId: context.userAccountId,
        },
        select: { id: true },
      });
      // The audit trail names the fields only; values stay in the member's history.
      await this.audit.record(
        {
          eventType: MEMBER_RECORD_AUDIT_EVENT.CORRECTED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'membership',
          targetId: current.id,
          metadata: { fields: Object.keys(changes) },
        },
        transaction,
      );
      return toResponse(await this.findMember(transaction, context, memberId));
    });
  }

  /** DEC-089 / DEC-090 lifecycle changes, with a required reason. */
  async changeStatus(context: OrganizationContext, memberId: string, input: ChangeMemberStatusDto) {
    this.require(context, PERMISSION.MEMBERSHIP_STATUS_MANAGE);

    return this.inRecordAction(context, async (transaction) => {
      const current = await this.findMember(transaction, context, memberId);
      const allowed = MEMBER_STATUS_TRANSITIONS[current.status] ?? [];
      if (!allowed.includes(input.status)) {
        throw new ConflictException(
          `A ${current.status.toLowerCase().replaceAll('_', ' ')} membership cannot be changed to ${input.status.toLowerCase()}.`,
        );
      }

      try {
        const updated = await transaction.membership.updateMany({
          where: { id: current.id, status: current.status },
          data: {
            status: input.status,
            ...(input.status === S.TERMINATED ? { endedAt: new Date() } : {}),
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException(
            'The membership changed before this action was recorded. Refresh and try again.',
          );
        }
      } catch (error) {
        // A status change does not touch the membership number, so the only
        // unique rule it can hit is one ACTIVE membership per tenant (DEC-077).
        if (isUniqueViolation(error)) {
          throw new ConflictException(ACTIVE_ELSEWHERE_MESSAGE);
        }
        const message = databaseRuleMessage(error);
        if (message) throw new ConflictException(message);
        throw error;
      }

      await transaction.membershipHistory.create({
        data: {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          membershipId: current.id,
          event: MembershipHistoryEvent.STATUS_CHANGED,
          fromStatus: current.status,
          toStatus: input.status,
          reason: input.reason,
          actorAccountId: context.userAccountId,
        },
        select: { id: true },
      });
      await this.audit.record(
        {
          eventType: MEMBER_RECORD_AUDIT_EVENT.STATUS_CHANGED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'membership',
          targetId: current.id,
          metadata: { fromStatus: current.status, toStatus: input.status },
        },
        transaction,
      );
      return toResponse(await this.findMember(transaction, context, memberId));
    });
  }

  async history(context: OrganizationContext, memberId: string) {
    this.require(context, PERMISSION.MEMBERSHIP_HISTORY_READ);
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertActiveOrganization(transaction, context);
        await this.findMember(transaction, context, memberId);
        const entries = await transaction.membershipHistory.findMany({
          where: { tenantId: context.tenantId, organizationId: context.organizationId, membershipId: memberId },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          take: 200,
          select: {
            id: true,
            event: true,
            fromStatus: true,
            toStatus: true,
            changes: true,
            reason: true,
            occurredAt: true,
            actorAccount: { select: { email: true } },
          },
        });
        return {
          items: entries.map(({ actorAccount, ...entry }) => ({
            ...entry,
            actorEmail: actorAccount?.email ?? null,
          })),
        };
      },
    );
  }

  private require(context: OrganizationContext, permission: Permission) {
    if (!hasPermission(context, permission)) {
      throw new ForbiddenException('Member record management is not authorized.');
    }
  }

  private inRecordAction<T>(
    context: OrganizationContext,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertActiveOrganization(transaction, context);
        await transaction.$queryRaw`
          SELECT set_config('app.member_record_action', 'true', true)
        `;
        return operation(transaction);
      },
    );
  }

  private async assertActiveOrganization(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
  ) {
    const organization = await transaction.organization.findFirst({
      where: {
        id: context.organizationId,
        tenantId: context.tenantId,
        status: OrganizationStatus.ACTIVE,
        tenant: { status: TenantStatus.ACTIVE },
      },
      select: { id: true },
    });
    if (!organization) {
      throw new ForbiddenException('Member record management is not authorized.');
    }
  }

  private async findMember(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    memberId: string,
  ): Promise<MemberRecord> {
    const record = await transaction.membership.findFirst({
      where: { id: memberId, tenantId: context.tenantId, organizationId: context.organizationId },
      select: memberSelect,
    });
    if (!record) throw new NotFoundException(MEMBER_NOT_FOUND_MESSAGE);
    return record;
  }
}
