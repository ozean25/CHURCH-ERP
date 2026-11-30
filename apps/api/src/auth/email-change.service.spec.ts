import { UserAccountStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { EmailChangeService } from './email-change.service';
import { PasswordService } from './password.service';
import { VerificationEmailService } from './verification-email.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const token = 'A'.repeat(43);

function createService() {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    emailChangeChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
      }),
    },
    passwordRecoveryChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    mfaLoginChallenge: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    userAccount: {
      findUnique: vi.fn().mockImplementation(
        (args: { where: { id?: string } }) =>
          Promise.resolve(
            args.where.id
              ? {
                  email: 'old@example.test',
                  passwordHash: '$argon2id$existing',
                  status: UserAccountStatus.ACTIVE,
                  emailVerifiedAt: new Date(),
                }
              : null,
          ),
      ),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userSession: {
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
  };
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue({
        id: accountId,
        email: 'person@example.test',
        passwordHash: '$argon2id$existing',
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      }),
    },
    emailChangeChallenge: {
      findUnique: vi.fn().mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        userAccountId: accountId,
        newEmail: 'new@example.test',
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const rateLimit = {
    assertAllowed: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRateLimitService;
  const passwords = {
    verifyAccountPassword: vi.fn().mockResolvedValue(true),
  } as unknown as PasswordService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const email = {
    sendEmailChangeVerification: vi.fn().mockResolvedValue(undefined),
  } as unknown as VerificationEmailService;

  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  return {
    audit,
    email,
    passwords,
    prisma,
    rateLimit,
    notifications,
    service: new EmailChangeService(
      prisma,
      rateLimit,
      passwords,
      audit,
      email,
      notifications as never,
    ),
    transaction,
  };
}

describe('EmailChangeService', () => {
  it('requires the current password and sends a hashed single-use link', async () => {
    const { email, rateLimit, service, transaction } = createService();
    await service.requestChange(
      accountId,
      ' New@Example.Test ',
      'the current secure password',
      '127.0.0.1',
    );

    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'email-change-request',
      [
        { value: `account:${accountId}`, limit: 5 },
        { value: 'network:127.0.0.1', limit: 10 },
      ],
      3600,
    );
    expect(transaction.emailChangeChallenge.create).toHaveBeenCalledWith({
      data: {
        userAccountId: accountId,
        newEmail: 'new@example.test',
        tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        expiresAt: expect.any(Date),
      },
      select: { id: true },
    });
    expect(transaction.$queryRaw).toHaveBeenCalled();
    expect(transaction.emailChangeChallenge.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    const stored = vi.mocked(transaction.emailChangeChallenge.create).mock
      .calls[0][0].data;
    const mailedToken = vi.mocked(email.sendEmailChangeVerification).mock
      .calls[0][1];
    expect(stored.tokenHash).toBe(
      createHash('sha256').update(mailedToken).digest('hex'),
    );
    expect(mailedToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('does not send a link when the current password is invalid', async () => {
    const { audit, email, passwords, service, transaction } = createService();
    vi.mocked(passwords.verifyAccountPassword).mockResolvedValue(false);

    await expect(
      service.requestChange(
        accountId,
        'new@example.test',
        'incorrect password',
        '127.0.0.1',
      ),
    ).rejects.toThrow('Current password is not correct.');
    expect(transaction.emailChangeChallenge.create).not.toHaveBeenCalled();
    expect(email.sendEmailChangeVerification).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith({
      eventType: 'authentication.email_change.failed',
      actorAccountId: accountId,
      targetType: 'user_account',
      targetId: accountId,
    });
  });

  it('requires a verified active account and rejects changing to the current address', async () => {
    const { prisma, service, transaction } = createService();
    await expect(
      service.requestChange(
        accountId,
        'person@example.test',
        'the current secure password',
        '127.0.0.1',
      ),
    ).rejects.toThrow('already the verified email address.');
    expect(transaction.emailChangeChallenge.create).not.toHaveBeenCalled();

    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      id: accountId,
      email: 'person@example.test',
      passwordHash: '$argon2id$existing',
      status: UserAccountStatus.SUSPENDED,
      emailVerifiedAt: new Date(),
    } as never);
    await expect(
      service.requestChange(
        accountId,
        'new@example.test',
        'the current secure password',
        '127.0.0.1',
      ),
    ).rejects.toThrow('Current password is not correct.');
  });

  it('updates the address, invalidates links and sessions, and audits atomically', async () => {
    const { audit, notifications, rateLimit, service, transaction } = createService();
    await service.completeChange(token, '127.0.0.1');
    // DEC-099: the previous address is told of the change.
    expect(notifications.notify).toHaveBeenCalledWith(
      'old@example.test',
      'email-changed',
      expect.stringContaining('@'),
    );

    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'email-change-complete',
      [
        { value: 'network:127.0.0.1', limit: 10 },
        {
          value: `token:${createHash('sha256').update(token).digest('hex')}`,
          limit: 5,
        },
      ],
      3600,
    );
    expect(transaction.emailChangeChallenge.updateMany).toHaveBeenCalledTimes(
      2,
    );
    expect(transaction.userAccount.updateMany).toHaveBeenCalledWith({
      where: {
        id: accountId,
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: { not: null },
      },
      data: {
        email: 'new@example.test',
        emailVerifiedAt: expect.any(Date),
        credentialVersion: { increment: 1 },
      },
    });
    expect(transaction.passwordRecoveryChallenge.updateMany).toHaveBeenCalled();
    expect(transaction.mfaLoginChallenge.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(transaction.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(
      {
        eventType: 'authentication.email_change.completed',
        actorAccountId: accountId,
        targetType: 'user_account',
        targetId: accountId,
      },
      transaction,
    );
  });

  it('reports expired or consumed links as invalid without changing anything', async () => {
    const { prisma, service, transaction } = createService();
    vi.mocked(prisma.emailChangeChallenge.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      userAccountId: accountId,
      newEmail: 'new@example.test',
      expiresAt: new Date(Date.now() - 1),
      consumedAt: null,
    } as never);

    await expect(
      service.completeChange(token, '127.0.0.1'),
    ).rejects.toThrow('This link is invalid, has expired or has already been used.');
    expect(transaction.userAccount.updateMany).not.toHaveBeenCalled();
  });

  it('consumes a valid link without changing the account if the address is taken', async () => {
    const { audit, service, transaction } = createService();
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '99999999-9999-4999-8999-999999999999',
    } as never);

    await expect(service.completeChange(token, '127.0.0.1')).rejects.toThrow(
      'This link is invalid, has expired or has already been used.',
    );

    expect(transaction.emailChangeChallenge.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '22222222-2222-4222-8222-222222222222',
          consumedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
      }),
    );
    expect(transaction.userAccount.updateMany).not.toHaveBeenCalled();
    expect(transaction.userSession.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
