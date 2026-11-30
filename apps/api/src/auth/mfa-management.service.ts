import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { PRIVILEGED_MFA_ROLES } from '../authorization/permissions';
import { PrismaService } from '../database/prisma.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { SecurityNotificationService } from './security-notification.service';

const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;
export const INVALID_PASSWORD_CODE = 'INVALID_PASSWORD';
export const INVALID_MFA_CODE = 'INVALID_MFA_CODE';
export const MFA_NOT_ENABLED_CODE = 'MFA_NOT_ENABLED';
export const MFA_REQUIRED_BY_ROLE_CODE = 'MFA_REQUIRED_BY_ROLE';

/**
 * Two-step verification after setup: new recovery codes, turning it off
 * (DEC-100) and the security notices that go with them (DEC-099). Each
 * action needs the current password and a current second factor.
 */
@Injectable()
export class MfaManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    private readonly notifications: SecurityNotificationService,
  ) {}

  async regenerateRecoveryCodes(
    userAccountId: string,
    currentPassword: string,
    code: string,
    networkAddress: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const account = await this.verifyPassword(userAccountId, currentPassword, networkAddress);
    const { codes, digests } = this.mfa.createRecoveryCodeSet();
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await this.mfa.lockAccountFor(transaction, userAccountId);
      // An authenticator code only: the codes being replaced cannot vouch.
      const result = await this.mfa.consumeSecondFactor(transaction, userAccountId, code, now, {
        allowRecoveryCode: false,
      });
      this.assertFactor(result);
      await transaction.mfaRecoveryCode.deleteMany({ where: { userAccountId } });
      await transaction.mfaRecoveryCode.createMany({
        data: digests.map((codeHash) => ({ userAccountId, codeHash })),
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.MFA_RECOVERY_CODES_REGENERATED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
        },
        transaction,
      );
    });
    await this.notifications.notify(account.email, 'recovery-codes-regenerated');
    return { recoveryCodes: codes };
  }

  async disable(
    userAccountId: string,
    currentSessionId: string,
    currentPassword: string,
    code: string,
    networkAddress: string,
  ): Promise<void> {
    const account = await this.verifyPassword(userAccountId, currentPassword, networkAddress);

    // DEC-100: refused while the person holds a role that requires MFA.
    const privileged = await this.prisma.withUserAccount(userAccountId, (transaction) =>
      transaction.organizationAssignment.findFirst({
        where: { userAccountId, revokedAt: null, role: { in: [...PRIVILEGED_MFA_ROLES] } },
        select: { id: true },
      }),
    );
    if (privileged) {
      throw new ConflictException({
        statusCode: 409,
        code: MFA_REQUIRED_BY_ROLE_CODE,
        message: 'Your Administrator or Pastor role requires two-step verification, so it cannot be turned off.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await this.mfa.lockAccountFor(transaction, userAccountId);
      const result = await this.mfa.consumeSecondFactor(transaction, userAccountId, code, now, {
        allowRecoveryCode: true,
      });
      this.assertFactor(result);
      await transaction.mfaRecoveryCode.deleteMany({ where: { userAccountId } });
      await transaction.mfaCredential.deleteMany({ where: { userAccountId } });
      await transaction.mfaLoginChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: now },
      });
      await transaction.userAccount.updateMany({
        where: { id: userAccountId },
        data: { credentialVersion: { increment: 1 } },
      });
      // Other devices signed in with the stronger protection end.
      await transaction.userSession.updateMany({
        where: { userAccountId, revokedAt: null, id: { not: currentSessionId } },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.MFA_DISABLED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
        },
        transaction,
      );
    });
    await this.notifications.notify(account.email, 'mfa-disabled');
  }

  /** DEC-099: sent once setup has completed. */
  async notifyEnabled(userAccountId: string): Promise<void> {
    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: { email: true },
    });
    if (account) await this.notifications.notify(account.email, 'mfa-enabled');
  }

  private async verifyPassword(userAccountId: string, currentPassword: string, networkAddress: string) {
    await this.rateLimit.assertAllowed(
      'mfa-manage',
      [
        { value: `account:${userAccountId}`, limit: 5 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      RATE_LIMIT_WINDOW_SECONDS,
    );
    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: { email: true, passwordHash: true, status: true, emailVerifiedAt: true },
    });
    if (!account || account.status !== UserAccountStatus.ACTIVE || !account.emailVerifiedAt) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (!(await this.passwords.verify(account.passwordHash, currentPassword))) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: INVALID_PASSWORD_CODE,
        message: 'The current password is not correct.',
      });
    }
    return account;
  }

  private assertFactor(result: { enabled: boolean; factor: 'totp' | 'recovery' | null }): void {
    if (!result.enabled) {
      throw new ConflictException({
        statusCode: 409,
        code: MFA_NOT_ENABLED_CODE,
        message: 'Two-step verification is not on.',
      });
    }
    if (!result.factor) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: INVALID_MFA_CODE,
        message: 'The code is not valid.',
      });
    }
  }
}
