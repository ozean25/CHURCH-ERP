import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { PasswordService } from './password.service';
import { VerificationEmailService } from './verification-email.service';

const CHALLENGE_LIFETIME_MILLISECONDS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

@Injectable()
export class RegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly email: VerificationEmailService,
  ) {}

  async register(
    email: string,
    password: string,
    networkAddress: string,
  ): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    await this.rateLimit.assertAllowed(
      'registration',
      [
        { value: `email:${normalizedEmail}`, limit: 3 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    await this.prisma.$executeRaw`
      WITH stale AS (
        SELECT "id"
        FROM "email_verification_challenges"
        WHERE "consumed_at" IS NOT NULL OR "expires_at" <= NOW()
        ORDER BY "created_at"
        LIMIT 100
      )
      DELETE FROM "email_verification_challenges" AS challenges
      USING stale
      WHERE challenges."id" = stale."id"
    `;

    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const passwordHash = await this.passwords.hash(password);
    const challenge = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${normalizedEmail}, 0))
          IS NULL AS locked
      `;

      const account = await transaction.userAccount.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, status: true, emailVerifiedAt: true },
      });

      if (
        account &&
        (account.emailVerifiedAt ||
          (account.status !== UserAccountStatus.PENDING_VERIFICATION &&
            account.status !== UserAccountStatus.ACTIVE))
      ) {
        return null;
      }

      if (!account) {
        await transaction.userAccount.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            status: UserAccountStatus.PENDING_VERIFICATION,
          },
          select: { id: true },
        });
      }

      await transaction.emailVerificationChallenge.deleteMany({
        where: { email: normalizedEmail, consumedAt: null },
      });

      return transaction.emailVerificationChallenge.create({
        data: {
          email: normalizedEmail,
          tokenHash: hashToken(token),
          expiresAt: new Date(now.getTime() + CHALLENGE_LIFETIME_MILLISECONDS),
        },
        select: { id: true },
      });
    });

    if (!challenge) {
      return;
    }

    try {
      await this.email.sendVerification(normalizedEmail, token);
    } catch (error) {
      await this.prisma.emailVerificationChallenge.deleteMany({
        where: { id: challenge.id },
      });
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      throw new ServiceUnavailableException(
        'Email verification is temporarily unavailable.',
      );
    }
  }

  async completeRegistration(
    token: string,
    networkAddress: string,
  ): Promise<void> {
    await this.rateLimit.assertAllowed(
      'registration-complete',
      [
        { value: `network:${networkAddress}`, limit: 10 },
        { value: `token:${hashToken(token)}`, limit: 5 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    const tokenHash = hashToken(token);
    const challenge = await this.prisma.emailVerificationChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        email: true,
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
      return;
    }

    await this.prisma.$transaction(async (transaction) => {
      const claim = await transaction.emailVerificationChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claim.count !== 1) {
        return;
      }

      await transaction.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${challenge.email}, 0))
          IS NULL AS locked
      `;

      const account = await transaction.userAccount.findUnique({
        where: { email: challenge.email },
        select: {
          id: true,
          status: true,
          emailVerifiedAt: true,
        },
      });

      if (
        !account ||
        account.emailVerifiedAt ||
        (account.status !== UserAccountStatus.PENDING_VERIFICATION &&
          account.status !== UserAccountStatus.ACTIVE)
      ) {
        return;
      }

      await transaction.userAccount.update({
        where: { id: account.id },
        data: {
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.REGISTRATION_COMPLETED,
          targetType: 'user_account',
          targetId: account.id,
        },
        transaction,
      );
    });
  }
}
