import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../communications/notification.service';
import { Prisma, UserAccountStatus } from '@prisma/client';
import { AuditService, ORGANIZATION_ASSIGNMENT_AUDIT_EVENT } from '../auth/audit.service';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { ASSIGNABLE_ROLES, roleRequiresMfa } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { CreateOrganizationAssignmentDto } from './organization-assignments.dto';

/**
 * One response for every missing or ineligible target, so the endpoint cannot
 * be used to learn whether an email address has an account (DEC-084).
 */
export const ASSIGNMENT_TARGET_UNAVAILABLE_MESSAGE =
  'No eligible account was found for that email address. The person needs an active, verified account, and Organization Administrator or Pastor roles also require them to set up an authenticator.';
export const ASSIGNMENT_CONFLICT_MESSAGE =
  'This account already has an active role in this organization.';
export const ASSIGNMENT_NOT_FOUND_MESSAGE = 'The assignment was not found.';
export const SELF_ASSIGNMENT_MESSAGE =
  'You cannot change your own access through this workflow.';
export const LAST_ADMINISTRATOR_MESSAGE =
  'The last active Organization Administrator cannot be revoked.';

/** Raised by the organization_assignments_protect_last_administrator trigger. */
const LAST_ADMINISTRATOR_DATABASE_MESSAGE =
  'last active organization administrator';

/** Assignment lookups per administrator, to slow email probing. */
export const ASSIGNMENT_CREATE_RATE_LIMIT = { limit: 30, windowSeconds: 15 * 60 };

const assignmentSelect = {
  id: true,
  role: true,
  createdAt: true,
  userAccount: { select: { id: true, email: true } },
} satisfies Prisma.OrganizationAssignmentSelect;

type AssignmentRecord = Prisma.OrganizationAssignmentGetPayload<{
  select: typeof assignmentSelect;
}>;

function toResponse(record: AssignmentRecord) {
  return {
    id: record.id,
    userAccountId: record.userAccount.id,
    email: record.userAccount.email,
    role: record.role,
    createdAt: record.createdAt,
  };
}

/**
 * Organization assignment administration. Callers must already hold the
 * relevant organization.assignment.* permission (OrganizationContextGuard);
 * the database independently restricts these writes to active, MFA-enrolled
 * administrators of the transaction's organization.
 */
@Injectable()
export class OrganizationAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rateLimit: AuthRateLimitService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  list(context: OrganizationContext) {
    return this.inContext(context, async (transaction) => {
      const records = await transaction.organizationAssignment.findMany({
        where: {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          revokedAt: null,
        },
        select: assignmentSelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return { items: records.map(toResponse) };
    });
  }

  async create(context: OrganizationContext, input: CreateOrganizationAssignmentDto) {
    const created = await this.createAssignment(context, input);
    await this.notifyRole(context, created.id, created.userAccountId, created.role, 'given');
    return created;
  }

  async revoke(context: OrganizationContext, assignmentId: string) {
    const revoked = await this.revokeAssignment(context, assignmentId);
    await this.notifyRole(context, revoked.id, revoked.userAccountId, revoked.role, 'removed');
    return revoked;
  }

  private async notifyRole(context: OrganizationContext, assignmentId: string, accountId: string, role: string, change: 'given' | 'removed') {
    const label = role.toLowerCase().replace(/_/g, ' ');
    await this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      { accounts: [accountId] },
      {
        category: 'ROLE',
        title: change === 'given' ? `You were given the ${label} role` : `Your ${label} role was removed`,
        link: '/app',
        dedupeKey: `assignment:${assignmentId}:${change}`,
      },
    );
  }

  private async createAssignment(context: OrganizationContext, input: CreateOrganizationAssignmentDto) {
    if (!ASSIGNABLE_ROLES.includes(input.role)) {
      throw new BadRequestException('This role cannot be assigned.');
    }
    await this.rateLimit.assertAllowed(
      'organization.assignment.create',
      [{ value: context.userAccountId, limit: ASSIGNMENT_CREATE_RATE_LIMIT.limit }],
      ASSIGNMENT_CREATE_RATE_LIMIT.windowSeconds,
    );

    return this.inContext(context, async (transaction) => {
      const target = await transaction.userAccount.findUnique({
        where: { email: input.email },
        select: {
          id: true,
          status: true,
          emailVerifiedAt: true,
          mfaCredential: { select: { enabledAt: true } },
        },
      });

      if (target?.id === context.userAccountId) {
        throw new ForbiddenException(SELF_ASSIGNMENT_MESSAGE);
      }
      const eligible =
        target !== null &&
        target.status === UserAccountStatus.ACTIVE &&
        target.emailVerifiedAt !== null &&
        (!roleRequiresMfa(input.role) || Boolean(target.mfaCredential?.enabledAt));
      if (!eligible) {
        throw new UnprocessableEntityException(ASSIGNMENT_TARGET_UNAVAILABLE_MESSAGE);
      }

      let record: AssignmentRecord;
      try {
        record = await transaction.organizationAssignment.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            userAccountId: target.id,
            role: input.role,
          },
          select: assignmentSelect,
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(ASSIGNMENT_CONFLICT_MESSAGE);
        }
        throw error;
      }

      await this.audit.record(
        {
          eventType: ORGANIZATION_ASSIGNMENT_AUDIT_EVENT.CREATED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'organization_assignment',
          targetId: record.id,
          metadata: { targetAccountId: target.id, role: input.role },
        },
        transaction,
      );
      return toResponse(record);
    });
  }

  private revokeAssignment(context: OrganizationContext, assignmentId: string) {
    return this.inContext(context, async (transaction) => {
      const target = await transaction.organizationAssignment.findFirst({
        where: {
          id: assignmentId,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          revokedAt: null,
        },
        select: { id: true, userAccountId: true, role: true },
      });
      if (!target) {
        throw new NotFoundException(ASSIGNMENT_NOT_FOUND_MESSAGE);
      }
      if (target.userAccountId === context.userAccountId) {
        throw new ForbiddenException(SELF_ASSIGNMENT_MESSAGE);
      }

      const revokedAt = new Date();
      let updated: Prisma.BatchPayload;
      try {
        updated = await transaction.organizationAssignment.updateMany({
          where: { id: target.id, revokedAt: null },
          data: { revokedAt },
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.includes(LAST_ADMINISTRATOR_DATABASE_MESSAGE)
        ) {
          throw new ConflictException(LAST_ADMINISTRATOR_MESSAGE);
        }
        throw error;
      }
      if (updated.count !== 1) {
        // Revoked concurrently by another request.
        throw new NotFoundException(ASSIGNMENT_NOT_FOUND_MESSAGE);
      }

      await this.audit.record(
        {
          eventType: ORGANIZATION_ASSIGNMENT_AUDIT_EVENT.REVOKED,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          actorAccountId: context.userAccountId,
          targetType: 'organization_assignment',
          targetId: target.id,
          metadata: { targetAccountId: target.userAccountId, role: target.role },
        },
        transaction,
      );
      return {
        id: target.id,
        userAccountId: target.userAccountId,
        role: target.role,
        revokedAt,
      };
    });
  }

  private inContext<T>(
    context: OrganizationContext,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      operation,
    );
  }
}
