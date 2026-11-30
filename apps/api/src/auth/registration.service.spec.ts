import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService } from './audit.service';
import { PasswordService } from './password.service';
import { RegistrationService } from './registration.service';
import { VerificationEmailService } from './verification-email.service';

const email = 'person@example.test';
const challenge = {
  id: '22222222-2222-4222-8222-222222222222',
  email,
  passwordHash: '$argon2id$link-hash',
  expiresAt: new Date(Date.now() + 60_000),
  consumedAt: null,
};

function createService() {
  const transaction = {
    emailVerificationChallenge: {
      create: vi.fn().mockResolvedValue({ id: challenge.id }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: '11111111-1111-4111-8111-111111111111',
      }),
      update: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const prisma = {
    emailVerificationChallenge: {
      findUnique: vi.fn().mockResolvedValue(challenge),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const rateLimit = {
    assertAllowed: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRateLimitService;
  const passwords = {
    hash: vi.fn().mockResolvedValue('$argon2id$test-hash'),
  } as unknown as PasswordService;
  const emailService = {
    sendVerification: vi.fn().mockResolvedValue(undefined),
  } as unknown as VerificationEmailService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;

  const breaches = { assertNotBreached: vi.fn().mockResolvedValue(undefined) };
  return {
    audit,
    emailService,
    passwords,
    prisma,
    rateLimit,
    breaches,
    service: new RegistrationService(
      prisma,
      rateLimit,
      passwords,
      audit,
      emailService,
      breaches as never,
    ),
    transaction,
  };
}

describe('RegistrationService', () => {
  it('creates a pending account and sends a single-use token while storing only its digest', async () => {
    const {
      emailService,
      passwords,
      rateLimit,
      service,
      transaction,
      breaches,
    } = createService();
    await service.register(
      ' Person@Example.Test ',
      'a long secure test password',
      '127.0.0.1',
    );
    // DEC-098: checked before anything is stored.
    expect(breaches.assertNotBreached).toHaveBeenCalledWith('a long secure test password');

    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'registration',
      [
        { value: 'email:person@example.test', limit: 3 },
        { value: 'network:127.0.0.1', limit: 10 },
      ],
      3600,
    );
    expect(transaction.userAccount.create).toHaveBeenCalledWith({
      data: {
        email,
        passwordHash: '$argon2id$test-hash',
        status: UserAccountStatus.PENDING_VERIFICATION,
      },
      select: { id: true },
    });
    expect(passwords.hash).toHaveBeenCalledWith('a long secure test password');
    expect(transaction.emailVerificationChallenge.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email,
          tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/),
          // The link carries the password chosen with this request.
          passwordHash: '$argon2id$test-hash',
          expiresAt: expect.any(Date),
        }),
      }),
    );
    // Earlier links stay usable until one is used.
    expect(transaction.emailVerificationChallenge.deleteMany).not.toHaveBeenCalled();
    const stored = vi.mocked(transaction.emailVerificationChallenge.create)
      .mock.calls[0][0].data;
    const sentToken = vi.mocked(emailService.sendVerification).mock.calls[0][1];
    expect(stored.tokenHash).toBe(
      createHash('sha256').update(sentToken, 'utf8').digest('hex'),
    );
    expect(emailService.sendVerification).toHaveBeenCalledWith(
      email,
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    );
  });

  it('removes an undeliverable challenge and surfaces an explicit error', async () => {
    const { emailService, prisma, service } = createService();
    vi.mocked(emailService.sendVerification).mockRejectedValue(
      new ServiceUnavailableException('Email verification is unavailable.'),
    );

    await expect(
      service.register(email, 'a long secure test password', '127.0.0.1'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.emailVerificationChallenge.deleteMany).toHaveBeenCalledWith({
      where: { id: challenge.id },
    });
  });

  it('does not replace credentials on an existing active account', async () => {
    const { service, transaction } = createService();
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: UserAccountStatus.ACTIVE,
      emailVerifiedAt: null,
    } as never);

    await service.register(email, 'a long secure test password', '127.0.0.1');

    expect(transaction.userAccount.create).not.toHaveBeenCalled();
    expect(transaction.userAccount.update).not.toHaveBeenCalled();
    expect(transaction.emailVerificationChallenge.create).toHaveBeenCalled();
  });

  it('does not send registration links to already verified or inactive accounts', async () => {
    const { emailService, service, transaction } = createService();
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: UserAccountStatus.ACTIVE,
      emailVerifiedAt: new Date(),
    } as never);

    await service.register(email, 'a long secure test password', '127.0.0.1');

    expect(transaction.emailVerificationChallenge.create).not.toHaveBeenCalled();
    expect(emailService.sendVerification).not.toHaveBeenCalled();
  });

  it('does not send registration links to suspended accounts', async () => {
    const { emailService, service, transaction } = createService();
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: UserAccountStatus.SUSPENDED,
      emailVerifiedAt: null,
    } as never);

    await service.register(email, 'a long secure test password', '127.0.0.1');

    expect(transaction.emailVerificationChallenge.create).not.toHaveBeenCalled();
    expect(emailService.sendVerification).not.toHaveBeenCalled();
  });

  it('activates and verifies a pending account when its token is consumed', async () => {
    const { audit, rateLimit, service, transaction } = createService();
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    } as never);

    await service.completeRegistration('A'.repeat(43), '127.0.0.1');

    expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
      'registration-complete',
      [
        { value: 'network:127.0.0.1', limit: 10 },
        {
          value: `token:${createHash('sha256')
            .update('A'.repeat(43))
            .digest('hex')}`,
          limit: 5,
        },
      ],
      3600,
    );
    expect(transaction.emailVerificationChallenge.updateMany).toHaveBeenCalled();
    expect(transaction.userAccount.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: {
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: expect.any(Date),
        // The password chosen with the link that was used.
        passwordHash: '$argon2id$link-hash',
      },
    });
    // Using one link consumes the account's other pending links.
    expect(transaction.emailVerificationChallenge.updateMany).toHaveBeenCalledWith({
      where: { email, consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(
      {
        eventType: 'authentication.registration.completed',
        targetType: 'user_account',
        targetId: '11111111-1111-4111-8111-111111111111',
      },
      transaction,
    );
  });

  it('keeps the account password for links issued before passwords were kept per link', async () => {
    const { prisma, service, transaction } = createService();
    vi.mocked(prisma.emailVerificationChallenge.findUnique).mockResolvedValue({
      ...challenge,
      passwordHash: null,
    } as never);
    vi.mocked(transaction.userAccount.findUnique).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    } as never);

    await service.completeRegistration('A'.repeat(43), '127.0.0.1');

    expect(transaction.userAccount.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: { status: UserAccountStatus.ACTIVE, emailVerifiedAt: expect.any(Date) },
    });
  });

  it.each([
    ['expired', { expiresAt: new Date(Date.now() - 1) }],
    ['used', { consumedAt: new Date() }],
  ])('reports an %s link as invalid without changing anything', async (_label, overrides) => {
    const { prisma, service, transaction } = createService();
    vi.mocked(prisma.emailVerificationChallenge.findUnique).mockResolvedValue({
      ...challenge,
      ...overrides,
    } as never);

    await expect(service.completeRegistration('A'.repeat(43), '127.0.0.1')).rejects.toThrow(
      'This link is invalid, has expired or has already been used.',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(transaction.userAccount.update).not.toHaveBeenCalled();
  });

  it('reports an unknown link as invalid', async () => {
    const { prisma, service } = createService();
    vi.mocked(prisma.emailVerificationChallenge.findUnique).mockResolvedValue(null as never);
    await expect(service.completeRegistration('A'.repeat(43), '127.0.0.1')).rejects.toThrow(
      'This link is invalid, has expired or has already been used.',
    );
  });

  describe('resendForUnverifiedSignIn (DEC-095)', () => {
    const account = { email, passwordHash: '$argon2id$account-hash' };

    it('sends a fresh link carrying the account password, rate-limited per email', async () => {
      const { emailService, prisma, rateLimit, service } = createService();
      const create = vi.fn().mockResolvedValue({ id: challenge.id });
      (prisma.emailVerificationChallenge as unknown as { create: typeof create }).create = create;

      await expect(service.resendForUnverifiedSignIn(account)).resolves.toBe(true);
      expect(rateLimit.assertAllowed).toHaveBeenCalledWith(
        'verification-resend',
        [{ value: `email:${email}`, limit: 3 }],
        3600,
      );
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ email, passwordHash: '$argon2id$account-hash' }) }),
      );
      expect(emailService.sendVerification).toHaveBeenCalledWith(email, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
    });

    it('reports false when rate-limited or email is unavailable', async () => {
      const limited = createService();
      vi.mocked(limited.rateLimit.assertAllowed).mockRejectedValue(
        new HttpException('Too many', HttpStatus.TOO_MANY_REQUESTS),
      );
      await expect(limited.service.resendForUnverifiedSignIn(account)).resolves.toBe(false);

      const undeliverable = createService();
      (undeliverable.prisma.emailVerificationChallenge as unknown as { create: unknown }).create = vi
        .fn()
        .mockResolvedValue({ id: challenge.id });
      vi.mocked(undeliverable.emailService.sendVerification).mockRejectedValue(
        new ServiceUnavailableException('unavailable'),
      );
      await expect(undeliverable.service.resendForUnverifiedSignIn(account)).resolves.toBe(false);
      expect(undeliverable.prisma.emailVerificationChallenge.deleteMany).toHaveBeenCalledWith({
        where: { id: challenge.id },
      });
    });
  });
});
