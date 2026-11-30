import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { PasswordBreachService } from './password-breach.service';
import { PasswordService } from './password.service';
import { VerificationEmailService } from './verification-email.service';

const CHALLENGE_LIFETIME_MILLISECONDS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

/** Shared by every emailed one-time link (DEC-095). Tokens are unguessable, so saying a link is unusable reveals nothing about accounts. */
export const INVALID_LINK_MESSAGE =
  'This link is invalid, has expired or has already been used.';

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
    private readonly breaches: PasswordBreachService,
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
    // DEC-098: refused before anything is stored.
    await this.breaches.assertNotBreached(password);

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

    const passwordHash = await this.passwords.hash(password);
    const token = randomBytes(32).toString('base64url');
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

      // Earlier links stay valid until one is used: each link activates the
      // password chosen with it, and using one consumes the others.
      return transaction.emailVerificationChallenge.create({
        data: {
          email: normalizedEmail,
          tokenHash: hashToken(token),
          passwordHash,
          expiresAt: new Date(Date.now() + CHALLENGE_LIFETIME_MILLISECONDS),
        },
        select: { id: true },
      });
    });

    if (!challenge) {
      return;
    }
    await this.sendOrWithdraw(normalizedEmail, token, challenge.id);
  }

  /**
   * DEC-095: someone who signed in with the correct password to an account
   * whose email is not yet verified gets a fresh link. Returns whether one
   * was sent (it is rate-limited and depends on email delivery).
   */
  async resendForUnverifiedSignIn(account: {
    email: string;
    passwordHash: string;
  }): Promise<boolean> {
    try {
      await this.rateLimit.assertAllowed(
        'verification-resend',
        [{ value: `email:${account.email}`, limit: 3 }],
        RATE_LIMIT_WINDOW_SECONDS,
      );
      const token = randomBytes(32).toString('base64url');
      const challenge = await this.prisma.emailVerificationChallenge.create({
        data: {
          email: account.email,
          tokenHash: hashToken(token),
          passwordHash: account.passwordHash,
          expiresAt: new Date(Date.now() + CHALLENGE_LIFETIME_MILLISECONDS),
        },
        select: { id: true },
      });
      await this.sendOrWithdraw(account.email, token, challenge.id);
      return true;
    } catch (error) {
      if (
        error instanceof ServiceUnavailableException ||
        (error instanceof HttpException &&
          error.getStatus() === HttpStatus.TOO_MANY_REQUESTS)
      ) {
        return false;
      }
      throw error;
    }
  }

  private async sendOrWithdraw(
    email: string,
    token: string,
    challengeId: string,
  ): Promise<void> {
    try {
      await this.email.sendVerification(email, token);
    } catch (error) {
      await this.prisma.emailVerificationChallenge.deleteMany({
        where: { id: challengeId },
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
        passwordHash: true,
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
        throw new BadRequestException(INVALID_LINK_MESSAGE);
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
        throw new BadRequestException(INVALID_LINK_MESSAGE);
      }

      await transaction.userAccount.update({
        where: { id: account.id },
        data: {
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: now,
          // Links issued before passwords were kept per link have none.
          ...(challenge.passwordHash ? { passwordHash: challenge.passwordHash } : {}),
        },
      });
      await transaction.emailVerificationChallenge.updateMany({
        where: { email: challenge.email, consumedAt: null },
        data: { consumedAt: now },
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
