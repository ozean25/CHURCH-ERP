import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../communications/notification.service';
import { DuplicateReviewsService } from '../duplicates/duplicates.service';
import {
  MembershipHistoryEvent,
  MembershipStatus,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  AuditService,
  MEMBERSHIP_AUDIT_EVENT,
  MembershipAuditEvent,
} from '../auth/audit.service';
import { PrismaService } from '../database/prisma.service';
import {
  hasPermission,
  OrganizationContext,
} from '../authorization/organization-context';
import {
  Permission,
  PERMISSION,
} from '../authorization/permissions';
import {
  CreateMembershipRequestDto,
  DEFAULT_REQUEST_PAGE_SIZE,
  ListMembershipRequestsQueryDto,
  ListRequestableOrganizationsQueryDto,
  MAX_REQUEST_PAGE_SIZE,
  RequestableOrganization,
  REVIEWABLE_REQUEST_STATUSES,
} from './membership-requests.dto';

const ACCESS_DENIED_MESSAGE = 'Membership request access is not authorized.';
const ORGANIZATION_UNAVAILABLE_MESSAGE =
  'The selected organization is not available for membership requests.';

/**
 * Memberships that go through the review queue: self-service requests and
 * staff-added records (DEC-087). Memberships created by transfer completion
 * have neither and are not reviewable.
 */
const REVIEWABLE_SOURCES: Prisma.MembershipWhereInput[] = [
  { requestedByAccountId: { not: null } },
  { createdByAccountId: { not: null } },
];

type MembershipRequestRecord = {
  id: string;
  tenantId: string;
  organizationId: string;
  requestedByAccountId: string | null;
  createdByAccountId?: string | null;
  status: MembershipStatus;
  createdAt: Date;
  joinedAt: Date | null;
  person: {
    id: string;
    givenName: string;
    middleName: string | null;
    familyName: string | null;
  };
};

function toRequestResponse(record: MembershipRequestRecord) {
  const { person } = record;
  const displayName = [person.givenName, person.middleName, person.familyName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(' ');

  return {
    id: record.id,
    organizationId: record.organizationId,
    status: record.status,
    source: record.requestedByAccountId ? 'SELF_SERVICE' : 'STAFF_ADDED',
    submittedAt: record.createdAt,
    joinedAt: record.joinedAt,
    person: {
      id: person.id,
      givenName: person.givenName,
      middleName: person.middleName,
      familyName: person.familyName,
      displayName,
    },
  };
}

@Injectable()
export class MembershipRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly duplicates?: DuplicateReviewsService,
  ) {}

  async listRequestableOrganizations(
    query: ListRequestableOrganizationsQueryDto,
  ) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_REQUEST_PAGE_SIZE;
    if (
      page < 1 ||
      pageSize < 1 ||
      pageSize > MAX_REQUEST_PAGE_SIZE ||
      !Number.isSafeInteger((page - 1) * pageSize)
    ) {
      throw new BadRequestException('Organization pagination is invalid.');
    }

    const rows = await this.prisma.$queryRaw<RequestableOrganization[]>`
      SELECT "id", "name", "type"
      FROM public.list_requestable_organizations(
        ${query.q?.trim() ?? ''},
        CAST(${pageSize + 1} AS INTEGER),
        CAST(${(page - 1) * pageSize} AS INTEGER)
      )
    `;
    const hasMore = rows.length > pageSize;

    return {
      items: rows.slice(0, pageSize),
      page,
      pageSize,
      hasMore,
    };
  }

  async createRequest(
    userAccountId: string,
    request: CreateMembershipRequestDto,
  ) {
    const created = await this.submitRequest(userAccountId, request);
    const [target] = await this.prisma.$queryRaw<Array<{ tenant_id: string }>>`
      SELECT "tenant_id" FROM public.resolve_requestable_organization(${created.organizationId}::uuid)
    `;
    if (target) {
      await this.notifications?.notify(
        { tenantId: target.tenant_id, organizationId: created.organizationId, actorAccountId: userAccountId },
        { kind: 'SECRETARIES' },
        {
          category: 'WORK_QUEUE',
          title: 'A new membership request is waiting for review',
          link: `/app/requests/${created.id}`,
          dedupeKey: `membership-request:${created.id}:submitted`,
        },
      );
      // DEC-121: Secretaries see a match in their duplicate queue; the
      // requester is told nothing about other people.
      await this.duplicates?.flagNew(
        { tenantId: target.tenant_id, organizationId: created.organizationId, userAccountId },
        created.id,
        'REQUEST',
      );
    }
    return created;
  }

  private async submitRequest(
    userAccountId: string,
    request: CreateMembershipRequestDto,
  ) {
    const [target] = await this.prisma.$queryRaw<
      Array<{ organization_id: string; tenant_id: string }>
    >`
      SELECT "organization_id", "tenant_id"
      FROM public.resolve_requestable_organization(${request.organizationId}::uuid)
    `;
    if (!target) {
      throw new NotFoundException(ORGANIZATION_UNAVAILABLE_MESSAGE);
    }

    return this.prisma.withTenantOrganizationAndUserAccount(
      target.tenant_id,
      target.organization_id,
      userAccountId,
      async (transaction) => {
        await transaction.$queryRaw`
          SELECT set_config('app.membership_request_action', 'true', true)
        `;
        await transaction.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_advisory_xact_lock(hashtextextended(${userAccountId}, 0))
            IS NULL AS locked
        `;

        const [account, organization] = await Promise.all([
          transaction.userAccount.findFirst({
            where: {
              id: userAccountId,
              status: 'ACTIVE',
              emailVerifiedAt: { not: null },
            },
            select: { id: true },
          }),
          transaction.organization.findFirst({
            where: {
              id: target.organization_id,
              tenantId: target.tenant_id,
              status: OrganizationStatus.ACTIVE,
              tenant: { status: TenantStatus.ACTIVE },
            },
            select: { id: true },
          }),
        ]);
        if (!account) {
          throw new ForbiddenException('A verified account is required.');
        }
        if (!organization) {
          throw new NotFoundException(ORGANIZATION_UNAVAILABLE_MESSAGE);
        }

        const personLink = await transaction.accountPersonLink.findFirst({
          where: { userAccountId },
          select: { personId: true, tenantId: true },
        });
        if (personLink && personLink.tenantId !== target.tenant_id) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }

        let personId = personLink?.personId;
        if (!personId) {
          if (!request.givenName?.trim()) {
            throw new BadRequestException('A given name is required.');
          }
          const newPersonId = randomUUID();
          await transaction.person.createMany({
            data: {
              id: newPersonId,
              tenantId: target.tenant_id,
              givenName: request.givenName.trim(),
              middleName: request.middleName?.trim() || null,
              familyName: request.familyName?.trim() || null,
            },
          });
          personId = newPersonId;
        }

        const existingMembership = await transaction.membership.findFirst({
          where: {
            tenantId: target.tenant_id,
            organizationId: target.organization_id,
            personId,
            status: { not: MembershipStatus.REJECTED },
          },
          select: { id: true },
        });
        if (existingMembership) {
          throw new ConflictException(
            'A membership record already exists for this person and organization.',
          );
        }

        const membership = await transaction.membership.create({
          data: {
            tenantId: target.tenant_id,
            organizationId: target.organization_id,
            personId,
            requestedByAccountId: userAccountId,
            status: MembershipStatus.PENDING_VERIFICATION,
          },
          select: {
            id: true,
            tenantId: true,
            organizationId: true,
            requestedByAccountId: true,
            createdByAccountId: true,
            status: true,
            createdAt: true,
            joinedAt: true,
            person: {
              select: {
                id: true,
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });

        if (!personLink) {
          await transaction.accountPersonLink.create({
            data: {
              userAccountId,
              personId,
              tenantId: target.tenant_id,
            },
            select: { id: true },
          });
        }

        await this.audit.record(
          {
            eventType: MEMBERSHIP_AUDIT_EVENT.REQUEST_SUBMITTED,
            tenantId: target.tenant_id,
            organizationId: target.organization_id,
            actorAccountId: userAccountId,
            targetType: 'membership',
            targetId: membership.id,
            metadata: { status: MembershipStatus.PENDING_VERIFICATION },
          },
          transaction,
        );

        return toRequestResponse(membership);
      },
    );
  }

  async listMyRequests(
    userAccountId: string,
    query: ListMembershipRequestsQueryDto,
  ) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_REQUEST_PAGE_SIZE;
    if (
      page < 1 ||
      pageSize < 1 ||
      pageSize > MAX_REQUEST_PAGE_SIZE ||
      !Number.isSafeInteger((page - 1) * pageSize)
    ) {
      throw new BadRequestException('Membership request pagination is invalid.');
    }

    return this.prisma.withUserAccount(
      userAccountId,
      async (transaction) => {
        const where: Prisma.MembershipWhereInput = {
          requestedByAccountId: userAccountId,
        };
        const [records, total] = await Promise.all([
          transaction.membership.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: {
              id: true,
              tenantId: true,
              organizationId: true,
              requestedByAccountId: true,
              createdByAccountId: true,
              status: true,
              createdAt: true,
              joinedAt: true,
              personId: true,
            },
          }),
          transaction.membership.count({ where }),
        ]);

        let organizationNames = new Map<string, string>();
        let detailedRecords: MembershipRequestRecord[] = [];
        if (records.length > 0) {
          const tenantIds = new Set(records.map(({ tenantId }) => tenantId));
          if (tenantIds.size !== 1) {
            throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
          }
          const tenantId = records[0].tenantId;
          await transaction.$queryRaw`
            SELECT set_config('app.tenant_id', ${tenantId}, true)
          `;
          const [organizations, loadedRecords] = await Promise.all([
            transaction.organization.findMany({
              where: {
                tenantId,
                id: {
                  in: records.map(({ organizationId }) => organizationId),
                },
              },
              select: { id: true, name: true },
            }),
            transaction.membership.findMany({
              where: {
                id: { in: records.map(({ id }) => id) },
                requestedByAccountId: userAccountId,
              },
              select: {
                id: true,
                tenantId: true,
                organizationId: true,
                requestedByAccountId: true,
                createdByAccountId: true,
                status: true,
                createdAt: true,
                joinedAt: true,
                person: {
                  select: {
                    id: true,
                    givenName: true,
                    middleName: true,
                    familyName: true,
                  },
                },
              },
            }),
          ]);
          organizationNames = new Map(
            organizations.map(({ id, name }) => [id, name]),
          );
          const detailedRecordById = new Map(
            loadedRecords.map((record) => [record.id, record]),
          );
          detailedRecords = records.map((record) => {
            const detailedRecord = detailedRecordById.get(record.id);
            if (!detailedRecord) {
              throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
            }
            return detailedRecord;
          });
        }

        return {
          items: detailedRecords.map((record) => ({
            ...toRequestResponse(record),
            organizationName:
              organizationNames.get(record.organizationId) ??
              'Organization no longer available',
          })),
          page,
          pageSize,
          total,
        };
      },
    );
  }

  async listRequests(
    context: OrganizationContext,
    query: ListMembershipRequestsQueryDto,
  ) {
    const { page, pageSize } = this.getPage(query.page, query.pageSize);
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertReviewer(
          transaction,
          context,
          PERMISSION.MEMBERSHIP_REQUEST_READ,
        );
        const statuses = query.status
          ? [query.status]
          : [...REVIEWABLE_REQUEST_STATUSES];
        const where: Prisma.MembershipWhereInput = {
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          OR: REVIEWABLE_SOURCES,
          status: { in: statuses },
        };
        const [records, total] = await Promise.all([
          transaction.membership.findMany({
            where,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: {
              id: true,
              tenantId: true,
              organizationId: true,
              requestedByAccountId: true,
              createdByAccountId: true,
              status: true,
              createdAt: true,
              joinedAt: true,
              person: {
                select: {
                  id: true,
                  givenName: true,
                  middleName: true,
                  familyName: true,
                },
              },
            },
          }),
          transaction.membership.count({ where }),
        ]);

        return {
          items: records.map(toRequestResponse),
          page,
          pageSize,
          total,
        };
      },
    );
  }

  async getRequest(context: OrganizationContext, requestId: string) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertReviewer(
          transaction,
          context,
          PERMISSION.MEMBERSHIP_REQUEST_READ,
        );
        const record = await transaction.membership.findFirst({
          where: {
            id: requestId,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            OR: REVIEWABLE_SOURCES,
          },
          select: {
            id: true,
            tenantId: true,
            organizationId: true,
            requestedByAccountId: true,
            createdByAccountId: true,
            status: true,
            createdAt: true,
            joinedAt: true,
            person: {
              select: {
                id: true,
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });
        if (!record) {
          throw new NotFoundException('Membership request was not found.');
        }
        return toRequestResponse(record);
      },
    );
  }

  async getMyRequest(userAccountId: string, requestId: string) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => {
      const requestContext = await transaction.membership.findFirst({
        where: {
          id: requestId,
          requestedByAccountId: userAccountId,
        },
        select: {
          tenantId: true,
          organizationId: true,
        },
      });
      if (!requestContext) {
        throw new NotFoundException('Membership request was not found.');
      }

      await transaction.$queryRaw`
        SELECT set_config('app.tenant_id', ${requestContext.tenantId}, true)
      `;
      const record = await transaction.membership.findFirst({
        where: {
          id: requestId,
          requestedByAccountId: userAccountId,
        },
        select: {
          id: true,
          tenantId: true,
          organizationId: true,
          requestedByAccountId: true,
          createdByAccountId: true,
          status: true,
          createdAt: true,
          joinedAt: true,
          person: {
            select: {
              id: true,
              givenName: true,
              middleName: true,
              familyName: true,
            },
          },
        },
      });
      if (!record) {
        throw new NotFoundException('Membership request was not found.');
      }

      const organization = await transaction.organization.findFirst({
        where: {
          id: requestContext.organizationId,
          tenantId: requestContext.tenantId,
        },
        select: { name: true },
      });
      return {
        ...toRequestResponse(record),
        organizationName:
          organization?.name ?? 'Organization no longer available',
      };
    });
  }

  async verifyRequest(context: OrganizationContext, requestId: string) {
    return this.transitionRequest(
      context,
      requestId,
      MembershipStatus.PENDING_VERIFICATION,
      MembershipStatus.PENDING_APPROVAL,
      MEMBERSHIP_AUDIT_EVENT.REQUEST_VERIFIED,
      PERMISSION.MEMBERSHIP_REQUEST_VERIFY,
    );
  }

  async approveRequest(context: OrganizationContext, requestId: string) {
    const decided = await this.approveRequestDecision(context, requestId);
    await this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      { membershipId: decided.id },
      {
        category: 'MEMBERSHIP',
        title: 'Your membership request was approved',
        link: '/app/requests',
        dedupeKey: `membership-request:${decided.id}:approved`,
      },
    );
    return decided;
  }

  private async approveRequestDecision(context: OrganizationContext, requestId: string) {
    return this.transitionRequest(
      context,
      requestId,
      MembershipStatus.PENDING_APPROVAL,
      MembershipStatus.ACTIVE,
      MEMBERSHIP_AUDIT_EVENT.REQUEST_APPROVED,
      PERMISSION.MEMBERSHIP_REQUEST_APPROVE,
      true,
    );
  }

  async rejectRequest(context: OrganizationContext, requestId: string) {
    const decided = await this.rejectRequestDecision(context, requestId);
    await this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      { membershipId: decided.id },
      {
        category: 'MEMBERSHIP',
        title: 'Your membership request was not approved',
        link: '/app/requests',
        dedupeKey: `membership-request:${decided.id}:rejected`,
      },
    );
    return decided;
  }

  private async rejectRequestDecision(context: OrganizationContext, requestId: string) {
    return this.transitionRequest(
      context,
      requestId,
      MembershipStatus.PENDING_APPROVAL,
      MembershipStatus.REJECTED,
      MEMBERSHIP_AUDIT_EVENT.REQUEST_REJECTED,
      PERMISSION.MEMBERSHIP_REQUEST_REJECT,
    );
  }

  private async transitionRequest(
    context: OrganizationContext,
    requestId: string,
    expectedStatus: MembershipStatus,
    nextStatus: MembershipStatus,
    eventType: MembershipAuditEvent,
    permission: Permission,
    activate = false,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertReviewer(transaction, context, permission);
        let record = await transaction.membership.findFirst({
          where: {
            id: requestId,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            OR: REVIEWABLE_SOURCES,
          },
          select: {
            id: true,
            tenantId: true,
            organizationId: true,
            requestedByAccountId: true,
            createdByAccountId: true,
            personId: true,
            status: true,
            createdAt: true,
            joinedAt: true,
            person: {
              select: {
                id: true,
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });
        if (!record) {
          throw new NotFoundException('Membership request was not found.');
        }
        if (record.requestedByAccountId === context.userAccountId) {
          throw new ForbiddenException(
            'You cannot decide your own membership request.',
          );
        }
        // DEC-087: whoever added a member cannot also approve or reject it.
        if (record.createdByAccountId === context.userAccountId) {
          throw new ForbiddenException(
            'You cannot decide a membership you added. Another Membership Secretary must review it.',
          );
        }
        if (record.status !== expectedStatus) {
          throw new ConflictException(
            'The membership request is not in the required state.',
          );
        }

        if (activate) {
          await transaction.$queryRaw<Array<{ locked: boolean }>>`
            SELECT pg_advisory_xact_lock(hashtextextended(${record.personId}, 1))
              IS NULL AS locked
          `;
          const activeMembership = await transaction.membership.findFirst({
            where: {
              tenantId: context.tenantId,
              personId: record.personId,
              status: MembershipStatus.ACTIVE,
              id: { not: record.id },
            },
            select: { id: true },
          });
          if (activeMembership) {
            throw new ConflictException(
              'An active membership already exists for this person in the tenant.',
            );
          }
        }

        const update = await transaction.membership.updateMany({
          where: {
            id: record.id,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            status: expectedStatus,
          },
          data: {
            status: nextStatus,
            // Keep a join date entered by staff (DEC-088); otherwise the
            // membership starts on approval.
            ...(activate ? { joinedAt: record.joinedAt ?? new Date() } : {}),
          },
        });
        if (update.count !== 1) {
          throw new ConflictException(
            'The membership request changed before the decision was recorded.',
          );
        }

        // Workflow decisions appear in the member's history without a reason
        // (migration 20261130170000); they are also audited below.
        await transaction.membershipHistory.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            membershipId: record.id,
            event: MembershipHistoryEvent.STATUS_CHANGED,
            fromStatus: expectedStatus,
            toStatus: nextStatus,
            actorAccountId: context.userAccountId,
          },
          select: { id: true },
        });

        await this.audit.record(
          {
            eventType,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            actorAccountId: context.userAccountId,
            targetType: 'membership',
            targetId: record.id,
            metadata: {
              fromStatus: expectedStatus,
              toStatus: nextStatus,
            },
          },
          transaction,
        );

        const updatedRecord = await transaction.membership.findFirstOrThrow({
          where: {
            id: record.id,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
          },
          select: {
            id: true,
            tenantId: true,
            organizationId: true,
            requestedByAccountId: true,
            createdByAccountId: true,
            status: true,
            createdAt: true,
            joinedAt: true,
            person: {
              select: {
                id: true,
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });
        return toRequestResponse(updatedRecord);
      },
    );
  }

  private getPage(pageInput?: number, pageSizeInput?: number) {
    const page = pageInput ?? 1;
    const pageSize = pageSizeInput ?? DEFAULT_REQUEST_PAGE_SIZE;
    if (
      page < 1 ||
      pageSize < 1 ||
      pageSize > MAX_REQUEST_PAGE_SIZE ||
      !Number.isSafeInteger((page - 1) * pageSize)
    ) {
      throw new BadRequestException('Membership request pagination is invalid.');
    }
    return { page, pageSize };
  }

  private async assertReviewer(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    permission: Permission,
  ): Promise<void> {
    if (!hasPermission(context, permission)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const [organization, assignment] = await Promise.all([
      transaction.organization.findFirst({
        where: {
          id: context.organizationId,
          tenantId: context.tenantId,
          status: OrganizationStatus.ACTIVE,
          tenant: { status: TenantStatus.ACTIVE },
        },
        select: { id: true },
      }),
      transaction.organizationAssignment.findFirst({
        where: {
          userAccountId: context.userAccountId,
          tenantId: context.tenantId,
          organizationId: context.organizationId,
          role: context.role,
          revokedAt: null,
        },
        select: { id: true },
      }),
    ]);

    if (!organization || !assignment) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }
}
