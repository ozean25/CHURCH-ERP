import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, UserAccountStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { INVALID_LINK_MESSAGE } from './registration.service';
import { SecurityNotificationService } from './security-notification.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { PasswordService } from './password.service';
import { VerificationEmailService } from './verification-email.service';

const EMAIL_CHANGE_LIFETIME_MILLISECONDS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function isEmailUniquenessError(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }
  const target = error.meta?.target;
  return (
    (Array.isArray(target) && target.includes('email')) ||
    (typeof target === 'string' && target.includes('email'))
  );
}

@Injectable()
export class EmailChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly email: VerificationEmailService,
    private readonly notifications: SecurityNotificationService,
  ) {}

  async requestChange(
    userAccountId: string,
    newEmail: string,
    currentPassword: string,
    networkAddress: string,
  ): Promise<void> {
    const normalizedEmail = newEmail.trim().toLowerCase();
    await this.rateLimit.assertAllowed(
      'email-change-request',
      [
        { value: `account:${userAccountId}`, limit: 5 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        emailVerifiedAt: true,
      },
    });
    const passwordMatches = await this.passwords.verifyAccountPassword(
      account?.passwordHash,
      currentPassword,
    );
    if (
      !account ||
      account.status !== UserAccountStatus.ACTIVE ||
      !account.emailVerifiedAt ||
      !passwordMatches
    ) {
      if (account) {
        await this.audit.record({
          eventType: AUTH_AUDIT_EVENT.EMAIL_CHANGE_FAILED,
          actorAccountId: account.id,
          targetType: 'user_account',
          targetId: account.id,
        });
      }
      throw new UnauthorizedException('Current password is not correct.');
    }

    if (account.email === normalizedEmail) {
      throw new ConflictException('This is already the verified email address.');
    }

    await this.prisma.$executeRaw`
      WITH stale AS (
        SELECT "id"
        FROM "email_change_challenges"
        WHERE "consumed_at" IS NOT NULL OR "expires_at" <= NOW()
        ORDER BY "created_at"
        LIMIT 100
      )
      DELETE FROM "email_change_challenges" AS challenges
      USING stale
      WHERE challenges."id" = stale."id"
    `;

    const token = randomBytes(32).toString('base64url');
    const challenge = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${userAccountId}, 0))
          IS NULL AS locked
      `;
      await transaction.emailChangeChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      const currentAccount = await transaction.userAccount.findUnique({
        where: { id: userAccountId },
        select: {
          passwordHash: true,
          status: true,
          emailVerifiedAt: true,
        },
      });
      if (
        !currentAccount ||
        currentAccount.passwordHash !== account.passwordHash ||
        currentAccount.status !== UserAccountStatus.ACTIVE ||
        !currentAccount.emailVerifiedAt
      ) {
        throw new UnauthorizedException('Current password is not correct.');
      }
      return transaction.emailChangeChallenge.create({
        data: {
          userAccountId,
          newEmail: normalizedEmail,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + EMAIL_CHANGE_LIFETIME_MILLISECONDS),
        },
        select: { id: true },
      });
    });

    try {
      await this.email.sendEmailChangeVerification(normalizedEmail, token);
    } catch (error) {
      await this.prisma.emailChangeChallenge.deleteMany({
        where: { id: challenge.id },
      });
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException(
        'Email change verification is temporarily unavailable.',
      );
    }
  }

  async completeChange(token: string, networkAddress: string): Promise<void> {
    const tokenHash = hashToken(token);
    await this.rateLimit.assertAllowed(
      'email-change-complete',
      [
        { value: `network:${networkAddress}`, limit: 10 },
        { value: `token:${tokenHash}`, limit: 5 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );
    const challenge = await this.prisma.emailChangeChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userAccountId: true,
        newEmail: true,
        expiresAt: true,
        consumedAt: true,
      },
    });
    const now = new Date();
    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt <= now
    ) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }

    let applied = false;
    let previousEmail: string | null = null;
    try {
      applied = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_advisory_xact_lock(hashtextextended(${challenge.userAccountId}, 0))
            IS NULL AS locked
        `;
        const claim = await transaction.emailChangeChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (claim.count !== 1) {
          return false;
        }

        const existingAccount = await transaction.userAccount.findUnique({
          where: { email: challenge.newEmail },
          select: { id: true },
        });
        if (existingAccount && existingAccount.id !== challenge.userAccountId) {
          return false;
        }

        const before = await transaction.userAccount.findUnique({
          where: { id: challenge.userAccountId },
          select: { email: true },
        });
        previousEmail = before?.email ?? null;
        const account = await transaction.userAccount.updateMany({
          where: {
            id: challenge.userAccountId,
            status: UserAccountStatus.ACTIVE,
            emailVerifiedAt: { not: null },
          },
          data: {
            email: challenge.newEmail,
            emailVerifiedAt: now,
            credentialVersion: { increment: 1 },
          },
        });
        if (account.count !== 1) {
          return false;
        }

        await transaction.emailChangeChallenge.updateMany({
          where: {
            userAccountId: challenge.userAccountId,
            consumedAt: null,
          },
          data: { consumedAt: now },
        });
        await transaction.passwordRecoveryChallenge.updateMany({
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
            eventType: AUTH_AUDIT_EVENT.EMAIL_CHANGE_COMPLETED,
            actorAccountId: challenge.userAccountId,
            targetType: 'user_account',
            targetId: challenge.userAccountId,
          },
          transaction,
        );
        return true;
      });
    } catch (error) {
      if (isEmailUniquenessError(error)) {
        await this.prisma.emailChangeChallenge.updateMany({
          where: { id: challenge.id, consumedAt: null },
          data: { consumedAt: now },
        });
      } else {
        throw error;
      }
    }
    if (!applied) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }
    // DEC-099: the previous address learns of the change.
    if (previousEmail && previousEmail !== challenge.newEmail) {
      await this.notifications.notify(previousEmail, 'email-changed', challenge.newEmail);
    }
  }
}
