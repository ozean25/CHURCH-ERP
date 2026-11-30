import { UserAccountStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { MfaManagementService } from './mfa-management.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

function harness() {
  const transaction = {
    mfaRecoveryCode: {
      deleteMany: vi.fn().mockResolvedValue({ count: 10 }),
      createMany: vi.fn().mockResolvedValue({ count: 10 }),
    },
    mfaCredential: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    mfaLoginChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    userAccount: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    userSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const assignmentLookup = { organizationAssignment: { findFirst: vi.fn().mockResolvedValue(null) } };
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue({
        email: 'person@example.test',
        passwordHash: '$argon2id$x',
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      }),
    },
    withUserAccount: vi.fn((_id: string, operation) => operation(assignmentLookup)),
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const passwords = { verify: vi.fn().mockResolvedValue(true) };
  const mfa = {
    lockAccountFor: vi.fn().mockResolvedValue(undefined),
    consumeSecondFactor: vi.fn().mockResolvedValue({ enabled: true, factor: 'totp' }),
    createRecoveryCodeSet: vi.fn().mockReturnValue({ codes: ['A-B'], digests: ['d1'] }),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  const rateLimit = { assertAllowed: vi.fn().mockResolvedValue(undefined) };
  const service = new MfaManagementService(
    prisma,
    rateLimit as never,
    passwords as never,
    mfa as never,
    audit as never,
    notifications as never,
  );
  return { assignmentLookup, audit, mfa, notifications, passwords, prisma, rateLimit, service, transaction };
}

describe('MfaManagementService', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => {
    h = harness();
  });

  it('replaces recovery codes with an authenticator code only, then notifies', async () => {
    await expect(h.service.regenerateRecoveryCodes(accountId, 'pw', '123456', '127.0.0.1')).resolves.toEqual({
      recoveryCodes: ['A-B'],
    });
    expect(h.mfa.consumeSecondFactor).toHaveBeenCalledWith(expect.anything(), accountId, '123456', expect.any(Date), {
      allowRecoveryCode: false,
    });
    expect(h.transaction.mfaRecoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userAccountId: accountId } });
    expect(h.transaction.mfaRecoveryCode.createMany).toHaveBeenCalledWith({
      data: [{ userAccountId: accountId, codeHash: 'd1' }],
    });
    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'authentication.mfa.recovery_codes_regenerated' }),
      h.transaction,
    );
    expect(h.notifications.notify).toHaveBeenCalledWith('person@example.test', 'recovery-codes-regenerated');
  });

  it('turns off with an authenticator or recovery code, keeping this device', async () => {
    await h.service.disable(accountId, sessionId, 'pw', 'AAAA-BBBB', '127.0.0.1');
    expect(h.mfa.consumeSecondFactor).toHaveBeenCalledWith(expect.anything(), accountId, 'AAAA-BBBB', expect.any(Date), {
      allowRecoveryCode: true,
    });
    expect(h.transaction.mfaCredential.deleteMany).toHaveBeenCalledWith({ where: { userAccountId: accountId } });
    expect(h.transaction.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, revokedAt: null, id: { not: sessionId } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(h.notifications.notify).toHaveBeenCalledWith('person@example.test', 'mfa-disabled');
  });

  it('refuses when a role requires MFA (DEC-100)', async () => {
    h.assignmentLookup.organizationAssignment.findFirst.mockResolvedValue({ id: 'a' });
    await expect(h.service.disable(accountId, sessionId, 'pw', '123456', '127.0.0.1')).rejects.toMatchObject({
      response: { code: 'MFA_REQUIRED_BY_ROLE' },
    });
    expect(h.assignmentLookup.organizationAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userAccountId: accountId,
          revokedAt: null,
          role: { in: ['ORGANIZATION_ADMINISTRATOR', 'PASTOR_CHURCH_LEADER'] },
        }),
      }),
    );
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('distinguishes a wrong password from a wrong code', async () => {
    h.passwords.verify.mockResolvedValue(false);
    await expect(h.service.disable(accountId, sessionId, 'bad', '123456', '127.0.0.1')).rejects.toMatchObject({
      response: { code: 'INVALID_PASSWORD' },
    });

    const other = harness();
    other.mfa.consumeSecondFactor.mockResolvedValue({ enabled: true, factor: null });
    await expect(other.service.regenerateRecoveryCodes(accountId, 'pw', '000000', '127.0.0.1')).rejects.toMatchObject({
      response: { code: 'INVALID_MFA_CODE' },
    });
    expect(other.transaction.mfaRecoveryCode.deleteMany).not.toHaveBeenCalled();
    expect(other.notifications.notify).not.toHaveBeenCalled();
  });

  it('reports when two-step verification is not on', async () => {
    h.mfa.consumeSecondFactor.mockResolvedValue({ enabled: false, factor: null });
    await expect(h.service.regenerateRecoveryCodes(accountId, 'pw', '123456', '127.0.0.1')).rejects.toMatchObject({
      response: { code: 'MFA_NOT_ENABLED' },
    });
  });

  it('notifies when setup completes', async () => {
    await h.service.notifyEnabled(accountId);
    expect(h.notifications.notify).toHaveBeenCalledWith('person@example.test', 'mfa-enabled');
  });
});
