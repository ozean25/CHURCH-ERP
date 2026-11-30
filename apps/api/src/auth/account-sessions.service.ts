import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';

export type AccountSessionSummary = {
  id: string;
  deviceLabel: string | null;
  signedInAt: Date;
  lastActiveAt: Date;
  current: boolean;
};

/**
 * The signed-in devices of an account, and signing them out. Only the
 * account's own active sessions are ever listed or revoked.
 */
@Injectable()
export class AccountSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(userAccountId: string, currentSessionId: string): Promise<AccountSessionSummary[]> {
    const now = new Date();
    const sessions = await this.prisma.userSession.findMany({
      where: {
        userAccountId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
      select: { id: true, deviceLabel: true, createdAt: true, lastUsedAt: true },
    });
    return sessions
      .map((session) => ({
        id: session.id,
        deviceLabel: session.deviceLabel,
        signedInAt: session.createdAt,
        lastActiveAt: session.lastUsedAt,
        current: session.id === currentSessionId,
      }))
      // This device first.
      .sort((left, right) => Number(right.current) - Number(left.current));
  }

  async revoke(userAccountId: string, currentSessionId: string, sessionId: string): Promise<void> {
    if (sessionId === currentSessionId) {
      throw new BadRequestException('Use sign out to end the session on this device.');
    }
    const result = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userAccountId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) {
      throw new NotFoundException('That session has already ended.');
    }
    await this.audit.record({
      eventType: AUTH_AUDIT_EVENT.SESSION_REVOKED,
      actorAccountId: userAccountId,
      targetType: 'user_account',
      targetId: userAccountId,
      metadata: { scope: 'one', count: 1 },
    });
  }

  async revokeOthers(userAccountId: string, currentSessionId: string): Promise<number> {
    const result = await this.prisma.userSession.updateMany({
      where: { userAccountId, revokedAt: null, id: { not: currentSessionId } },
      data: { revokedAt: new Date() },
    });
    if (result.count > 0) {
      await this.audit.record({
        eventType: AUTH_AUDIT_EVENT.SESSION_REVOKED,
        actorAccountId: userAccountId,
        targetType: 'user_account',
        targetId: userAccountId,
        metadata: { scope: 'others', count: result.count },
      });
    }
    return result.count;
  }
}
