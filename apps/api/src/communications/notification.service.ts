import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailCategory, NotificationCategory, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

/** Who a notification is for: explicit accounts, or an audience resolved in the database. */
export type NotificationAudience =
  | { accounts: Array<string | null | undefined> }
  | { kind: 'CHURCH' | 'STAFF' | 'SECRETARIES' }
  | { kind: 'MINISTRY'; ministryId: string }
  | { membershipId: string };

export type NotificationMessage = {
  category: NotificationCategory;
  title: string;
  body?: string | null;
  /** A workspace path such as /app/events/<id>. */
  link?: string | null;
  /** One notification per cause and recipient (DEC-118). */
  dedupeKey: string;
  /** Also queue one email per recipient (DEC-117). */
  email?: { category: EmailCategory; subject: string };
};

export type NotificationTarget = {
  tenantId: string;
  /** The organization the cause belongs to; recipients must be connected to it. */
  organizationId: string;
  /** The person whose action caused it; never notified about their own action. */
  actorAccountId: string;
};

const clip = (value: string, length: number) => (value.length > length ? `${value.slice(0, length - 1)}…` : value);

/**
 * Creates in-app notifications and queues emails after the business change
 * has committed, in a transaction of its own: a failure here is logged and
 * never undoes or blocks the change that caused it. Retries are harmless:
 * each cause notifies each person once (dedupe keys), and each email is
 * queued once (idempotency keys).
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async notify(target: NotificationTarget, audience: NotificationAudience, message: NotificationMessage): Promise<number> {
    try {
      return await this.prisma.withTenantOrganizationAndUserAccount(
        target.tenantId,
        target.organizationId,
        target.actorAccountId,
        async (transaction) => {
          const recipients = (await this.resolve(transaction, audience)).filter(
            (accountId) => accountId !== target.actorAccountId,
          );
          if (recipients.length === 0) return 0;
          await transaction.$queryRaw`SELECT set_config('app.notification_action', 'true', true)`;
          const organization = await transaction.organization.findFirst({
            where: { id: target.organizationId, tenantId: target.tenantId },
            select: { name: true },
          });
          const created = await transaction.notification.createMany({
            data: recipients.map((recipientAccountId) => ({
              tenantId: target.tenantId,
              organizationId: target.organizationId,
              organizationName: organization?.name ?? null,
              recipientAccountId,
              category: message.category,
              title: clip(message.title, 200),
              body: message.body ? clip(message.body, 1000) : null,
              link: message.link ?? null,
              dedupeKey: message.dedupeKey,
            })),
            skipDuplicates: true,
          });
          if (message.email) {
            const link = message.link ? `${this.publicAppUrl()}${message.link}` : this.publicAppUrl();
            const bodyText = [
              organization?.name ?? '',
              '',
              message.title,
              ...(message.body ? ['', message.body] : []),
              '',
              `Open Church ERP: ${link}`,
              '',
              'You can turn these emails off in Account security.',
            ].join('\n');
            await transaction.emailOutbox.createMany({
              data: recipients.map((recipientAccountId) => ({
                tenantId: target.tenantId,
                organizationId: target.organizationId,
                recipientAccountId,
                category: message.email!.category,
                subject: clip(message.email!.subject, 200),
                bodyText: clip(bodyText, 20000),
                idempotencyKey: clip(`${message.dedupeKey}:${recipientAccountId}`, 200),
              })),
              skipDuplicates: true,
            });
          }
          return created.count;
        },
      );
    } catch (error) {
      // Never fail the action that caused the notification; record why.
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : 'unknown';
      this.logger.warn(JSON.stringify({ event: 'notification.failed', cause: message.dedupeKey.split(':')[0], code }));
      return 0;
    }
  }

  private async resolve(transaction: Prisma.TransactionClient, audience: NotificationAudience): Promise<string[]> {
    if ('accounts' in audience) {
      return [...new Set(audience.accounts.filter((id): id is string => Boolean(id)))];
    }
    if ('membershipId' in audience) {
      const [row] = await transaction.$queryRaw<Array<{ account: string | null }>>`
        SELECT "app_membership_account"(${audience.membershipId}::uuid) AS account
      `;
      return row?.account ? [row.account] : [];
    }
    const ministryId = audience.kind === 'MINISTRY' ? audience.ministryId : null;
    const rows = await transaction.$queryRaw<Array<{ account: string }>>`
      SELECT DISTINCT r AS account FROM "app_notification_recipients"(${audience.kind}, ${ministryId}::uuid) AS r
    `;
    return rows.map(({ account }) => account);
  }

  private publicAppUrl() {
    return (this.config.get<string>('PUBLIC_APP_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');
  }
}
