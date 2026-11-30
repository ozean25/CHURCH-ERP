import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { INVALID_LINK_MESSAGE } from './registration.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { PasswordBreachService } from './password-breach.service';
import { PasswordService } from './password.service';
import { SecurityNotificationService } from './security-notification.service';
import { VerificationEmailService } from './verification-email.service';

const RECOVERY_LIFETIME_MILLISECONDS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly email: VerificationEmailService,
    private readonly breaches: PasswordBreachService,
    private readonly notifications: SecurityNotificationService,
  ) {}

  async requestRecovery(email: string, networkAddress: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    await this.rateLimit.assertAllowed(
      'password-recovery-request',
      [
        { value: `email:${normalizedEmail}`, limit: 3 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    await this.prisma.$executeRaw`
      WITH stale AS (
        SELECT "id"
        FROM "password_recovery_challenges"
        WHERE "consumed_at" IS NOT NULL OR "expires_at" <= NOW()
        ORDER BY "created_at"
        LIMIT 100
      )
      DELETE FROM "password_recovery_challenges" AS challenges
      USING stale
      WHERE challenges."id" = stale."id"
    `;

    const account = await this.prisma.userAccount.findUnique({
      where: { email: normalizedEmail },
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
      return;
    }

    const token = randomBytes(32).toString('base64url');
    const challenge = await this.prisma.passwordRecoveryChallenge.create({
      data: {
        userAccountId: account.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RECOVERY_LIFETIME_MILLISECONDS),
      },
      select: { id: true },
    });

    try {
      await this.email.sendPasswordRecovery(normalizedEmail, token);
    } catch (error) {
      await this.prisma.passwordRecoveryChallenge.deleteMany({
        where: { id: challenge.id },
      });
      if (error instanceof ServiceUnavailableException) {
        this.logger.warn('Password recovery email delivery is unavailable.');
      } else {
        this.logger.error(
          'Password recovery email delivery failed.',
          error instanceof Error ? error.name : 'Unknown error',
        );
      }
    }
  }

  async completeRecovery(
    token: string,
    password: string,
    networkAddress: string,
  ): Promise<void> {
    const tokenHash = hashToken(token);
    await this.rateLimit.assertAllowed(
      'password-recovery-complete',
      [
        { value: `network:${networkAddress}`, limit: 10 },
        { value: `token:${tokenHash}`, limit: 5 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    const challenge = await this.prisma.passwordRecoveryChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userAccountId: true,
        expiresAt: true,
        consumedAt: true,
      },
    });
    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt <= new Date()
    ) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }
    await this.breaches.assertNotBreached(password);

    const passwordHash = await this.passwords.hash(password);
    const now = new Date();
    const applied = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${challenge.userAccountId}, 0))
          IS NULL AS locked
      `;
      const claim = await transaction.passwordRecoveryChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claim.count !== 1) {
        return null;
      }

      const account = await transaction.userAccount.updateMany({
        where: {
          id: challenge.userAccountId,
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: { not: null },
        },
        data: {
          passwordHash,
          credentialVersion: { increment: 1 },
        },
      });
      if (account.count !== 1) {
        return null;
      }

      await transaction.passwordRecoveryChallenge.updateMany({
        where: {
          userAccountId: challenge.userAccountId,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      await transaction.emailChangeChallenge.updateMany({
        where: {
          userAccountId: challenge.userAccountId,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      await transaction.mfaLoginChallenge.updateMany({
        where: {
          userAccountId: challenge.userAccountId,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      await transaction.userSession.updateMany({
        where: {
          userAccountId: challenge.userAccountId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.PASSWORD_RECOVERY_COMPLETED,
          actorAccountId: challenge.userAccountId,
          targetType: 'user_account',
          targetId: challenge.userAccountId,
        },
        transaction,
      );
      const updated = await transaction.userAccount.findUnique({
        where: { id: challenge.userAccountId },
        select: { email: true },
      });
      return updated?.email ?? null;
    });
    if (!applied) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }
    await this.notifications.notify(applied, 'password-reset');
  }
}
