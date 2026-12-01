import { createHash, randomBytes } from 'node:crypto';
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type SessionLifetimePolicy = {
  idleTimeoutSeconds: number;
  absoluteLifetimeSeconds: number;
};

export type CreatedSession = {
  id: string;
  token: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
};

export type ActiveSession = {
  id: string;
  userAccountId: string;
  idleTimeoutSeconds: number;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function validateLifetimePolicy(policy: SessionLifetimePolicy): void {
  if (
    !Number.isSafeInteger(policy.idleTimeoutSeconds) ||
    !Number.isSafeInteger(policy.absoluteLifetimeSeconds) ||
    policy.idleTimeoutSeconds < 1 ||
    policy.absoluteLifetimeSeconds < policy.idleTimeoutSeconds
  ) {
    throw new RangeError('Session lifetime policy is invalid.');
  }
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async createSession(
    userAccountId: string,
    policy: SessionLifetimePolicy,
    deviceLabel: string | null = null,
  ): Promise<CreatedSession> {
    validateLifetimePolicy(policy);

    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: {
        id: true,
        status: true,
        emailVerifiedAt: true,
      },
    });

    if (
      !account ||
      account.status !== UserAccountStatus.ACTIVE ||
      !account.emailVerifiedAt
    ) {
      throw new UnauthorizedException('Authentication required.');
    }

    const now = new Date();
    const token = randomBytes(32).toString('base64url');
    const absoluteExpiresAt = new Date(
      now.getTime() + policy.absoluteLifetimeSeconds * 1000,
    );
    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + policy.idleTimeoutSeconds * 1000,
        absoluteExpiresAt.getTime(),
      ),
    );
    const session = await this.prisma.userSession.create({
      data: {
        userAccountId,
        tokenHash: hashToken(token),
        idleTimeoutSeconds: policy.idleTimeoutSeconds,
        lastUsedAt: now,
        idleExpiresAt,
        absoluteExpiresAt,
        deviceLabel: deviceLabel?.slice(0, 80) ?? null,
      },
      select: {
        id: true,
        idleExpiresAt: true,
        absoluteExpiresAt: true,
      },
    });

    return {
      ...session,
      token,
    };
  }

  async getActiveSession(token: string): Promise<ActiveSession | null> {
    if (!SESSION_TOKEN_PATTERN.test(token)) {
      return null;
    }

    const now = new Date();
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        userAccountId: true,
        idleTimeoutSeconds: true,
        idleExpiresAt: true,
        absoluteExpiresAt: true,
        revokedAt: true,
        userAccount: {
          select: {
            status: true,
            emailVerifiedAt: true,
          },
        },
      },
    });

    if (!session) {
      return null;
    }

    if (
      session.revokedAt ||
      session.userAccount.status !== UserAccountStatus.ACTIVE ||
      !session.userAccount.emailVerifiedAt ||
      session.idleExpiresAt <= now ||
      session.absoluteExpiresAt <= now
    ) {
      await this.revokeById(session.id, now);
      return null;
    }

    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + session.idleTimeoutSeconds * 1000,
        session.absoluteExpiresAt.getTime(),
      ),
    );
    const renewed = await this.prisma.userSession.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
      data: {
        lastUsedAt: now,
        idleExpiresAt,
      },
    });

    if (renewed.count !== 1) {
      return null;
    }

    return {
      id: session.id,
      userAccountId: session.userAccountId,
      idleTimeoutSeconds: session.idleTimeoutSeconds,
      idleExpiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
    };
  }

  async revokeSession(token: string): Promise<boolean> {
    if (!SESSION_TOKEN_PATTERN.test(token)) {
      return false;
    }

    const result = await this.prisma.userSession.updateMany({
      where: {
        tokenHash: hashToken(token),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    return result.count === 1;
  }

  async revokeAllSessions(userAccountId: string): Promise<number> {
    const result = await this.prisma.userSession.updateMany({
      where: {
        userAccountId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    return result.count;
  }

  private async revokeById(id: string, revokedAt: Date): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: {
        id,
        revokedAt: null,
      },
      data: { revokedAt },
    });
  }
}
