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
import { EventAudience, EventStatus, OrganizationStatus, Prisma, TenantStatus } from '@prisma/client';
import { AuditService, EVENT_AUDIT_EVENT, EventAuditEvent } from '../auth/audit.service';
import { localDayRange, instantToLocal, localToInstant } from '../attendance/organization-time';
import { hasAnyPermission, hasPermission, OrganizationContext } from '../authorization/organization-context';
import { PERMISSION } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { CancelEventDto, CreateEventDto, EventRangeQueryDto, UpdateEventDto } from './events.dto';

export const EVENT_NOT_FOUND_MESSAGE = 'Event was not found.';
export const EVENT_NOT_AUTHORIZED_MESSAGE = 'This event action is not authorized for your role.';
export const EVENT_CANCELLED_MESSAGE = 'This event has been cancelled and can no longer be changed.';
export const EVENT_ALREADY_PUBLISHED_MESSAGE = 'This event is already published.';
export const EVENT_TIMING_MESSAGE = 'The event must end after it starts, and last at most 31 days.';
export const EVENT_MINISTRY_UNAVAILABLE_MESSAGE =
  'Choose a current ministry of this organization that you may plan events for.';
const MAX_RANGE_DAYS = 366;
const MAX_EVENT_MS = 31 * 24 * 60 * 60 * 1000;
const MAX_LISTED = 500;

const eventSelect = {
  id: true,
  title: true,
  description: true,
  venue: true,
  startsAt: true,
  endsAt: true,
  audience: true,
  ministryId: true,
  status: true,
  publishedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  ministry: { select: { name: true } },
} satisfies Prisma.EventSelect;

type EventRow = Prisma.EventGetPayload<{ select: typeof eventSelect }>;

function databaseRuleError(error: unknown): Error | null {
  const text = error instanceof Error ? error.message : '';
  if (text.includes('cancelled event cannot be changed')) return new ConflictException(EVENT_CANCELLED_MESSAGE);
  if (text.includes('cannot return to draft')) return new ConflictException(EVENT_ALREADY_PUBLISHED_MESSAGE);
  if (text.includes('archived ministry') || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003')) {
    return new UnprocessableEntityException(EVENT_MINISTRY_UNAVAILABLE_MESSAGE);
  }
  if (text.includes('events_timing_check')) return new BadRequestException(EVENT_TIMING_MESSAGE);
  if (text.includes('row-level security')) return new ForbiddenException(EVENT_NOT_AUTHORIZED_MESSAGE);
  return null;
}

/**
 * Events (DEC-108 to DEC-111). Writes run with the app.event_action purpose
 * flag; the database independently enforces who sees and changes what, the
 * lifecycle and timing. A ministry's own leaders manage that ministry's
 * events whatever their role: decided here per event and checked again by
 * the database on the old and the new row.
 */
@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Absent only in unit tests that construct the service directly. */
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /** Events overlapping an inclusive local date range (the database decides which). */
  async list(context: OrganizationContext, query: EventRangeQueryDto) {
    this.requireRead(context);
    return this.inContext(context, false, async (transaction, timeZone) => {
      const { start, end } = localDayRange(query.from, query.to, timeZone);
      if (end.getTime() - start.getTime() > (MAX_RANGE_DAYS + 1) * 24 * 60 * 60 * 1000) {
        throw new BadRequestException(`Choose a range of at most ${MAX_RANGE_DAYS} days.`);
      }
      const events = await transaction.event.findMany({
        where: this.scope(context, { startsAt: { lt: end }, endsAt: { gt: start } }),
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: MAX_LISTED,
        select: eventSelect,
      });
      const led = await this.ledMinistries(transaction, context);
      return {
        timeZone,
        creatable: await this.creatable(transaction, context, led),
        items: events.map((event) => this.toResponse(context, event, timeZone, led)),
      };
    });
  }

  async get(context: OrganizationContext, eventId: string) {
    this.requireRead(context);
    return this.inContext(context, false, async (transaction, timeZone) => {
      const event = await this.find(transaction, context, eventId);
      const led = await this.ledMinistries(transaction, context);
      return this.toResponse(context, event, timeZone, led, true);
    });
  }

  /** Always a draft (DEC-109). */
  async create(context: OrganizationContext, input: CreateEventDto) {
    this.requireRead(context);
    const ministryId = input.audience === EventAudience.MINISTRY ? input.ministryId ?? null : null;
    const id = await this.inContext(context, true, async (transaction, timeZone) => {
      await this.requireCanManage(transaction, context, ministryId);
      const timing = this.timing(input, timeZone);
      let created: { id: string };
      try {
        created = await transaction.event.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            title: input.title,
            description: input.description ?? null,
            venue: input.venue ?? null,
            ...timing,
            audience: input.audience,
            ministryId,
            createdByAccountId: context.userAccountId,
          },
          select: { id: true },
        });
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, EVENT_AUDIT_EVENT.CREATED, created.id, {
        audience: input.audience,
        ...(ministryId ? { ministryId } : {}),
      });
      return created.id;
    });
    return this.get(context, id);
  }

  async update(context: OrganizationContext, eventId: string, input: UpdateEventDto) {
    this.requireRead(context);
    await this.inContext(context, true, async (transaction, timeZone) => {
      const current = await this.find(transaction, context, eventId);
      await this.requireCanManage(transaction, context, current.ministryId);
      if (current.status === EventStatus.CANCELLED) throw new ConflictException(EVENT_CANCELLED_MESSAGE);

      const start = instantToLocal(current.startsAt, timeZone);
      const end = instantToLocal(current.endsAt, timeZone);
      const data: Prisma.EventUpdateManyMutationInput = {};
      if (input.title !== undefined && input.title !== current.title) data.title = input.title;
      if (input.description !== undefined && (input.description ?? null) !== current.description) {
        data.description = input.description ?? null;
      }
      if (input.venue !== undefined && (input.venue ?? null) !== current.venue) data.venue = input.venue ?? null;
      const timing = this.timing(
        {
          startsOn: input.startsOn ?? start.date,
          startTime: input.startTime ?? start.time,
          endsOn: input.endsOn ?? end.date,
          endTime: input.endTime ?? end.time,
        },
        timeZone,
      );
      if (timing.startsAt.getTime() !== current.startsAt.getTime()) data.startsAt = timing.startsAt;
      if (timing.endsAt.getTime() !== current.endsAt.getTime()) data.endsAt = timing.endsAt;
      const fields = Object.keys(data);
      if (fields.length === 0) throw new BadRequestException('The change does not alter anything.');

      await this.write(transaction, context, current.id, data);
      await this.record(transaction, context, EVENT_AUDIT_EVENT.UPDATED, current.id, { fields });
    });
    return this.get(context, eventId);
  }

  async publish(context: OrganizationContext, eventId: string) {
    const event = await this.publishEvent(context, eventId);
    await this.notifications?.notify(
      { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
      event.ministry ? { kind: 'MINISTRY', ministryId: event.ministry.id } : { kind: 'CHURCH' },
      {
        category: 'EVENT',
        title: `New event: ${event.title}`,
        body: `${event.startsOn} ${event.startTime}–${event.endTime}${event.venue ? ` · ${event.venue}` : ''}`,
        link: `/app/events/${event.id}`,
        dedupeKey: `event:${event.id}:published`,
      },
    );
    return event;
  }

  private async publishEvent(context: OrganizationContext, eventId: string) {
    this.requireRead(context);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.find(transaction, context, eventId);
      await this.requireCanManage(transaction, context, current.ministryId);
      if (current.status === EventStatus.CANCELLED) throw new ConflictException(EVENT_CANCELLED_MESSAGE);
      if (current.status === EventStatus.PUBLISHED) throw new ConflictException(EVENT_ALREADY_PUBLISHED_MESSAGE);
      // The database records who published and when.
      await this.write(transaction, context, current.id, { status: EventStatus.PUBLISHED });
      await this.record(transaction, context, EVENT_AUDIT_EVENT.PUBLISHED, current.id, {});
    });
    return this.get(context, eventId);
  }

  /** DEC-109: needs a reason and is final. */
  async cancel(context: OrganizationContext, eventId: string, input: CancelEventDto) {
    const event = await this.cancelEvent(context, eventId, input);
    // Only people who could have seen it hear that it was cancelled.
    if (event.publishedAt) {
      await this.notifications?.notify(
        { tenantId: context.tenantId, organizationId: context.organizationId, actorAccountId: context.userAccountId },
        event.ministry ? { kind: 'MINISTRY', ministryId: event.ministry.id } : { kind: 'CHURCH' },
        {
          category: 'EVENT',
          title: `Cancelled: ${event.title}`,
          body: `${event.startsOn} ${event.startTime}. Reason: ${input.reason}`,
          link: `/app/events/${event.id}`,
          dedupeKey: `event:${event.id}:cancelled`,
          email: { category: 'EVENT', subject: `Cancelled: ${event.title}` },
        },
      );
    }
    return event;
  }

  private async cancelEvent(context: OrganizationContext, eventId: string, input: CancelEventDto) {
    this.requireRead(context);
    await this.inContext(context, true, async (transaction) => {
      const current = await this.find(transaction, context, eventId);
      await this.requireCanManage(transaction, context, current.ministryId);
      if (current.status === EventStatus.CANCELLED) throw new ConflictException(EVENT_CANCELLED_MESSAGE);
      await this.write(transaction, context, current.id, { status: EventStatus.CANCELLED, cancelReason: input.reason });
      await this.record(transaction, context, EVENT_AUDIT_EVENT.CANCELLED, current.id, {
        wasPublished: current.status === EventStatus.PUBLISHED,
      });
    });
    return this.get(context, eventId);
  }

  /** DEC-111: a new draft with the same details. */
  async duplicate(context: OrganizationContext, eventId: string) {
    this.requireRead(context);
    const id = await this.inContext(context, true, async (transaction) => {
      const source = await this.find(transaction, context, eventId);
      await this.requireCanManage(transaction, context, source.ministryId);
      let created: { id: string };
      try {
        created = await transaction.event.create({
          data: {
            tenantId: context.tenantId,
            organizationId: context.organizationId,
            title: source.title,
            description: source.description,
            venue: source.venue,
            startsAt: source.startsAt,
            endsAt: source.endsAt,
            audience: source.audience,
            ministryId: source.ministryId,
            createdByAccountId: context.userAccountId,
          },
          select: { id: true },
        });
      } catch (error) {
        throw databaseRuleError(error) ?? error;
      }
      await this.record(transaction, context, EVENT_AUDIT_EVENT.CREATED, created.id, {
        audience: source.audience,
        duplicatedFrom: source.id,
      });
      return created.id;
    });
    return this.get(context, id);
  }

  private toResponse(
    context: OrganizationContext,
    event: EventRow,
    timeZone: string,
    led: Set<string>,
    detail = false,
  ) {
    const start = instantToLocal(event.startsAt, timeZone);
    const end = instantToLocal(event.endsAt, timeZone);
    const canManage =
      event.status !== EventStatus.CANCELLED &&
      (hasPermission(context, PERMISSION.EVENT_MANAGE) || (event.ministryId !== null && led.has(event.ministryId)));
    return {
      id: event.id,
      title: event.title,
      venue: event.venue,
      startsOn: start.date,
      startTime: start.time,
      endsOn: end.date,
      endTime: end.time,
      timeZone,
      audience: event.audience,
      ministry: event.ministryId ? { id: event.ministryId, name: event.ministry?.name ?? '' } : null,
      status: event.status,
      canManage,
      ...(detail
        ? {
            description: event.description,
            publishedAt: event.publishedAt,
            cancelledAt: event.cancelledAt,
            cancelReason: event.cancelReason,
            createdAt: event.createdAt,
          }
        : {}),
    };
  }

  /** Where the caller may create: the whole church, and which ministries. */
  private async creatable(transaction: Prisma.TransactionClient, context: OrganizationContext, led: Set<string>) {
    const manageAll = hasPermission(context, PERMISSION.EVENT_MANAGE);
    const ministries = await transaction.ministry.findMany({
      where: this.scope(context, {
        archivedAt: null,
        ...(manageAll ? {} : { id: { in: [...led] } }),
      }),
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
    return { churchWide: manageAll, ministries };
  }

  /** Ministries the caller currently leads (the database decides). */
  private async ledMinistries(transaction: Prisma.TransactionClient, context: OrganizationContext) {
    const rows = await transaction.$queryRaw<Array<{ ministry_id: string }>>`
      SELECT l.ministry_id
        FROM "ministry_leaders" AS l
       WHERE l.user_account_id = ${context.userAccountId}::uuid
         AND l.tenant_id = ${context.tenantId}::uuid
         AND l.organization_id = ${context.organizationId}::uuid
         AND l.removed_at IS NULL
         AND "app_current_account_leads_ministry"(l.ministry_id)
    `;
    return new Set(rows.map(({ ministry_id }) => ministry_id));
  }

  private async requireCanManage(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    ministryId: string | null,
  ) {
    if (hasPermission(context, PERMISSION.EVENT_MANAGE)) return;
    if (ministryId) {
      const [row] = await transaction.$queryRaw<Array<{ leads: boolean }>>`
        SELECT "app_current_account_leads_ministry"(${ministryId}::uuid) AS leads
      `;
      if (row?.leads) return;
    }
    throw new ForbiddenException(EVENT_NOT_AUTHORIZED_MESSAGE);
  }

  private timing(input: { startsOn: string; startTime: string; endsOn: string; endTime: string }, timeZone: string) {
    let startsAt: Date;
    let endsAt: Date;
    try {
      startsAt = localToInstant(input.startsOn, input.startTime, timeZone);
      endsAt = localToInstant(input.endsOn, input.endTime, timeZone);
    } catch {
      throw new BadRequestException('Choose real dates and times.');
    }
    const length = endsAt.getTime() - startsAt.getTime();
    if (length <= 0 || length > MAX_EVENT_MS) throw new BadRequestException(EVENT_TIMING_MESSAGE);
    return { startsAt, endsAt };
  }

  private async write(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    eventId: string,
    data: Prisma.EventUpdateManyMutationInput,
  ) {
    try {
      const updated = await transaction.event.updateMany({ where: this.scope(context, { id: eventId }), data });
      if (updated.count !== 1) throw new ForbiddenException(EVENT_NOT_AUTHORIZED_MESSAGE);
    } catch (error) {
      throw databaseRuleError(error) ?? error;
    }
  }

  private async find(transaction: Prisma.TransactionClient, context: OrganizationContext, eventId: string) {
    const event = await transaction.event.findFirst({ where: this.scope(context, { id: eventId }), select: eventSelect });
    if (!event) throw new NotFoundException(EVENT_NOT_FOUND_MESSAGE);
    return event;
  }

  private record(
    transaction: Prisma.TransactionClient,
    context: OrganizationContext,
    eventType: EventAuditEvent,
    eventId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return this.audit.record(
      {
        eventType,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        actorAccountId: context.userAccountId,
        targetType: 'event',
        targetId: eventId,
        metadata,
      },
      transaction,
    );
  }

  private scope<T extends object>(context: OrganizationContext, where: T) {
    return { tenantId: context.tenantId, organizationId: context.organizationId, ...where };
  }

  private requireRead(context: OrganizationContext) {
    if (!hasAnyPermission(context, [PERMISSION.EVENT_READ, PERMISSION.EVENT_READ_OWN])) {
      throw new ForbiddenException(EVENT_NOT_AUTHORIZED_MESSAGE);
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
        if (!organization) throw new ForbiddenException(EVENT_NOT_AUTHORIZED_MESSAGE);
        if (write) await transaction.$queryRaw`SELECT set_config('app.event_action', 'true', true)`;
        return operation(transaction, organization.timezone);
      },
    );
  }
}
