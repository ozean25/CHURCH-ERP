import { Logger } from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { PasswordService } from './password.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { VerificationEmailService } from './verification-email.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const recoveryToken = 'A'.repeat(43);

function createService() {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    passwordRecoveryChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userAccount: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn().mockResolvedValue({ email: 'person@example.test' }),
    },
    userSession: {
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    emailChangeChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    mfaLoginChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue({
        id: accountId,
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      }),
    },
    passwordRecoveryChallenge: {
      create: vi.fn().mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222' }),
      findUnique: vi.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        userAccountId: accountId,
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
      }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const rateLimit = {
    assertAllowed: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRateLimitService;
  const passwords = {
    hash: vi.fn().mockResolvedValue('$argon2id$new-hash'),
  } as unknown as PasswordService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const email = {
    sendPasswordRecovery: vi.fn().mockResolvedValue(undefined),
  } as unknown as VerificationEmailService;

  const breaches = { assertNotBreached: vi.fn().mockResolvedValue(undefined) };
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  return {
    audit,
    email,
    passwords,
    prisma,
    rateLimit,
    breaches,
    notifications,
    service: new PasswordRecoveryService(
      prisma,
      rateLimit,
      passwords,
      audit,
      email,
      breaches as never,
      notifications as never,
    ),
    transaction,
  };
}

describe('PasswordRecoveryService', () => {
  it('stores a digest, rate-limits, and sends a recovery link for active verified accounts', async () => {
    const { email, prisma, rateLimit, service } = createService();
    await service.requestRecovery(' Person@Example.Test ', '127.0.0.1');

    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'password-recovery-request',
      [
        { value: 'email:person@example.test', limit: 3 },
        { value: 'network:127.0.0.1', limit: 10 },
      ],
      3600,
    );
    expect(prisma.passwordRecoveryChallenge.create).toHaveBeenCalledWith({
      data: {
        userAccountId: accountId,
        tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        expiresAt: expect.any(Date),
      },
      select: { id: true },
    });
    const stored = vi.mocked(prisma.passwordRecoveryChallenge.create)
      .mock.calls[0][0].data;
    const sentToken = vi.mocked(email.sendPasswordRecovery).mock.calls[0][1];
    expect(stored.tokenHash).toBe(
      createHash('sha256').update(sentToken).digest('hex'),
    );
    expect(sentToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('returns for unknown or unverified accounts without sending email', async () => {
    const { email, prisma, service } = createService();
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue(null as never);

    await expect(
      service.requestRecovery('missing@example.test', '127.0.0.1'),
    ).resolves.toBeUndefined();
    expect(email.sendPasswordRecovery).not.toHaveBeenCalled();
    expect(prisma.passwordRecoveryChallenge.create).not.toHaveBeenCalled();
  });

  it('keeps recovery email failures generic and removes the unusable token', async () => {
    const { email, prisma, service } = createService();
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    vi.mocked(email.sendPasswordRecovery).mockRejectedValue(
      new Error('SMTP credentials must not be logged'),
    );

    await expect(
      service.requestRecovery('person@example.test', '127.0.0.1'),
    ).resolves.toBeUndefined();

    expect(prisma.passwordRecoveryChallenge.deleteMany).toHaveBeenCalledWith({
      where: { id: '22222222-2222-4222-8222-222222222222' },
    });
    expect(errorLog).toHaveBeenCalledWith(
      'Password recovery email delivery failed.',
      'Error',
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
      'SMTP credentials must not be logged',
    );
    errorLog.mockRestore();
  });

  it('atomically changes the password, revokes sessions, and records the event', async () => {
    const { audit, breaches, notifications, passwords, rateLimit, service, transaction } =
      createService();
    await service.completeRecovery(
      recoveryToken,
      'a newly chosen secure password',
      '127.0.0.1',
    );
    // DEC-098 and DEC-099.
    expect(breaches.assertNotBreached).toHaveBeenCalledWith('a newly chosen secure password');
    expect(notifications.notify).toHaveBeenCalledWith('person@example.test', 'password-reset');

    const tokenHash = createHash('sha256').update(recoveryToken).digest('hex');
    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'password-recovery-complete',
      [
        { value: 'network:127.0.0.1', limit: 10 },
        { value: `token:${tokenHash}`, limit: 5 },
      ],
      3600,
    );
    expect(passwords.hash).toHaveBeenCalledWith(
      'a newly chosen secure password',
    );
    expect(transaction.passwordRecoveryChallenge.updateMany).toHaveBeenCalled();
    expect(transaction.userAccount.updateMany).toHaveBeenCalledWith({
      where: {
        id: accountId,
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: { not: null },
      },
      data: {
        passwordHash: '$argon2id$new-hash',
        credentialVersion: { increment: 1 },
      },
    });
    expect(transaction.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(transaction.emailChangeChallenge.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(transaction.mfaLoginChallenge.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(transaction.passwordRecoveryChallenge.updateMany).toHaveBeenNthCalledWith(
      2,
      {
        where: { userAccountId: accountId, consumedAt: null },
        data: { consumedAt: expect.any(Date) },
      },
    );
    expect(audit.record).toHaveBeenCalledWith(
      {
        eventType: 'authentication.password_recovery.completed',
        actorAccountId: accountId,
        targetType: 'user_account',
        targetId: accountId,
      },
      transaction,
    );
  });

  it('does not change credentials when the token is expired or already used', async () => {
    const { passwords, prisma, service } = createService();
    vi.mocked(prisma.passwordRecoveryChallenge.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      userAccountId: accountId,
      expiresAt: new Date(Date.now() - 1),
      consumedAt: null,
    } as never);

    await expect(
      service.completeRecovery(recoveryToken, 'a newly chosen secure password', '127.0.0.1'),
    ).rejects.toThrow('This link is invalid, has expired or has already been used.');

    expect(passwords.hash).not.toHaveBeenCalled();
  });

  it('does not act when another request has already consumed the token', async () => {
    const { audit, service, transaction } = createService();
    vi.mocked(transaction.passwordRecoveryChallenge.updateMany).mockResolvedValue({
      count: 0,
    });

    await expect(
      service.completeRecovery(recoveryToken, 'a newly chosen secure password', '127.0.0.1'),
    ).rejects.toThrow('This link is invalid, has expired or has already been used.');

    expect(transaction.userAccount.updateMany).not.toHaveBeenCalled();
    expect(transaction.userSession.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not revoke sessions if the account is no longer active', async () => {
    const { audit, service, transaction } = createService();
    vi.mocked(transaction.userAccount.updateMany).mockResolvedValue({
      count: 0,
    });

    await expect(
      service.completeRecovery(recoveryToken, 'a newly chosen secure password', '127.0.0.1'),
    ).rejects.toThrow('This link is invalid, has expired or has already been used.');

    expect(transaction.userSession.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
