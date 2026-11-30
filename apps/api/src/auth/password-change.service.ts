import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { PasswordBreachService } from './password-breach.service';
import { PasswordService } from './password.service';
import { SecurityNotificationService } from './security-notification.service';

const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;
export const PASSWORD_UNCHANGED_CODE = 'PASSWORD_UNCHANGED';

@Injectable()
export class PasswordChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly breaches: PasswordBreachService,
    private readonly audit: AuditService,
    private readonly notifications: SecurityNotificationService,
  ) {}

  /**
   * Changes the password of a signed-in account. Every other session is
   * signed out; the session making the change stays signed in.
   */
  async changePassword(
    userAccountId: string,
    currentSessionId: string,
    currentPassword: string,
    newPassword: string,
    networkAddress: string,
  ): Promise<{ otherSessionsSignedOut: number }> {
    await this.rateLimit.assertAllowed(
      'password-change',
      [
        { value: `account:${userAccountId}`, limit: 5 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );

    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: { id: true, email: true, passwordHash: true, status: true, emailVerifiedAt: true },
    });
    if (
      !account ||
      account.status !== UserAccountStatus.ACTIVE ||
      !account.emailVerifiedAt
    ) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (!(await this.passwords.verify(account.passwordHash, currentPassword))) {
      throw new UnauthorizedException('The current password is not correct.');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException({
        statusCode: 400,
        code: PASSWORD_UNCHANGED_CODE,
        message: 'Choose a password different from your current one.',
      });
    }
    await this.breaches.assertNotBreached(newPassword);

    const passwordHash = await this.passwords.hash(newPassword);
    const now = new Date();
    const signedOut = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_advisory_xact_lock(hashtextextended(${userAccountId}, 0))
          IS NULL AS locked
      `;
      // Only if the password is still the one that was just verified.
      const updated = await transaction.userAccount.updateMany({
        where: {
          id: userAccountId,
          passwordHash: account.passwordHash,
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: { not: null },
        },
        data: { passwordHash, credentialVersion: { increment: 1 } },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Your password was changed elsewhere. Sign in again and retry.');
      }
      // Pending links and sign-in challenges made with the old password end.
      await transaction.passwordRecoveryChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: now },
      });
      await transaction.emailChangeChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: now },
      });
      await transaction.mfaLoginChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: now },
      });
      const sessions = await transaction.userSession.updateMany({
        where: { userAccountId, revokedAt: null, id: { not: currentSessionId } },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.PASSWORD_CHANGED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
          metadata: { otherSessionsSignedOut: sessions.count },
        },
        transaction,
      );
      return sessions.count;
    });

    await this.notifications.notify(account.email, 'password-changed');
    return { otherSessionsSignedOut: signedOut };
  }
}
