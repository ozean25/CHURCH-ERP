import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { AnnouncementAudience, AnnouncementStatus, NotificationCategory, OrganizationStatus, Prisma, TenantStatus } from '@prisma/client';
import { ANNOUNCEMENT_AUDIT_EVENT, AnnouncementAuditEvent, AuditService } from '../auth/audit.service';
import { hasAnyPermission, hasPermission, OrganizationContext } from '../authorization/organization-context';
import { PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { CreateAnnouncementDto, UpdateAnnouncementDto, WithdrawAnnouncementDto } from './communications.dto';
import { NotificationService } from './notification.service';

export const ANNOUNCEMENT_NOT_FOUND_MESSAGE = 'Announcement was not found.';
export const ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE = 'This announcement action is not authorized for your role.';
export const ANNOUNCEMENT_LOCKED_MESSAGE =
  'This announcement has been published or withdrawn; withdraw it and publish a new one instead.';
export const ANNOUNCEMENT_MINISTRY_MESSAGE = 'Choose a current ministry that you may write to.';
const MAX_LISTED = 200;

const select = {
  id: true,
  title: true,
  body: true,
  audience: true,
  ministryId: true,
  status: true,
  emailRequested: true,
  publishedAt: true,
  withdrawnAt: true,
  withdrawReason: true,
  createdAt: true,
  ministry: { select: { name: true } },
} satisfies Prisma.AnnouncementSelect;
type Row = Prisma.AnnouncementGetPayload<{ select: typeof select }>;

function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('withdrawn announcement cannot be changed') || text.includes('cannot be edited') || text.includes('cannot return to draft')) {
    return new ConflictException(ANNOUNCEMENT_LOCKED_MESSAGE);
  }
  if (text.includes('archived ministry') || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003')) {
    return new UnprocessableEntityException(ANNOUNCEMENT_MINISTRY_MESSAGE);
  }
  if (text.includes('row-level security')) return new ForbiddenException(ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE);
  return null;
}

/**
 * Announcements (DEC-116, DEC-117). Writes run with the
 * app.announcement_action purpose flag; the database independently enforces
 * who writes to which audience, who reads what, and the lifecycle. A
 * ministry's own leaders write to that ministry whatever their role.
 * Publishing notifies the audience and, when requested, queues one email per
 * recipient, after the publication has committed.
 */
@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  async list(context: OrganizationContext) {
    this.requireRead(context);
    return this.inContext(context, false, async (transaction) => {
      const rows = await transaction.announcement.findMany({
        where: { tenantId: context.tenantId, organizationId: context.organizationId },
        orderBy: [{ publishedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
        take: MAX_LISTED,
        select,
      });
      const led = await this.ledMinistries(transaction, context);
      return {
        creatable: await this.creatable(transaction, context, led),
        items: rows.map((row) => this.toResponse(context, row, led, false)),
      };
    });
  }

  async get(context: OrganizationContext, id: string) {
    this.requireRead(context);
    return this.inContext(context, false, async (transaction) => {
      const row = await this.find(transaction, context, id);
      return this.toResponse(context, row, await this.ledMinistries(transaction, context), true);
    });
  }

  async create(context: OrganizationContext, input: CreateAnnouncementDto) {
    this.requireRead(context);
    const ministryId = input.audience === AnnouncementAudience.MINISTRY ? input.ministryId ?? null : null;
    const id = await this.inContext(context, true, async (transaction) => {
      await this.requireCanWrite(transaction, context, input.audience, ministryId);
      let created: { id: string };
      try {
        created = await transaction.announcement.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            title: input.title,
            body: input.body,
            audience: input.audience,
            ministryId,
            emailRequested: input.emailRequested ?? false,
            createdByAccountId: context.userAccountId,
          },
          select: { id: true },
        });
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, ANNOUNCEMENT_AUDIT_EVENT.CREATED, created.id, { audience: input.audience });
      return created.id;
    });
    return this.get(context, id);
  }

  async update(context: OrganizationContext, id: string, input: UpdateAnnouncementDto) {
    this.requireRead(context);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.find(transaction, context, id);
      await this.requireCanWrite(transaction, context, current.audience, current.ministryId);
      if (current.status !== AnnouncementStatus.DRAFT) throw new ConflictException(ANNOUNCEMENT_LOCKED_MESSAGE);
      const data: Prisma.AnnouncementUpdateManyMutationInput = {};
      if (input.title !== undefined && input.title !== current.title) data.title = input.title;
      if (input.body !== undefined && input.body !== current.body) data.body = input.body;
      if (input.emailRequested !== undefined && input.emailRequested !== current.emailRequested) {
        data.emailRequested = input.emailRequested;
      }
      const fields = Object.keys(data);
      if (fields.length === 0) throw new BadRequestException('The change does not alter anything.');
      await this.write(transaction, context, current.id, data);
      await this.record(transaction, context, ANNOUNCEMENT_AUDIT_EVENT.UPDATED, current.id, { fields });
    });
    return this.get(context, id);
  }

  async publish(context: OrganizationContext, id: string) {
    this.requireRead(context);
    const published = await this.inContext(context, true, async (transaction) => {
      const current = await this.find(transaction, context, id);
      await this.requireCanWrite(transaction, context, current.audience, current.ministryId);
      if (current.status !== AnnouncementStatus.DRAFT) throw new ConflictException(ANNOUNCEMENT_LOCKED_MESSAGE);
      await this.write(transaction, context, current.id, { status: AnnouncementStatus.PUBLISHED });
      await this.record(transaction, context, ANNOUNCEMENT_AUDIT_EVENT.PUBLISHED, current.id, {
        audience: current.audience,
        email: current.emailRequested,
      });
      return current;
    });

    // DEC-117/118: after the publication has committed.
    await this.notifications.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      published.audience === AnnouncementAudience.MINISTRY
        ? { kind: 'MINISTRY', ministryId: published.ministryId! }
        : { kind: published.audience === AnnouncementAudience.STAFF ? 'STAFF' : 'CHURCH' },
      {
        category: NotificationCategory.ANNOUNCEMENT,
        title: published.title,
        body: published.body,
        link: `/app/announcements/${published.id}`,
        dedupeKey: `announcement:${published.id}`,
        ...(published.emailRequested ? { email: { category: 'ANNOUNCEMENT' as const, subject: published.title } } : {}),
      },
    );
    return this.get(context, id);
  }

  async withdraw(context: OrganizationContext, id: string, input: WithdrawAnnouncementDto) {
    this.requireRead(context);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.find(transaction, context, id);
      await this.requireCanWrite(transaction, context, current.audience, current.ministryId);
      if (current.status === AnnouncementStatus.WITHDRAWN) throw new ConflictException(ANNOUNCEMENT_LOCKED_MESSAGE);
      await this.write(transaction, context, current.id, { status: AnnouncementStatus.WITHDRAWN, withdrawReason: input.reason });
      await this.record(transaction, context, ANNOUNCEMENT_AUDIT_EVENT.WITHDRAWN, current.id, {
        wasPublished: current.status === AnnouncementStatus.PUBLISHED,
      });
    });
    return this.get(context, id);
  }

  private toResponse(context: OrganizationContext, row: Row, led: Set<string>, detail: boolean) {
    const canManage =
      row.status !== AnnouncementStatus.WITHDRAWN &&
      (hasPermission(context, PERMISSION.ANNOUNCEMENT_MANAGE) ||
        (row.audience === AnnouncementAudience.MINISTRY && row.ministryId !== null && led.has(row.ministryId)));
    return {
      id: row.id,
      title: row.title,
      audience: row.audience,
      ministry: row.ministryId ? { id: row.ministryId, name: row.ministry?.name ?? '' } : null,
      status: row.status,
      emailRequested: row.emailRequested,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      canManage,
      // Lists carry a short excerpt; the page carries the full text.
      ...(detail
        ? { body: row.body, withdrawnAt: row.withdrawnAt, withdrawReason: row.withdrawReason }
        : { excerpt: row.body.length > 240 ? `${row.body.slice(0, 239)}…` : row.body }),
    };
  }

  private async creatable(transaction: Prisma.TransactionClient, context: OrganizationContext, led: Set<string>) {
    const manageAll = hasPermission(context, PERMISSION.ANNOUNCEMENT_MANAGE);
    const ministries = await transaction.ministry.findMany({
      where: {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        archivedAt: null,
        ...(manageAll ? {} : { id: { in: [...led] } }),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
    return { churchWide: manageAll, staff: manageAll, ministries };
  }

  private async ledMinistries(transaction: Prisma.TransactionClient, context: OrganizationContext) {
    const rows = await transaction.$queryRaw<Array<{ ministry_id: string }>>`
      SELECT l.ministry_id FROM "ministry_leaders" AS l
       WHERE l.user_account_id = ${context.userAccountId}::uuid
         AND l.tenant_id = ${context.tenantId}::uuid
         AND l.organization_id = ${context.organizationId}::uuid
         AND l.removed_at IS NULL
         AND "app_current_account_leads_ministry"(l.ministry_id)
    `;
    return new Set(rows.map(({ ministry_id }) => ministry_id));
  }

  private async requireCanWrite(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    audience: AnnouncementAudience,
    ministryId: string | null,
  ) {
    if (hasPermission(context, PERMISSION.ANNOUNCEMENT_MANAGE)) return;
    if (audience === AnnouncementAudience.MINISTRY && ministryId) {
      const [row] = await transaction.$queryRaw<Array<{ leads: boolean }>>`
        SELECT "app_current_account_leads_ministry"(${ministryId}::uuid) AS leads
      `;
      if (row?.leads) return;
    }
    throw new ForbiddenException(ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE);
  }

  private async write(transaction: Prisma.TransactionClient, context: OrganizationContext, id: string, data: Prisma.AnnouncementUpdateManyMutationInput) {
    try {
      const updated = await transaction.announcement.updateMany({
        where: { id, tenantId: context.tenantId, organizationId: context.organizationId },
        data,
      });
      if (updated.count !== 1) throw new ForbiddenException(ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE);
    } catch (error) {
      throw databaseRuleError(error) ?? error;
    }
  }

  private async find(transaction: Prisma.TransactionClient, context: OrganizationContext, id: string) {
    const row = await transaction.announcement.findFirst({
      where: { id, tenantId: context.tenantId, organizationId: context.organizationId },
      select,
    });
    if (!row) throw new NotFoundException(ANNOUNCEMENT_NOT_FOUND_MESSAGE);
    return row;
  }

  private record(transaction: Prisma.TransactionClient, context: OrganizationContext, eventType: AnnouncementAuditEvent, id: string, metadata: Prisma.InputJsonObject) {
    return this.audit.record(
      {
        eventType,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        actorAccountId: context.userAccountId,
        targetType: 'announcement',
        targetId: id,
        metadata,
      },
      transaction,
    );
  }

  private requireRead(context: OrganizationContext) {
    if (!hasAnyPermission(context, [PERMISSION.ANNOUNCEMENT_READ, PERMISSION.ANNOUNCEMENT_READ_OWN])) {
      throw new ForbiddenException(ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE);
    }
  }

  private inContext<T>(context: OrganizationContext, write: boolean, operation: (transaction: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.withTenantOrganizationAndUserAccount(context.tenantId, context.organizationId, context.userAccountId, async (transaction) => {
      const active = await transaction.organization.findFirst({
        where: { id: context.organizationId, tenantId: context.tenantId, status: OrganizationStatus.ACTIVE, tenant: { status: TenantStatus.ACTIVE } },
        select: { id: true },
      });
      if (!active) throw new ForbiddenException(ANNOUNCEMENT_NOT_AUTHORIZED_MESSAGE);
      if (write) await transaction.$queryRaw`SELECT set_config('app.announcement_action', 'true', true)`;
      return operation(transaction);
    });
  }
}
