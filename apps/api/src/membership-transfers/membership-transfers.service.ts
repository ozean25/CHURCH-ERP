import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../communications/notification.service';
import {
  MembershipStatus,
  MembershipTransferStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TenantStatus,
  TransferApprovalDecision,
  TransferApprovalStage,
} from '@prisma/client';
import {
  AuditService,
  MEMBERSHIP_TRANSFER_AUDIT_EVENT,
} from '../auth/audit.service';
import { PrismaService } from '../database/prisma.service';
import {
  hasAnyPermission,
  hasPermission,
  OrganizationContext,
} from '../authorization/organization-context';
import { Permission, PERMISSION } from '../authorization/permissions';
import {
  CreateMembershipTransferDto,
  DEFAULT_TRANSFER_PAGE_SIZE,
  ListMembershipTransfersQueryDto,
  MAX_TRANSFER_PAGE_SIZE,
} from './membership-transfers.dto';

const TRANSFER_STAFF_PERMISSIONS: readonly Permission[] = [
  PERMISSION.TRANSFER_READ,
  PERMISSION.TRANSFER_INITIATE_ON_BEHALF,
  PERMISSION.TRANSFER_SOURCE_RELEASE,
  PERMISSION.TRANSFER_ACCEPT,
  PERMISSION.TRANSFER_REJECT,
];

const ACCESS_DENIED_MESSAGE = 'Membership transfer access is not authorized.';
const TRANSFER_UNAVAILABLE_MESSAGE = 'The membership transfer was not found.';

const transferSelect = {
  id: true,
  tenantId: true,
  membershipId: true,
  sourceOrganizationId: true,
  targetOrganizationId: true,
  initiatedByAccountId: true,
  memberAccountId: true,
  status: true,
  initiatedAt: true,
  resolvedAt: true,
} satisfies Prisma.MembershipTransferSelect;

type TransferRecord = Prisma.MembershipTransferGetPayload<{
  select: typeof transferSelect;
}>;

@Injectable()
export class MembershipTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async listOrganizations(context: OrganizationContext) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);
        const organizations = await transaction.organization.findMany({
          where: {
            tenantId: context.tenantId,
            status: OrganizationStatus.ACTIVE,
            id: { not: context.organizationId },
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { id: true, name: true, type: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        });
        return { items: organizations };
      },
    );
  }

  async listTransfers(
    context: OrganizationContext,
    query: ListMembershipTransfersQueryDto,
  ) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_TRANSFER_PAGE_SIZE;
    if (
      page < 1 ||
      pageSize < 1 ||
      pageSize > MAX_TRANSFER_PAGE_SIZE ||
      !Number.isSafeInteger((page - 1) * pageSize)
    ) {
      throw new BadRequestException('Transfer pagination is invalid.');
    }

    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);
        const where = this.buildVisibleWhere(context, query.status);
        const [records, total] = await Promise.all([
          transaction.membershipTransfer.findMany({
            where,
            select: transferSelect,
            orderBy: [{ initiatedAt: 'desc' }, { id: 'asc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
          transaction.membershipTransfer.count({ where }),
        ]);
        const items = [];
        for (const record of records) {
          items.push(await this.toResponse(transaction, record, context));
        }
        return { items, page, pageSize, total };
      },
    );
  }

  async getTransfer(context: OrganizationContext, transferId: string) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);
        const record = await transaction.membershipTransfer.findFirst({
          where: {
            id: transferId,
            tenantId: context.tenantId,
            ...this.buildVisibleWhere(context),
          },
          select: transferSelect,
        });
        if (!record) {
          throw new NotFoundException(TRANSFER_UNAVAILABLE_MESSAGE);
        }
        return this.toResponse(transaction, record, context, true);
      },
    );
  }

  async createTransfer(
    context: OrganizationContext,
    input: CreateMembershipTransferDto,
  ) {
    const created = await this.initiateTransfer(context, input);
    await this.notifyTransfer(context, created.id);
    return created;
  }

  private async initiateTransfer(
    context: OrganizationContext,
    input: CreateMembershipTransferDto,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);
        const initiatePermission =
          context.role === OrganizationRole.MEMBER
            ? PERMISSION.TRANSFER_INITIATE_OWN
            : PERMISSION.TRANSFER_INITIATE_ON_BEHALF;
        if (!hasPermission(context, initiatePermission)) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }

        const target = await transaction.organization.findFirst({
          where: {
            id: input.targetOrganizationId,
            tenantId: context.tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { id: true },
        });
        if (!target || target.id === context.organizationId) {
          throw new NotFoundException(
            'The receiving organization is not available for this transfer.',
          );
        }

        const membership = await transaction.membership.findFirst({
          where: {
            id: input.membershipId,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            status: MembershipStatus.ACTIVE,
            ...(context.role === OrganizationRole.MEMBER
              ? { personId: context.personId ?? undefined }
              : {}),
          },
          select: {
            id: true,
            personId: true,
            status: true,
            person: {
              select: {
                givenName: true,
                middleName: true,
                familyName: true,
              },
            },
          },
        });
        if (!membership) {
          throw new NotFoundException(
            'The active source membership was not found.',
          );
        }

        let memberAccountId: string | null = null;
        if (context.role === OrganizationRole.MEMBER) {
          const link = await transaction.accountPersonLink.findFirst({
            where: {
              userAccountId: context.userAccountId,
              tenantId: context.tenantId,
              personId: membership.personId,
            },
            select: { id: true },
          });
          if (!link || membership.personId !== context.personId) {
            throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
          }
          memberAccountId = context.userAccountId;
        } else {
          if (input.memberAuthorized !== true) {
            throw new BadRequestException(
              'Record the member authorization before initiating this transfer.',
            );
          }
          const link = await transaction.accountPersonLink.findFirst({
            where: {
              tenantId: context.tenantId,
              personId: membership.personId,
            },
            select: { userAccountId: true },
          });
          memberAccountId = link?.userAccountId ?? null;
        }

        await transaction.$queryRaw`
          SELECT set_config('app.organization_id', ${target.id}, true)
        `;
        const targetMembership = await transaction.membership.findFirst({
            where: {
              tenantId: context.tenantId,
              organizationId: target.id,
              personId: membership.personId,
              status: { not: MembershipStatus.REJECTED },
            },
            select: { id: true },
          });
        await transaction.$queryRaw`
          SELECT set_config('app.organization_id', ${context.organizationId}, true)
        `;
        if (targetMembership) {
          throw new ConflictException(
            'A membership record already exists at the receiving organization.',
          );
        }

        const now = new Date();
        try {
          const record = await transaction.membershipTransfer.create({
            data: {
              tenantId: context.tenantId,
              membershipId: membership.id,
              sourceOrganizationId: context.organizationId,
              targetOrganizationId: target.id,
              initiatedByAccountId: context.userAccountId,
              memberAccountId,
              memberAuthorizationConfirmedAt: now,
            },
            select: transferSelect,
          });
          await this.audit.record(
            {
              eventType: MEMBERSHIP_TRANSFER_AUDIT_EVENT.INITIATED,
              tenantId: context.tenantId,
              organizationId: context.organizationId,
              actorAccountId: context.userAccountId,
              targetType: 'membership_transfer',
              targetId: record.id,
              metadata: {
                sourceOrganizationId: context.organizationId,
                targetOrganizationId: target.id,
              },
            },
            transaction,
          );
          return this.toResponse(transaction, record, context);
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            throw new ConflictException(
              'An open transfer already exists for this membership.',
            );
          }
          throw error;
        }
      },
    );
  }

  async reviewTransfer(
    context: OrganizationContext,
    transferId: string,
    decision: TransferApprovalDecision,
  ) {
    const reviewed = await this.decideTransfer(context, transferId, decision);
    await this.notifyTransfer(context, transferId);
    return reviewed;
  }

  /**
   * DEC-118, after the change has committed: the member (in the source
   * organization, where they are always connected) hears of each status, and
   * the Secretaries who must act next hear that work is waiting.
   */
  private async notifyTransfer(context: OrganizationContext, transferId: string) {
    if (!this.notifications) return;
    const transfer = await this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      (transaction) =>
        transaction.membershipTransfer.findFirst({
          where: { id: transferId, tenantId: context.tenantId },
          select: { status: true, memberAccountId: true, sourceOrganizationId: true, targetOrganizationId: true },
        }),
    );
    if (!transfer) return;
    const titles: Partial<Record<MembershipTransferStatus, string>> = {
      [MembershipTransferStatus.PENDING_SOURCE_APPROVAL]: 'A transfer of your membership was started',
      [MembershipTransferStatus.PENDING_RECEIVING_APPROVAL]: 'Your transfer was released and awaits the receiving church',
      [MembershipTransferStatus.COMPLETED]: 'Your membership transfer is complete',
      [MembershipTransferStatus.REJECTED]: 'Your membership transfer was not approved',
    };
    const title = titles[transfer.status];
    const actor = context.userAccountId;
    if (title) {
      await this.notifications.notify(
        { tenantId: context.tenantId, organizationId: transfer.sourceOrganizationId, actorAccountId: actor },
        { accounts: [transfer.memberAccountId] },
        { category: 'TRANSFER', title, link: `/app/transfers/${transferId}`, dedupeKey: `transfer:${transferId}:${transfer.status}` },
      );
    }
    const waitingAt =
      transfer.status === MembershipTransferStatus.PENDING_SOURCE_APPROVAL
        ? transfer.sourceOrganizationId
        : transfer.status === MembershipTransferStatus.PENDING_RECEIVING_APPROVAL
          ? transfer.targetOrganizationId
          : null;
    if (waitingAt) {
      await this.notifications.notify(
        { tenantId: context.tenantId, organizationId: waitingAt, actorAccountId: actor },
        { kind: 'SECRETARIES' },
        {
          category: 'WORK_QUEUE',
          title: 'A membership transfer is waiting for review',
          link: `/app/transfers/${transferId}`,
          dedupeKey: `transfer:${transferId}:${transfer.status}:queue`,
        },
      );
    }
  }

  private async decideTransfer(
    context: OrganizationContext,
    transferId: string,
    decision: TransferApprovalDecision,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        await this.assertCurrentAccess(transaction, context);
        if (
          !hasAnyPermission(context, [
            PERMISSION.TRANSFER_SOURCE_RELEASE,
            PERMISSION.TRANSFER_ACCEPT,
            PERMISSION.TRANSFER_REJECT,
          ])
        ) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }

        await transaction.$queryRaw`
          SELECT set_config('app.membership_transfer_action', 'true', true)
        `;

        const record = await transaction.membershipTransfer.findFirst({
          where: {
            id: transferId,
            tenantId: context.tenantId,
            OR: [
              { sourceOrganizationId: context.organizationId },
              { targetOrganizationId: context.organizationId },
            ],
          },
          select: transferSelect,
        });
        if (!record) {
          throw new NotFoundException(TRANSFER_UNAVAILABLE_MESSAGE);
        }
        if (record.initiatedByAccountId === context.userAccountId) {
          throw new ForbiddenException(
            'The transfer initiator cannot review this transfer.',
          );
        }

        const isSourceStage =
          record.sourceOrganizationId === context.organizationId &&
          record.status === MembershipTransferStatus.PENDING_SOURCE_APPROVAL;
        const isReceivingStage =
          record.targetOrganizationId === context.organizationId &&
          record.status === MembershipTransferStatus.PENDING_RECEIVING_APPROVAL;
        if (!isSourceStage && !isReceivingStage) {
          throw new ConflictException(
            'The transfer is not awaiting a decision from this organization.',
          );
        }

        const stage = isSourceStage
          ? TransferApprovalStage.SOURCE_RELEASE
          : TransferApprovalStage.RECEIVING_ACCEPTANCE;
        const decisionPermission =
          decision === TransferApprovalDecision.REJECTED
            ? PERMISSION.TRANSFER_REJECT
            : isSourceStage
              ? PERMISSION.TRANSFER_SOURCE_RELEASE
              : PERMISSION.TRANSFER_ACCEPT;
        if (!hasPermission(context, decisionPermission)) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }
        const now = new Date();
        try {
          await transaction.transferApproval.create({
            data: {
              tenantId: context.tenantId,
              transferId: record.id,
              organizationId: context.organizationId,
              approverAccountId: context.userAccountId,
              stage,
              decision,
              decidedAt: now,
            },
            select: { id: true },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            throw new ConflictException(
              'A decision has already been recorded for this transfer stage.',
            );
          }
          throw error;
        }

        if (decision === TransferApprovalDecision.REJECTED) {
          await this.updateTransferStatus(
            transaction,
            record,
            MembershipTransferStatus.REJECTED,
            now,
          );
          await this.audit.record(
            {
              eventType: isSourceStage
                ? MEMBERSHIP_TRANSFER_AUDIT_EVENT.SOURCE_REJECTED
                : MEMBERSHIP_TRANSFER_AUDIT_EVENT.RECEIVING_REJECTED,
              tenantId: context.tenantId,
              organizationId: context.organizationId,
              actorAccountId: context.userAccountId,
              targetType: 'membership_transfer',
              targetId: record.id,
              metadata: { stage, decision },
            },
            transaction,
          );
          return this.toResponse(
            transaction,
            { ...record, status: MembershipTransferStatus.REJECTED, resolvedAt: now },
            context,
            true,
          );
        }

        if (isSourceStage) {
          await this.updateTransferStatus(
            transaction,
            record,
            MembershipTransferStatus.PENDING_RECEIVING_APPROVAL,
            null,
          );
          await this.audit.record(
            {
              eventType: MEMBERSHIP_TRANSFER_AUDIT_EVENT.SOURCE_APPROVED,
              tenantId: context.tenantId,
              organizationId: context.organizationId,
              actorAccountId: context.userAccountId,
              targetType: 'membership_transfer',
              targetId: record.id,
              metadata: { stage, decision },
            },
            transaction,
          );
          return this.toResponse(
            transaction,
            {
              ...record,
              status: MembershipTransferStatus.PENDING_RECEIVING_APPROVAL,
            },
            context,
            true,
          );
        }

        await transaction.$queryRaw`
          SELECT set_config(
            'app.transfer_target_organization_id',
            ${record.targetOrganizationId},
            true
          )
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.organization_id', ${record.sourceOrganizationId}, true)
        `;
        const source = await transaction.membership.findFirst({
          where: {
            id: record.membershipId,
            tenantId: context.tenantId,
            organizationId: record.sourceOrganizationId,
            status: MembershipStatus.ACTIVE,
          },
          select: { id: true, personId: true },
        });
        if (!source) {
          throw new ConflictException(
            'The source membership is no longer active.',
          );
        }
        await transaction.$queryRaw<Array<{ locked: boolean }>>`
          WITH lock_result AS (
            SELECT pg_advisory_xact_lock(
              hashtextextended(${source.personId}, 1)
            )
          )
          SELECT TRUE AS locked FROM lock_result
        `;
        const lockedSource = await transaction.membership.findFirst({
          where: {
            id: record.membershipId,
            tenantId: context.tenantId,
            organizationId: record.sourceOrganizationId,
            status: MembershipStatus.ACTIVE,
          },
          select: { id: true, personId: true },
        });
        if (!lockedSource) {
          throw new ConflictException(
            'The source membership is no longer active.',
          );
        }
        await transaction.$queryRaw`
          SELECT set_config(
            'app.transfer_source_membership_id',
            ${lockedSource.id},
            true
          )
        `;

        const endedAt = now;
        const sourceUpdate = await transaction.membership.updateMany({
          where: {
            id: lockedSource.id,
            tenantId: context.tenantId,
            organizationId: record.sourceOrganizationId,
            status: MembershipStatus.ACTIVE,
          },
          data: {
            status: MembershipStatus.TRANSFERRED,
            endedAt,
          },
        });
        if (sourceUpdate.count !== 1) {
          throw new ConflictException(
            'The source membership changed before transfer completion.',
          );
        }

        await transaction.$queryRaw`
          SELECT set_config('app.organization_id', ${record.targetOrganizationId}, true)
        `;
        try {
          await transaction.membership.create({
            data: {
              tenantId: context.tenantId,
              organizationId: record.targetOrganizationId,
              personId: lockedSource.personId,
              status: MembershipStatus.ACTIVE,
              joinedAt: now,
            },
            select: { id: true },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            throw new ConflictException(
              'The person already has an active membership in this tenant.',
            );
          }
          throw error;
        }
        await this.updateTransferStatus(
          transaction,
          record,
          MembershipTransferStatus.COMPLETED,
          now,
        );
        await this.audit.record(
          {
            eventType: MEMBERSHIP_TRANSFER_AUDIT_EVENT.RECEIVING_ACCEPTED,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            actorAccountId: context.userAccountId,
            targetType: 'membership_transfer',
            targetId: record.id,
            metadata: { stage, decision },
          },
          transaction,
        );
        await this.audit.record(
          {
            eventType: MEMBERSHIP_TRANSFER_AUDIT_EVENT.COMPLETED,
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            actorAccountId: context.userAccountId,
            targetType: 'membership_transfer',
            targetId: record.id,
            metadata: {
              sourceOrganizationId: record.sourceOrganizationId,
              targetOrganizationId: record.targetOrganizationId,
            },
          },
          transaction,
        );
        return this.toResponse(
          transaction,
          {
            ...record,
            status: MembershipTransferStatus.COMPLETED,
            resolvedAt: now,
          },
          context,
          true,
        );
      },
    );
  }

  private async updateTransferStatus(
    transaction: Prisma.TransactionClient,
    record: TransferRecord,
    status: MembershipTransferStatus,
    resolvedAt: Date | null,
  ) {
    const update = await transaction.membershipTransfer.updateMany({
      where: {
        id: record.id,
        tenantId: record.tenantId,
        status: record.status,
      },
      data: { status, resolvedAt },
    });
    if (update.count !== 1) {
      throw new ConflictException(
        'The transfer changed before the decision was recorded.',
      );
    }
  }

  private async toResponse(
    transaction: Prisma.TransactionClient,
    record: TransferRecord,
    context: OrganizationContext,
    includeApprovals = false,
  ) {
    const originalOrganizationId = context.organizationId;
    await transaction.$queryRaw`
      SELECT set_config('app.membership_transfer_read', 'true', true)
    `;
    await transaction.$queryRaw`
      SELECT set_config(
        'app.transfer_source_membership_id',
        ${record.membershipId},
        true
      )
    `;
    await transaction.$queryRaw`
      SELECT set_config(
        'app.transfer_target_organization_id',
        ${record.targetOrganizationId},
        true
      )
    `;
    await transaction.$queryRaw`
      SELECT set_config('app.organization_id', ${record.sourceOrganizationId}, true)
    `;
    const membership = await transaction.membership.findFirst({
      where: {
        id: record.membershipId,
        tenantId: record.tenantId,
        organizationId: record.sourceOrganizationId,
      },
      select: {
        status: true,
        person: {
          select: {
            givenName: true,
            middleName: true,
            familyName: true,
          },
        },
      },
    });
    await transaction.$queryRaw`
      SELECT set_config('app.organization_id', ${originalOrganizationId}, true)
    `;
    await transaction.$queryRaw`
      SELECT set_config('app.membership_transfer_read', 'false', true)
    `;
    if (!membership) {
      throw new NotFoundException(TRANSFER_UNAVAILABLE_MESSAGE);
    }

    const organizations = await transaction.organization.findMany({
      where: {
        tenantId: record.tenantId,
        id: { in: [record.sourceOrganizationId, record.targetOrganizationId] },
      },
      select: { id: true, name: true, type: true },
    });
    const organizationById = new Map(
      organizations.map((organization) => [organization.id, organization]),
    );
    const memberName = [
      membership.person.givenName,
      membership.person.middleName,
      membership.person.familyName,
    ]
      .filter((name): name is string => Boolean(name?.trim()))
      .join(' ');
    const approvals = includeApprovals
      ? await transaction.transferApproval.findMany({
          where: { tenantId: record.tenantId, transferId: record.id },
          select: { stage: true, decision: true, decidedAt: true },
          orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }],
        })
      : [];

    const availableAction =
      context.role === OrganizationRole.MEMBERSHIP_SECRETARY &&
      record.initiatedByAccountId !== context.userAccountId
        ? record.status === MembershipTransferStatus.PENDING_SOURCE_APPROVAL &&
          context.organizationId === record.sourceOrganizationId
          ? 'SOURCE_RELEASE'
          : record.status ===
                MembershipTransferStatus.PENDING_RECEIVING_APPROVAL &&
              context.organizationId === record.targetOrganizationId
            ? 'RECEIVING_ACCEPTANCE'
            : null
        : null;

    return {
      id: record.id,
      status: record.status,
      initiatedAt: record.initiatedAt,
      resolvedAt: record.resolvedAt,
      sourceOrganization: {
        id: record.sourceOrganizationId,
        name: organizationById.get(record.sourceOrganizationId)?.name ?? '',
        type: organizationById.get(record.sourceOrganizationId)?.type ?? '',
      },
      targetOrganization: {
        id: record.targetOrganizationId,
        name: organizationById.get(record.targetOrganizationId)?.name ?? '',
        type: organizationById.get(record.targetOrganizationId)?.type ?? '',
      },
      member: {
        name: memberName,
        sourceMembershipStatus: membership.status,
      },
      approvals,
      availableAction,
    };
  }

  private buildVisibleWhere(
    context: OrganizationContext,
    status?: MembershipTransferStatus,
  ): Prisma.MembershipTransferWhereInput {
    const scope = hasPermission(context, PERMISSION.TRANSFER_READ)
      ? [
          { sourceOrganizationId: context.organizationId },
          { targetOrganizationId: context.organizationId },
          { initiatedByAccountId: context.userAccountId },
        ]
      : [
          { memberAccountId: context.userAccountId },
          { initiatedByAccountId: context.userAccountId },
        ];
    return {
      tenantId: context.tenantId,
      ...(status ? { status } : {}),
      OR: scope,
    };
  }

  private async assertCurrentAccess(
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
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (context.role === OrganizationRole.MEMBER) {
      if (!context.personId) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      const [personLink, membership] = await Promise.all([
        transaction.accountPersonLink.findFirst({
          where: {
            userAccountId: context.userAccountId,
            tenantId: context.tenantId,
            personId: context.personId,
          },
          select: { id: true },
        }),
        transaction.membership.findFirst({
          where: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            personId: context.personId,
            status: MembershipStatus.ACTIVE,
          },
          select: { id: true },
        }),
      ]);
      if (!personLink || !membership) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      return;
    }

    if (!hasAnyPermission(context, TRANSFER_STAFF_PERMISSIONS)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
    const assignment = await transaction.organizationAssignment.findFirst({
      where: {
        userAccountId: context.userAccountId,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        role: context.role,
        revokedAt: null,
      },
      select: { id: true },
    });
    if (!assignment) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }
}
