import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { EmailPreferencesDto, InboxQueryDto } from './communications.dto';

/**
 * A person's own notifications across their organizations, and their email
 * preferences (DEC-118, DEC-119). Both need only the signed-in account: the
 * database returns the caller's own rows and nothing else.
 */
@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  list(userAccountId: string, query: InboxQueryDto) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => {
      const [items, unread] = await Promise.all([
        transaction.notification.findMany({
          where: { recipientAccountId: userAccountId, ...(query.unreadOnly ? { readAt: null } : {}) },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit ?? 30,
          select: {
            id: true,
            organizationId: true,
            organizationName: true,
            category: true,
            title: true,
            body: true,
            link: true,
            createdAt: true,
            readAt: true,
          },
        }),
        transaction.notification.count({ where: { recipientAccountId: userAccountId, readAt: null } }),
      ]);
      return { unread, items };
    });
  }

  unreadCount(userAccountId: string) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => ({
      unread: await transaction.notification.count({ where: { recipientAccountId: userAccountId, readAt: null } }),
    }));
  }

  markRead(userAccountId: string, notificationId: string) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => {
      const updated = await transaction.notification.updateMany({
        where: { id: notificationId, recipientAccountId: userAccountId, readAt: null },
        data: { readAt: new Date() },
      });
      if (updated.count === 0) {
        const exists = await transaction.notification.count({ where: { id: notificationId, recipientAccountId: userAccountId } });
        if (exists === 0) throw new NotFoundException('Notification was not found.');
      }
      return { unread: await transaction.notification.count({ where: { recipientAccountId: userAccountId, readAt: null } }) };
    });
  }

  markAllRead(userAccountId: string) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => {
      await transaction.notification.updateMany({
        where: { recipientAccountId: userAccountId, readAt: null },
        data: { readAt: new Date() },
      });
      return { unread: 0 };
    });
  }

  preferences(userAccountId: string) {
    return this.prisma.withUserAccount(userAccountId, async (transaction) => {
      const stored = await transaction.emailPreference.findUnique({
        where: { userAccountId },
        select: { announcementEmails: true, eventEmails: true },
      });
      return stored ?? { announcementEmails: true, eventEmails: true };
    });
  }

  updatePreferences(userAccountId: string, input: EmailPreferencesDto) {
    return this.prisma.withUserAccount(userAccountId, (transaction) =>
      transaction.emailPreference.upsert({
        where: { userAccountId },
        create: {
          userAccountId,
          announcementEmails: input.announcementEmails ?? true,
          eventEmails: input.eventEmails ?? true,
        },
        update: {
          ...(input.announcementEmails !== undefined ? { announcementEmails: input.announcementEmails } : {}),
          ...(input.eventEmails !== undefined ? { eventEmails: input.eventEmails } : {}),
        },
        select: { announcementEmails: true, eventEmails: true },
      }),
    );
  }
}
