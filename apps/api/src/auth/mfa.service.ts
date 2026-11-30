import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserAccountStatus } from '@prisma/client';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { encodeBase32, verifyTotpCode } from './mfa-crypto';
import { PasswordService } from './password.service';

const ENROLLMENT_RATE_LIMIT_WINDOW_SECONDS = 60 * 60;
const LOGIN_CHALLENGE_LIFETIME_MILLISECONDS = 5 * 60 * 1000;
/** DEC-096: wrong MFA codes allowed per account across all sign-in attempts. */
const MFA_ACCOUNT_FAILURE_LIMIT = 10;
const MFA_ACCOUNT_FAILURE_WINDOW_SECONDS = 15 * 60;
const LOGIN_CHALLENGE_RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const RECOVERY_CODE_COUNT = 10;

function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizeRecoveryCode(value: string): string | null {
  const normalized = value.replace(/[\s-]/g, '').toLowerCase();
  return /^[a-f0-9]{32}$/.test(normalized) ? normalized : null;
}

function createRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = randomBytes(16).toString('hex').toUpperCase();
    return raw.match(/.{1,8}/g)!.join('-');
  });
}

function isActiveAccount(account: {
  status: UserAccountStatus;
  emailVerifiedAt: Date | null;
}): boolean {
  return (
    account.status === UserAccountStatus.ACTIVE &&
    account.emailVerifiedAt !== null
  );
}

@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly audit: AuditService,
  ) {}

  async isEnabled(userAccountId: string): Promise<boolean> {
    const credential = await this.prisma.mfaCredential.findUnique({
      where: { userAccountId },
      select: { enabledAt: true },
    });
    return Boolean(credential?.enabledAt);
  }

  async startEnrollment(
    userAccountId: string,
    currentPassword: string,
    networkAddress: string,
  ): Promise<{ secret: string; provisioningUri: string }> {
    await this.rateLimit.assertAllowed(
      'mfa-enrollment-start',
      [
        { value: `account:${userAccountId}`, limit: 5 },
        { value: `network:${networkAddress}`, limit: 10 },
      ],
      ENROLLMENT_RATE_LIMIT_WINDOW_SECONDS,
    );

    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        emailVerifiedAt: true,
        credentialVersion: true,
      },
    });
    const passwordMatches = await this.passwords.verifyAccountPassword(
      account?.passwordHash,
      currentPassword,
    );
    if (!account || !isActiveAccount(account) || !passwordMatches) {
      if (account) {
        await this.audit.record({
          eventType: AUTH_AUDIT_EVENT.MFA_ENROLLMENT_FAILED,
          actorAccountId: account.id,
          targetType: 'user_account',
          targetId: account.id,
        });
      }
      throw new UnauthorizedException('Current password is not correct.');
    }

    const existing = await this.prisma.mfaCredential.findUnique({
      where: { userAccountId },
      select: { enabledAt: true },
    });
    if (existing?.enabledAt) {
      throw new ConflictException('Authenticator MFA is already enabled.');
    }

    const secret = encodeBase32(randomBytes(20));
    const encryptedSecret = this.encryptSecret(secret, userAccountId);
    await this.prisma.$transaction(async (transaction) => {
      await this.lockAccount(transaction, userAccountId);
      const currentAccount = await transaction.userAccount.findUnique({
        where: { id: userAccountId },
        select: {
          passwordHash: true,
          status: true,
          emailVerifiedAt: true,
          credentialVersion: true,
        },
      });
      if (
        !currentAccount ||
        currentAccount.passwordHash !== account.passwordHash ||
        currentAccount.credentialVersion !== account.credentialVersion ||
        !isActiveAccount(currentAccount)
      ) {
        throw new UnauthorizedException('Current password is not correct.');
      }
      const currentCredential = await transaction.mfaCredential.findUnique({
        where: { userAccountId },
        select: { id: true, enabledAt: true },
      });
      if (currentCredential?.enabledAt) {
        throw new ConflictException('Authenticator MFA is already enabled.');
      }

      await transaction.mfaCredential.upsert({
        where: { userAccountId },
        create: {
          userAccountId,
          encryptedSecret,
        },
        update: {
          encryptedSecret,
          enabledAt: null,
          lastAcceptedTotpStep: null,
        },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.MFA_ENROLLMENT_STARTED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
        },
        transaction,
      );
    });

    const issuer = 'Church ERP';
    return {
      secret,
      provisioningUri:
        `otpauth://totp/${encodeURIComponent(`${issuer}:${account.email}`)}` +
        `?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`,
    };
  }

  async completeEnrollment(
    userAccountId: string,
    code: string,
    networkAddress: string,
  ): Promise<{ recoveryCodes: string[] }> {
    await this.rateLimit.assertAllowed(
      'mfa-enrollment-complete',
      [
        { value: `account:${userAccountId}`, limit: 10 },
        { value: `network:${networkAddress}`, limit: 20 },
      ],
      ENROLLMENT_RATE_LIMIT_WINDOW_SECONDS,
    );

    const recoveryCodes = createRecoveryCodes();
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await this.lockAccount(transaction, userAccountId);
      const credential = await transaction.mfaCredential.findUnique({
        where: { userAccountId },
        select: {
          id: true,
          encryptedSecret: true,
          enabledAt: true,
          lastAcceptedTotpStep: true,
          userAccount: {
            select: {
              status: true,
              emailVerifiedAt: true,
              credentialVersion: true,
            },
          },
        },
      });
      if (!credential || !isActiveAccount(credential.userAccount)) {
        return { result: 'missing' as const };
      }
      if (credential.enabledAt) {
        return { result: 'already-enabled' as const };
      }

      const secret = this.decryptSecret(
        credential.encryptedSecret,
        userAccountId,
      );
      const matchedStep = verifyTotpCode(
        secret,
        code,
        now,
        credential.lastAcceptedTotpStep,
      );
      if (matchedStep === null) {
        return { result: 'invalid-code' as const };
      }

      const updated = await transaction.mfaCredential.updateMany({
        where: {
          id: credential.id,
          enabledAt: null,
          OR: [
            { lastAcceptedTotpStep: null },
            { lastAcceptedTotpStep: { lt: matchedStep } },
          ],
        },
        data: { enabledAt: now, lastAcceptedTotpStep: matchedStep },
      });
      if (updated.count !== 1) {
        return { result: 'invalid-code' as const };
      }

      await transaction.mfaRecoveryCode.createMany({
        data: recoveryCodes.map((recoveryCode) => ({
          userAccountId,
          codeHash: hash(normalizeRecoveryCode(recoveryCode)!),
        })),
      });
      const accountVersion = await transaction.userAccount.updateMany({
        where: {
          id: userAccountId,
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: { not: null },
          credentialVersion: credential.userAccount.credentialVersion,
        },
        data: { credentialVersion: { increment: 1 } },
      });
      if (accountVersion.count !== 1) {
        throw new UnauthorizedException('Authentication required.');
      }
      await transaction.mfaLoginChallenge.updateMany({
        where: { userAccountId, consumedAt: null },
        data: { consumedAt: now },
      });
      await transaction.userSession.updateMany({
        where: { userAccountId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        {
          eventType: AUTH_AUDIT_EVENT.MFA_ENROLLMENT_COMPLETED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
        },
        transaction,
      );
      return { result: 'enabled' as const };
    });

    if (outcome.result === 'already-enabled') {
      throw new ConflictException('Authenticator MFA is already enabled.');
    }
    if (outcome.result !== 'enabled') {
      if (outcome.result === 'invalid-code') {
        await this.audit.record({
          eventType: AUTH_AUDIT_EVENT.MFA_ENROLLMENT_FAILED,
          actorAccountId: userAccountId,
          targetType: 'user_account',
          targetId: userAccountId,
        });
      }
      throw new UnauthorizedException('The authenticator code is not valid.');
    }

    return { recoveryCodes };
  }

  async createLoginChallenge(
    userAccountId: string,
    credentialVersion: number,
  ): Promise<{ mfaRequired: true; challengeToken: string }> {
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await this.lockAccount(transaction, userAccountId);
      const credential = await transaction.mfaCredential.findUnique({
        where: { userAccountId },
        select: { enabledAt: true },
      });
      if (!credential?.enabledAt) {
        throw new UnauthorizedException('Authentication required.');
      }
      const account = await transaction.userAccount.findUnique({
        where: { id: userAccountId },
        select: {
          credentialVersion: true,
          status: true,
          emailVerifiedAt: true,
        },
      });
      if (
        !account ||
        account.credentialVersion !== credentialVersion ||
        !isActiveAccount(account)
      ) {
        throw new UnauthorizedException('Authentication required.');
      }
      await transaction.mfaLoginChallenge.deleteMany({
        where: {
          userAccountId,
          OR: [
            { consumedAt: { not: null } },
            { expiresAt: { lte: now } },
          ],
        },
      });
      await transaction.mfaLoginChallenge.create({
        data: {
          userAccountId,
          credentialVersion,
          tokenHash: hash(token),
          expiresAt: new Date(now.getTime() + LOGIN_CHALLENGE_LIFETIME_MILLISECONDS),
        },
        select: { id: true },
      });
    });
    return { mfaRequired: true, challengeToken: token };
  }

  async completeLoginChallenge(
    challengeToken: string,
    code: string,
    networkAddress: string,
  ): Promise<{ userAccountId: string; credentialVersion: number } | null> {
    const tokenHash = hash(challengeToken);
    await this.rateLimit.assertAllowed(
      'mfa-login-complete',
      [
        { value: `network:${networkAddress}`, limit: 30 },
        { value: `challenge:${tokenHash}`, limit: 5 },
      ],
      LOGIN_CHALLENGE_RATE_LIMIT_WINDOW_SECONDS,
    );

    const challenge = await this.prisma.mfaLoginChallenge.findUnique({
      where: { tokenHash },
      select: { id: true, userAccountId: true },
    });
    if (!challenge) {
      return null;
    }
    // A new sign-in attempt brings a new challenge; the account-wide count
    // stops an attacker who knows the password from guessing indefinitely.
    await this.rateLimit.assertFailuresBelow(
      'mfa-failure',
      `account:${challenge.userAccountId}`,
      MFA_ACCOUNT_FAILURE_LIMIT,
      MFA_ACCOUNT_FAILURE_WINDOW_SECONDS,
    );

    const now = new Date();
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await this.lockAccount(transaction, challenge.userAccountId);
      const activeChallenge = await transaction.mfaLoginChallenge.findUnique({
        where: { id: challenge.id },
        select: {
          userAccountId: true,
          credentialVersion: true,
          tokenHash: true,
          expiresAt: true,
          consumedAt: true,
        },
      });
      if (
        !activeChallenge ||
        activeChallenge.tokenHash !== tokenHash ||
        activeChallenge.consumedAt ||
        activeChallenge.expiresAt <= now
      ) {
        return { result: 'invalid' as const };
      }

      const account = await transaction.userAccount.findUnique({
        where: { id: challenge.userAccountId },
        select: {
          status: true,
          emailVerifiedAt: true,
          credentialVersion: true,
          mfaCredential: {
            select: {
              id: true,
              encryptedSecret: true,
              enabledAt: true,
              lastAcceptedTotpStep: true,
            },
          },
        },
      });
      const credential = account?.mfaCredential;
      if (
        !account ||
        !isActiveAccount(account) ||
        account.credentialVersion !== activeChallenge.credentialVersion ||
        !credential?.enabledAt
      ) {
        return { result: 'invalid' as const };
      }

      const secret = this.decryptSecret(
        credential.encryptedSecret,
        challenge.userAccountId,
      );
      const matchedStep = verifyTotpCode(
        secret,
        code,
        now,
        credential.lastAcceptedTotpStep,
      );
      let factor: 'totp' | 'recovery' | null = null;
      if (matchedStep !== null) {
        const updated = await transaction.mfaCredential.updateMany({
          where: {
            id: credential.id,
            enabledAt: { not: null },
            OR: [
              { lastAcceptedTotpStep: null },
              { lastAcceptedTotpStep: { lt: matchedStep } },
            ],
          },
          data: { lastAcceptedTotpStep: matchedStep },
        });
        if (updated.count === 1) {
          factor = 'totp';
        }
      } else {
        const normalizedCode = normalizeRecoveryCode(code);
        if (normalizedCode) {
          const used = await transaction.mfaRecoveryCode.updateMany({
            where: {
              userAccountId: challenge.userAccountId,
              codeHash: hash(normalizedCode),
              consumedAt: null,
            },
            data: { consumedAt: now },
          });
          if (used.count === 1) {
            factor = 'recovery';
          }
        }
      }

      if (!factor) {
        return { result: 'invalid' as const };
      }

      const claimed = await transaction.mfaLoginChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) {
        throw new Error('MFA login challenge could not be claimed.');
      }

      if (factor === 'recovery') {
        await this.audit.record(
          {
            eventType: AUTH_AUDIT_EVENT.MFA_RECOVERY_CODE_USED,
            actorAccountId: challenge.userAccountId,
            targetType: 'user_account',
            targetId: challenge.userAccountId,
          },
          transaction,
        );
      }
      return {
        result: 'verified' as const,
        credentialVersion: activeChallenge.credentialVersion,
      };
    });

    if (outcome.result === 'invalid') {
      await this.rateLimit.recordFailure(
        'mfa-failure',
        `account:${challenge.userAccountId}`,
        MFA_ACCOUNT_FAILURE_WINDOW_SECONDS,
      );
      await this.audit.record({
        eventType: AUTH_AUDIT_EVENT.MFA_LOGIN_FAILED,
        actorAccountId: challenge.userAccountId,
        targetType: 'user_account',
        targetId: challenge.userAccountId,
      });
      return null;
    }
    return {
      userAccountId: challenge.userAccountId,
      credentialVersion: outcome.credentialVersion,
    };
  }

  /**
   * Verifies and consumes a second factor for an account management action,
   * inside the caller's transaction (which must hold the account lock): a
   * current authenticator code (never a reused time step), or, when allowed,
   * an unused recovery code. Returns null if MFA is not on.
   */
  async consumeSecondFactor(
    transaction: Prisma.TransactionClient,
    userAccountId: string,
    code: string,
    now: Date,
    options: { allowRecoveryCode: boolean },
  ): Promise<{ enabled: boolean; factor: 'totp' | 'recovery' | null }> {
    const credential = await transaction.mfaCredential.findUnique({
      where: { userAccountId },
      select: { id: true, encryptedSecret: true, enabledAt: true, lastAcceptedTotpStep: true },
    });
    if (!credential?.enabledAt) {
      return { enabled: false, factor: null };
    }
    const secret = this.decryptSecret(credential.encryptedSecret, userAccountId);
    const matchedStep = verifyTotpCode(secret, code, now, credential.lastAcceptedTotpStep);
    if (matchedStep !== null) {
      const updated = await transaction.mfaCredential.updateMany({
        where: {
          id: credential.id,
          OR: [{ lastAcceptedTotpStep: null }, { lastAcceptedTotpStep: { lt: matchedStep } }],
        },
        data: { lastAcceptedTotpStep: matchedStep },
      });
      return { enabled: true, factor: updated.count === 1 ? 'totp' : null };
    }
    const normalized = options.allowRecoveryCode ? normalizeRecoveryCode(code) : null;
    if (normalized) {
      const used = await transaction.mfaRecoveryCode.updateMany({
        where: { userAccountId, codeHash: hash(normalized), consumedAt: null },
        data: { consumedAt: now },
      });
      if (used.count === 1) return { enabled: true, factor: 'recovery' };
    }
    return { enabled: true, factor: null };
  }

  /** Fresh one-time recovery codes and their stored digests. */
  createRecoveryCodeSet(): { codes: string[]; digests: string[] } {
    const codes = createRecoveryCodes();
    return { codes, digests: codes.map((code) => hash(normalizeRecoveryCode(code)!)) };
  }

  async lockAccountFor(transaction: Prisma.TransactionClient, userAccountId: string): Promise<void> {
    await this.lockAccount(transaction, userAccountId);
  }

  private encryptSecret(secret: string, userAccountId: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.getEncryptionKey(), iv);
    cipher.setAAD(Buffer.from(`church-erp:mfa:v1:${userAccountId}`, 'utf8'));
    const ciphertext = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  private decryptSecret(encryptedSecret: string, userAccountId: string): string {
    const [version, encodedIv, encodedTag, encodedCiphertext, ...extra] =
      encryptedSecret.split('.');
    if (
      version !== 'v1' ||
      !encodedIv ||
      !encodedTag ||
      !encodedCiphertext ||
      extra.length > 0
    ) {
      throw new ServiceUnavailableException(
        'Authenticator MFA is temporarily unavailable.',
      );
    }

    try {
      const iv = Buffer.from(encodedIv, 'base64url');
      const tag = Buffer.from(encodedTag, 'base64url');
      const ciphertext = Buffer.from(encodedCiphertext, 'base64url');
      if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
        throw new Error('Encrypted authenticator secret is malformed.');
      }
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.getEncryptionKey(),
        iv,
      );
      decipher.setAAD(Buffer.from(`church-erp:mfa:v1:${userAccountId}`, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException(
        'Authenticator MFA is temporarily unavailable.',
      );
    }
  }

  private getEncryptionKey(): Buffer {
    const encodedKey = this.config.get<string>('MFA_ENCRYPTION_KEY');
    if (!encodedKey || !/^[A-Za-z0-9_-]{43}$/.test(encodedKey)) {
      throw new ServiceUnavailableException(
        'Authenticator MFA is temporarily unavailable.',
      );
    }
    const key = Buffer.from(encodedKey, 'base64url');
    if (
      key.length !== 32 ||
      key.toString('base64url') !== encodedKey
    ) {
      throw new ServiceUnavailableException(
        'Authenticator MFA is temporarily unavailable.',
      );
    }
    return key;
  }

  private async lockAccount(
    transaction: Prisma.TransactionClient,
    userAccountId: string,
  ): Promise<void> {
    await transaction.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_advisory_xact_lock(hashtextextended(${userAccountId}, 0))
        IS NULL AS locked
    `;
  }
}
