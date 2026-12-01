import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DuplicateReviewStatus, OrganizationStatus, Prisma, TenantStatus } from '@prisma/client';
import { AuditService, DUPLICATE_AUDIT_EVENT } from '../auth/audit.service';
import { hasPermission, OrganizationContext } from '../authorization/organization-context';
import { Permission, PERMISSION } from '../authorization/permissions';
import { NotificationService } from '../communications/notification.service';
import { PrismaService } from '../database/prisma.service';
import { DuplicateReviewQueryDto, NameCheckDto, ProposeMergeDto } from './duplicates.dto';

export const DUPLICATE_NOT_AUTHORIZED_MESSAGE = 'Duplicate review is not available for your role.';
export const DUPLICATE_NOT_FOUND_MESSAGE = 'This review was not found.';

/** Why a merge cannot happen (DEC-123), as the database names it. */
export const MERGE_PROBLEM_MESSAGES: Record<string, string> = {
  duplicate_not_current: 'One of these records is no longer pending, active or inactive.',
  duplicate_transfer_in_progress: 'One of these records has a transfer in progress. Finish or reject it first.',
  duplicate_two_accounts: 'Both people have their own sign-in account, so they cannot be merged into one.',
  duplicate_keep_approved: 'Keep the approved record: a pending record cannot replace an approved one.',
  duplicate_other_unit: 'The other person still belongs to another branch or congregation, so their sign-in cannot move.',
};

function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  for (const [code, message] of Object.entries(MERGE_PROBLEM_MESSAGES)) {
    if (text.includes(code)) {
      return code === 'duplicate_not_current' ? new ConflictException(message) : new UnprocessableEntityException(message);
    }
  }
  if (text.includes('different Membership Secretary must approve')) {
    return new ConflictException('A different Membership Secretary must approve this merge.');
  }
  if (text.includes('cannot change this way')) {
    return new ConflictException('This review has already been decided or changed. Refresh the page.');
  }
  if (text.includes('review was not found')) return new NotFoundException(DUPLICATE_NOT_FOUND_MESSAGE);
  if (text.includes('Choose one of the two records')) return new BadRequestException('Choose one of the two records to keep.');
  if (text.includes('duplicate_reviews_reason_length')) return new BadRequestException('Give a reason of 3 to 500 characters.');
  if (text.includes('Only a Membership Secretary') || text.includes('not available for your role') || text.includes('row-level security')) {
    return new ForbiddenException(DUPLICATE_NOT_AUTHORIZED_MESSAGE);
  }
  return null;
}

const recordSelect = {
  id: true,
  status: true,
  membershipNumber: true,
  joinedAt: true,
  createdAt: true,
  requestedByAccountId: true,
  person: { select: { givenName: true, middleName: true, familyName: true } },
} satisfies Prisma.MembershipSelect;
type RecordRow = Prisma.MembershipGetPayload<{ select: typeof recordSelect }>;

type Facts = {
  membership_id: string;
  has_sign_in_account: boolean;
  transfer_in_progress: boolean;
  attendance_marks: number | null;
  ministry_places: number | null;
  keep_problem: string | null;
};

function summary(row: RecordRow) {
  const { givenName, middleName, familyName } = row.person;
  return {
    membershipId: row.id,
    displayName: [givenName, middleName, familyName].filter(Boolean).join(' '),
    givenName,
    middleName,
    familyName,
    status: row.status,
    membershipNumber: row.membershipNumber,
    joinedAt: row.joinedAt,
    addedAt: row.createdAt,
    // Requested through self-service rather than added by staff.
    selfService: row.requestedByAccountId !== null,
  };
}

const OPEN_STATES = [DuplicateReviewStatus.OPEN, DuplicateReviewStatus.MERGE_PROPOSED];
const DECIDED_STATES = [DuplicateReviewStatus.MERGED, DuplicateReviewStatus.NOT_DUPLICATE];
const MAX_LISTED = 100;

/**
 * Duplicate review (DEC-120 to DEC-123). Reads run with the caller's
 * organization context under RLS; every decision goes through the
 * app_duplicate_* database functions, which check the Secretary, the review
 * state and the merge rules again.
 */
@Injectable()
export class DuplicateReviewsService {
  private readonly logger = new Logger(DuplicateReviewsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async list(context: OrganizationContext, query: DuplicateReviewQueryDto) {
    this.require(context, PERMISSION.DUPLICATE_READ);
    const decided = query.state === 'decided';
    return this.inContext(context, async (transaction) => {
      const [reviews, open] = await Promise.all([
        transaction.duplicateReview.findMany({
          where: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            status: { in: decided ? DECIDED_STATES : OPEN_STATES },
          },
          orderBy: decided ? [{ decidedAt: 'desc' }, { id: 'asc' }] : [{ flaggedAt: 'asc' }, { id: 'asc' }],
          take: MAX_LISTED,
        }),
        transaction.duplicateReview.count({
          where: { tenantId: context.tenantId, organizationId: context.organizationId, status: { in: OPEN_STATES } },
        }),
      ]);
      const records = await this.records(
        transaction,
        context,
        reviews.flatMap((review) => [review.membershipAId, review.membershipBId]),
      );
      return {
        open,
        canResolve: hasPermission(context, PERMISSION.DUPLICATE_RESOLVE),
        items: reviews.map((review) => ({
          id: review.id,
          status: review.status,
          source: review.source,
          flaggedAt: review.flaggedAt,
          records: [records.get(review.membershipAId), records.get(review.membershipBId)].filter(Boolean),
          keepMembershipId: review.keepMembershipId,
          proposedByYou: review.proposedByAccountId === context.userAccountId,
          proposedAt: review.proposedAt,
          decidedAt: review.decidedAt,
        })),
      };
    });
  }

  async get(context: OrganizationContext, reviewId: string) {
    this.require(context, PERMISSION.DUPLICATE_READ);
    return this.inContext(context, async (transaction) => {
      const review = await transaction.duplicateReview.findFirst({
        where: { id: reviewId, tenantId: context.tenantId, organizationId: context.organizationId },
      });
      if (!review) throw new NotFoundException(DUPLICATE_NOT_FOUND_MESSAGE);
      let facts: Facts[];
      try {
        facts = await transaction.$queryRaw<Facts[]>`SELECT * FROM "app_duplicate_review_facts"(${review.id}::uuid)`;
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      const records = await this.records(transaction, context, [review.membershipAId, review.membershipBId]);
      const canResolve = hasPermission(context, PERMISSION.DUPLICATE_RESOLVE);
      const proposedByYou = review.proposedByAccountId === context.userAccountId;
      return {
        id: review.id,
        status: review.status,
        source: review.source,
        flaggedAt: review.flaggedAt,
        records: [review.membershipAId, review.membershipBId].map((id) => {
          const fact = facts.find(({ membership_id }) => membership_id === id);
          return {
            ...records.get(id)!,
            hasSignInAccount: fact?.has_sign_in_account ?? false,
            transferInProgress: fact?.transfer_in_progress ?? false,
            attendanceMarks: fact?.attendance_marks ?? null,
            ministryPlaces: fact?.ministry_places ?? null,
            // Why this record could not be the one kept, if it could not.
            keepProblem: fact?.keep_problem ? (MERGE_PROBLEM_MESSAGES[fact.keep_problem] ?? fact.keep_problem) : null,
          };
        }),
        keepMembershipId: review.keepMembershipId,
        proposalReason: review.proposalReason,
        proposedAt: review.proposedAt,
        proposedByYou,
        decisionReason: review.decisionReason,
        decidedAt: review.decidedAt,
        decidedByYou: review.decidedByAccountId === context.userAccountId,
        closedAt: review.closedAt,
        can: {
          decide: canResolve && review.status === DuplicateReviewStatus.OPEN,
          approve: canResolve && review.status === DuplicateReviewStatus.MERGE_PROPOSED && !proposedByYou,
          decline: canResolve && review.status === DuplicateReviewStatus.MERGE_PROPOSED,
        },
      };
    });
  }

  /** DEC-121: flag every matching pair among existing records. */
  async scan(context: OrganizationContext) {
    this.require(context, PERMISSION.DUPLICATE_RESOLVE);
    const flagged = await this.inContext(context, async (transaction) => {
      const count = await this.call(transaction, Prisma.sql`SELECT "app_duplicate_scan"() AS value`);
      await this.record(transaction, context, DUPLICATE_AUDIT_EVENT.SCANNED, null, { flagged: count });
      return count;
    });
    return { flagged };
  }

  /** DEC-121: current records whose names match, before a Secretary adds someone. */
  async nameCheck(context: OrganizationContext, input: NameCheckDto) {
    this.require(context, PERMISSION.MEMBER_CREATE);
    return this.inContext(context, async (transaction) => {
      let ids: Array<{ id: string }>;
      try {
        ids = await transaction.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "app_duplicate_matches"(${input.givenName}, ${input.middleName ?? null}, ${input.familyName ?? null}) AS id
        `;
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      const records = await this.records(transaction, context, ids.map(({ id }) => id));
      return { matches: ids.map(({ id }) => records.get(id)).filter(Boolean) };
    });
  }

  async notSame(context: OrganizationContext, reviewId: string, reason: string) {
    this.require(context, PERMISSION.DUPLICATE_RESOLVE);
    await this.inContext(context, async (transaction) => {
      await this.execute(transaction, Prisma.sql`SELECT "app_duplicate_not_same"(${reviewId}::uuid, ${reason})`);
      await this.record(transaction, context, DUPLICATE_AUDIT_EVENT.NOT_SAME, reviewId);
    });
    return this.get(context, reviewId);
  }

  async propose(context: OrganizationContext, reviewId: string, input: ProposeMergeDto) {
    this.require(context, PERMISSION.DUPLICATE_RESOLVE);
    await this.inContext(context, async (transaction) => {
      await this.execute(
        transaction,
        Prisma.sql`SELECT "app_duplicate_propose_merge"(${reviewId}::uuid, ${input.keepMembershipId}::uuid, ${input.reason})`,
      );
      await this.record(transaction, context, DUPLICATE_AUDIT_EVENT.MERGE_PROPOSED, reviewId, {
        keepMembershipId: input.keepMembershipId,
      });
    });
    const review = await this.get(context, reviewId);
    // The second Secretary's work queue (DEC-123).
    await this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      { kind: 'SECRETARIES' },
      {
        category: 'WORK_QUEUE',
        title: 'A merge of duplicate records is waiting for approval',
        link: `/app/duplicates/${reviewId}`,
        dedupeKey: `duplicate:${reviewId}:proposed:${review.proposedAt?.toISOString() ?? ''}`,
      },
    );
    return review;
  }

  async decline(context: OrganizationContext, reviewId: string) {
    this.require(context, PERMISSION.DUPLICATE_RESOLVE);
    await this.inContext(context, async (transaction) => {
      await this.execute(transaction, Prisma.sql`SELECT "app_duplicate_decline_merge"(${reviewId}::uuid)`);
      await this.record(transaction, context, DUPLICATE_AUDIT_EVENT.MERGE_DECLINED, reviewId);
    });
    return this.get(context, reviewId);
  }

  async approve(context: OrganizationContext, reviewId: string) {
    this.require(context, PERMISSION.DUPLICATE_RESOLVE);
    const moved = await this.inContext(context, async (transaction) => {
      let rows: Array<{ result: Record<string, unknown> }>;
      try {
        rows = await transaction.$queryRaw<Array<{ result: Record<string, unknown> }>>`
          SELECT "app_duplicate_merge"(${reviewId}::uuid) AS result
        `;
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      const result = rows[0].result;
      await this.record(transaction, context, DUPLICATE_AUDIT_EVENT.MERGED, reviewId, result as Prisma.InputJsonObject);
      return result;
    });
    return { review: await this.get(context, reviewId), moved };
  }

  /**
   * Flags a newly added or requested record (DEC-121), after it has been
   * saved, in its own transaction: a failure is logged and never undoes the
   * record (a later scan finds the pair). Secretaries are told when anything
   * was flagged.
   */
  async flagNew(
    target: { tenantId: string; organizationId: string; userAccountId: string },
    membershipId: string,
    source: 'ENTRY' | 'REQUEST',
  ): Promise<number> {
    let count = 0;
    try {
      count = await this.prisma.withTenantOrganizationAndUserAccount(
        target.tenantId,
        target.organizationId,
        target.userAccountId,
        async (transaction) => {
          const flagged = await this.call(
            transaction,
            Prisma.sql`SELECT "app_duplicate_flag"(${membershipId}::uuid, ${source}::"DuplicateReviewSource") AS value`,
          );
          if (flagged > 0) {
            await this.audit.record(
              {
                eventType: DUPLICATE_AUDIT_EVENT.FLAGGED,
                tenantId: target.tenantId,
                organizationId: target.organizationId,
                actorAccountId: target.userAccountId,
                targetType: 'membership',
                targetId: membershipId,
                metadata: { source, flagged },
              },
              transaction,
            );
          }
          return flagged;
        },
      );
    } catch (error) {
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : 'unknown';
      this.logger.warn(JSON.stringify({ event: 'duplicate.flag_failed', source, code }));
      return 0;
    }
    if (count > 0) {
      await this.notifications?.notify(
        { tenantId: target.tenantId, organizationId: target.organizationId, actorAccountId: target.userAccountId },
        { kind: 'SECRETARIES' },
        {
          category: 'WORK_QUEUE',
          title: 'Possible duplicate records are waiting for review',
          link: '/app/duplicates',
          dedupeKey: `duplicate:flagged:${membershipId}`,
        },
      );
    }
    return count;
  }

  private async records(transaction: Prisma.TransactionClient, context: OrganizationContext, ids: string[]) {
    const rows = await transaction.membership.findMany({
      where: { id: { in: [...new Set(ids)] }, tenantId: context.tenantId, organizationId: context.organizationId },
      select: recordSelect,
    });
    return new Map(rows.map((row) => [row.id, summary(row)]));
  }

  private async call(transaction: Prisma.TransactionClient, sql: Prisma.Sql): Promise<number> {
    try {
      const [row] = await transaction.$queryRaw<Array<{ value: number }>>(sql);
      return Number(row?.value ?? 0);
    } catch (error) {
      throw databaseRuleError(error) ?? error;
    }
  }

  private async execute(transaction: Prisma.TransactionClient, sql: Prisma.Sql) {
    try {
      await transaction.$executeRaw(sql);
    } catch (error) {
      throw databaseRuleError(error) ?? error;
    }
  }

  private record(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    eventType: (typeof DUPLICATE_AUDIT_EVENT)[keyof typeof DUPLICATE_AUDIT_EVENT],
    reviewId: string | null,
    metadata?: Prisma.InputJsonObject,
  ) {
    return this.audit.record(
      {
        eventType,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        actorAccountId: context.userAccountId,
        targetType: reviewId ? 'duplicate_review' : 'organization',
        targetId: reviewId ?? context.organizationId,
        ...(metadata ? { metadata } : {}),
      },
      transaction,
    );
  }

  private require(context: OrganizationContext, permission: Permission) {
    if (!hasPermission(context, permission)) throw new ForbiddenException(DUPLICATE_NOT_AUTHORIZED_MESSAGE);
  }

  private inContext<T>(context: OrganizationContext, operation: (transaction: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        const active = await transaction.organization.findFirst({
          where: {
            id: context.organizationId,
            tenantId: context.tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { id: true },
        });
        if (!active) throw new ForbiddenException(DUPLICATE_NOT_AUTHORIZED_MESSAGE);
        return operation(transaction);
      },
    );
  }
}

