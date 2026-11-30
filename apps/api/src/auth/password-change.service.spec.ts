import {
  BadRequestException,
  ConflictException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { PasswordChangeService } from './password-change.service';
import { SecurityNotificationService } from './security-notification.service';
import { VerificationEmailService } from './verification-email.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const currentSessionId = '22222222-2222-4222-8222-222222222222';
const account = {
  id: accountId,
  email: 'person@example.test',
  passwordHash: '$argon2id$old',
  status: UserAccountStatus.ACTIVE,
  emailVerifiedAt: new Date(),
};

function createHarness() {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    userAccount: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    passwordRecoveryChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    emailChangeChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    mfaLoginChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    userSession: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
  };
  const prisma = {
    userAccount: { findUnique: vi.fn().mockResolvedValue(account) },
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const rateLimit = { assertAllowed: vi.fn().mockResolvedValue(undefined) };
  const passwords = {
    verify: vi.fn().mockResolvedValue(true),
    hash: vi.fn().mockResolvedValue('$argon2id$new'),
  };
  const breaches = { assertNotBreached: vi.fn().mockResolvedValue(undefined) };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  const service = new PasswordChangeService(
    prisma,
    rateLimit as never,
    passwords as never,
    breaches as never,
    audit as never,
    notifications as never,
  );
  return { audit, breaches, notifications, passwords, prisma, rateLimit, service, transaction };
}

const change = (h: ReturnType<typeof createHarness>, current = 'the current long password', next = 'a brand new long password') =>
  h.service.changePassword(accountId, currentSessionId, current, next, '127.0.0.1');

describe('PasswordChangeService', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => {
    h = createHarness();
  });

  it('changes the password, keeps this session and signs out the others', async () => {
    await expect(change(h)).resolves.toEqual({ otherSessionsSignedOut: 2 });
    expect(h.rateLimit.assertAllowed).toHaveBeenCalledWith(
      'password-change',
      [
        { value: `account:${accountId}`, limit: 5 },
        { value: 'network:127.0.0.1', limit: 10 },
      ],
      3600,
    );
    expect(h.breaches.assertNotBreached).toHaveBeenCalledWith('a brand new long password');
    // Only if the password is still the one just verified.
    expect(h.transaction.userAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: accountId, passwordHash: '$argon2id$old' }),
        data: { passwordHash: '$argon2id$new', credentialVersion: { increment: 1 } },
      }),
    );
    expect(h.transaction.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, revokedAt: null, id: { not: currentSessionId } },
      data: { revokedAt: expect.any(Date) },
    });
    for (const table of ['passwordRecoveryChallenge', 'emailChangeChallenge', 'mfaLoginChallenge'] as const) {
      expect(h.transaction[table].updateMany).toHaveBeenCalled();
    }
    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'authentication.password.changed', metadata: { otherSessionsSignedOut: 2 } }),
      h.transaction,
    );
    expect(h.notifications.notify).toHaveBeenCalledWith('person@example.test', 'password-changed');
  });

  it('refuses a wrong current password without changing anything', async () => {
    h.passwords.verify.mockResolvedValue(false);
    await expect(change(h)).rejects.toThrow(new UnauthorizedException('The current password is not correct.'));
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.notifications.notify).not.toHaveBeenCalled();
  });

  it('refuses the same password', async () => {
    await expect(change(h, 'the same long password', 'the same long password')).rejects.toMatchObject({
      response: { code: 'PASSWORD_UNCHANGED' },
    });
  });

  it('refuses a breached password', async () => {
    h.breaches.assertNotBreached.mockRejectedValue(new BadRequestException({ code: 'PASSWORD_BREACHED' }));
    await expect(change(h)).rejects.toBeInstanceOf(BadRequestException);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('reports a concurrent change as a conflict', async () => {
    h.transaction.userAccount.updateMany.mockResolvedValue({ count: 0 });
    await expect(change(h)).rejects.toBeInstanceOf(ConflictException);
    expect(h.notifications.notify).not.toHaveBeenCalled();
  });
});

describe('SecurityNotificationService (DEC-099)', () => {
  it('never fails the change when a notice cannot be sent', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const email = {
      sendSecurityNotice: vi.fn().mockRejectedValue(new ServiceUnavailableException('down')),
    };
    const notices = new SecurityNotificationService(email as unknown as VerificationEmailService);
    await expect(notices.notify('person@example.test', 'password-changed')).resolves.toBeUndefined();
    expect(email.sendSecurityNotice).toHaveBeenCalledWith(
      'person@example.test',
      'Your Church ERP password was changed',
      [expect.stringContaining('other signed-in devices were signed out')],
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('auth.security_notice.not_sent'));
  });

  it('names the new address when the email changes', async () => {
    const email = { sendSecurityNotice: vi.fn().mockResolvedValue(undefined) };
    await new SecurityNotificationService(email as unknown as VerificationEmailService).notify(
      'old@example.test',
      'email-changed',
      'new@example.test',
    );
    expect(email.sendSecurityNotice.mock.calls[0][2][0]).toContain('new@example.test');
  });
});
