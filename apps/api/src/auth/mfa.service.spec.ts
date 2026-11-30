import { ConflictException, HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserAccountStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { decodeBase32, generateTotpCode } from './mfa-crypto';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const encryptionKey = Buffer.alloc(32, 0x5a).toString('base64url');
const account = {
  id: userAccountId,
  email: 'person@example.test',
  passwordHash: '$argon2id$test',
  status: UserAccountStatus.ACTIVE,
  emailVerifiedAt: new Date('2026-11-08T10:00:00Z'),
  credentialVersion: 0,
};

function createService(configuredKey: string | undefined = encryptionKey) {
  let credential: {
    id: string;
    userAccountId: string;
    encryptedSecret: string;
    enabledAt: Date | null;
    lastAcceptedTotpStep: number | null;
  } | null = null;
  let storedRecoveryCodes: Array<{ codeHash: string }> = [];
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([{ locked: true }]),
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(account),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    mfaCredential: {
      findUnique: vi.fn().mockImplementation(() =>
        credential
          ? {
              ...credential,
              userAccount: {
                status: account.status,
                emailVerifiedAt: account.emailVerifiedAt,
                credentialVersion: account.credentialVersion,
              },
            }
          : null,
      ),
      upsert: vi.fn().mockImplementation(({ create }) => {
        credential = {
          id: '33333333-3333-4333-8333-333333333333',
          userAccountId,
          encryptedSecret: create.encryptedSecret,
          enabledAt: null,
          lastAcceptedTotpStep: null,
        };
        return credential;
      }),
      updateMany: vi.fn().mockImplementation(({ data }) => {
        if (credential) {
          credential = { ...credential, ...data };
        }
        return { count: 1 };
      }),
    },
    mfaRecoveryCode: {
      createMany: vi.fn().mockImplementation(({ data }) => {
        storedRecoveryCodes.push(...data);
        return { count: data.length };
      }),
    },
    mfaLoginChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    userSession: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(account),
    },
    mfaCredential: {
      findUnique: vi.fn().mockImplementation(() =>
        credential ? { enabledAt: credential.enabledAt } : null,
      ),
    },
    mfaLoginChallenge: {
      findUnique: vi.fn().mockResolvedValue({ id: '44444444-4444-4444-8444-444444444444', userAccountId }),
    },
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const passwords = {
    verifyAccountPassword: vi.fn().mockResolvedValue(true),
  } as unknown as PasswordService;
  const rateLimit = {
    assertAllowed: vi.fn().mockResolvedValue(undefined),
    assertFailuresBelow: vi.fn().mockResolvedValue(undefined),
    recordFailure: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRateLimitService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const config = {
    get: vi.fn().mockReturnValue(configuredKey),
  } as unknown as ConfigService;
  return {
    audit,
    get credential() {
      return credential;
    },
    get storedRecoveryCodes() {
      return storedRecoveryCodes;
    },
    prisma,
    rateLimit,
    service: new MfaService(prisma, config, passwords, rateLimit, audit),
    transaction,
  };
}

describe('MfaService', () => {
  describe('account-wide MFA failure limit (DEC-096)', () => {
    const challengeToken = 'C'.repeat(43);

    it('refuses further codes once the account has 10 failures in 15 minutes, whatever the challenge', async () => {
      const { prisma, rateLimit, service } = createService();
      vi.mocked(rateLimit.assertFailuresBelow).mockRejectedValue(
        new HttpException('Too many', HttpStatus.TOO_MANY_REQUESTS),
      );
      await expect(service.completeLoginChallenge(challengeToken, '123456', '127.0.0.1')).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect(rateLimit.assertFailuresBelow).toHaveBeenCalledWith('mfa-failure', `account:${userAccountId}`, 10, 900);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('counts an invalid attempt against the account', async () => {
      const { rateLimit, service } = createService();
      await expect(service.completeLoginChallenge(challengeToken, '123456', '127.0.0.1')).resolves.toBeNull();
      expect(rateLimit.recordFailure).toHaveBeenCalledWith('mfa-failure', `account:${userAccountId}`, 900);
    });
  });

  it('encrypts the TOTP secret and returns recovery codes only after verification', async () => {
    const { service, transaction, storedRecoveryCodes } = createService();
    const enrollment = await service.startEnrollment(
      userAccountId,
      'a sufficiently long password',
      '127.0.0.1',
    );

    expect(enrollment.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(enrollment.provisioningUri).toContain(
      `secret=${enrollment.secret}`,
    );
    const persistedSecret = vi.mocked(transaction.mfaCredential.upsert)
      .mock.calls[0][0].create.encryptedSecret;
    expect(persistedSecret).toMatch(/^v1\./);
    expect(persistedSecret).not.toContain(enrollment.secret);

    const timeStep = Math.floor(Date.now() / 1000 / 30);
    const code = generateTotpCode(
      decodeBase32(enrollment.secret),
      timeStep,
    );
    const completed = await service.completeEnrollment(
      userAccountId,
      code,
      '127.0.0.1',
    );

    expect(completed.recoveryCodes).toHaveLength(10);
    expect(completed.recoveryCodes[0]).toMatch(/^[A-F0-9]{8}(-[A-F0-9]{8}){3}$/);
    expect(storedRecoveryCodes).toHaveLength(10);
    expect(storedRecoveryCodes[0].codeHash).not.toBe(
      completed.recoveryCodes[0],
    );
    expect(await service.isEnabled(userAccountId)).toBe(true);
    expect(transaction.mfaCredential.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { enabledAt: expect.any(Date), lastAcceptedTotpStep: timeStep },
      }),
    );
    expect(transaction.userAccount.updateMany).toHaveBeenCalledWith({
      where: {
        id: userAccountId,
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: { not: null },
        credentialVersion: account.credentialVersion,
      },
      data: { credentialVersion: { increment: 1 } },
    });
    expect(transaction.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('does not replace an already-enabled authenticator', async () => {
    const { service, transaction } = createService();
    vi.mocked(transaction.mfaCredential.findUnique).mockResolvedValue({
      enabledAt: new Date(),
    } as never);

    await expect(
      service.startEnrollment(
        userAccountId,
        'a sufficiently long password',
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.mfaCredential.upsert).not.toHaveBeenCalled();
  });

  it('fails closed when the data-encryption key is not configured', async () => {
    const { service, prisma } = createService('');

    await expect(
      service.startEnrollment(
        userAccountId,
        'a sufficiently long password',
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
