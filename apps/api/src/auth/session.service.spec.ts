import { UserAccountStatus } from '@prisma/client';
import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { SessionService } from './session.service';

const now = new Date('2026-11-08T10:00:00.000Z');
const account = {
  id: '11111111-1111-4111-8111-111111111111',
  status: UserAccountStatus.ACTIVE,
  emailVerifiedAt: now,
};

function createService() {
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(account),
    },
    userSession: {
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: '22222222-2222-4222-8222-222222222222',
          idleExpiresAt: data.idleExpiresAt,
          absoluteExpiresAt: data.absoluteExpiresAt,
        }),
      ),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  } as unknown as PrismaService;

  return {
    prisma,
    service: new SessionService(prisma),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SessionService', () => {
  it('creates an opaque token and stores only its SHA-256 digest', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { prisma, service } = createService();
    const created = await service.createSession(account.id, {
      idleTimeoutSeconds: 1800,
      absoluteLifetimeSeconds: 604800,
    });

    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.idleExpiresAt).toEqual(new Date(now.getTime() + 1800_000));
    expect(created.absoluteExpiresAt).toEqual(
      new Date(now.getTime() + 604800_000),
    );
    const createCall = vi.mocked(prisma.userSession.create).mock.calls[0][0];
    expect(createCall.data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(createCall.data.tokenHash).not.toBe(created.token);
    expect(createCall.data.idleTimeoutSeconds).toBe(1800);
  });

  it('refuses to create sessions for inactive accounts', async () => {
    const { prisma, service } = createService();
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      ...account,
      status: UserAccountStatus.SUSPENDED,
    } as never);

    await expect(
      service.createSession(account.id, {
        idleTimeoutSeconds: 1800,
        absoluteLifetimeSeconds: 604800,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('refuses to create sessions for unverified accounts', async () => {
    const { prisma, service } = createService();
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      ...account,
      emailVerifiedAt: null,
    } as never);

    await expect(
      service.createSession(account.id, {
        idleTimeoutSeconds: 1800,
        absoluteLifetimeSeconds: 604800,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('rejects invalid lifetime policies', async () => {
    const { prisma, service } = createService();

    await expect(
      service.createSession(account.id, {
        idleTimeoutSeconds: 3600,
        absoluteLifetimeSeconds: 1800,
      }),
    ).rejects.toThrow('Session lifetime policy is invalid.');
    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
  });

  it('renews idle expiry without extending the absolute lifetime', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { prisma, service } = createService();
    const token = 'A'.repeat(43);
    const absoluteExpiresAt = new Date(now.getTime() + 45_000);
    vi.mocked(prisma.userSession.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      userAccountId: account.id,
      idleTimeoutSeconds: 60,
      idleExpiresAt: new Date(now.getTime() + 30_000),
      absoluteExpiresAt,
      revokedAt: null,
      userAccount: account,
    } as never);

    const active = await service.getActiveSession(token);

    expect(active?.idleExpiresAt).toEqual(absoluteExpiresAt);
    expect(active?.absoluteExpiresAt).toEqual(absoluteExpiresAt);
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          idleExpiresAt: absoluteExpiresAt,
          lastUsedAt: now,
        }),
      }),
    );
  });

  it('revokes an existing session if the account is not verified', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { prisma, service } = createService();
    vi.mocked(prisma.userSession.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      userAccountId: account.id,
      idleTimeoutSeconds: 60,
      idleExpiresAt: new Date(now.getTime() + 30_000),
      absoluteExpiresAt: new Date(now.getTime() + 60_000),
      revokedAt: null,
      userAccount: {
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: null,
      },
    } as never);

    await expect(service.getActiveSession('A'.repeat(43))).resolves.toBeNull();
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      {
        where: {
          id: '22222222-2222-4222-8222-222222222222',
          revokedAt: null,
        },
        data: { revokedAt: now },
      },
    );
  });

  it('rejects malformed, revoked, and expired session tokens', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { prisma, service } = createService();

    await expect(service.getActiveSession('bad-token')).resolves.toBeNull();
    expect(prisma.userSession.findUnique).not.toHaveBeenCalled();

    vi.mocked(prisma.userSession.findUnique).mockResolvedValue({
      id: '22222222-2222-4222-8222-222222222222',
      userAccountId: account.id,
      idleTimeoutSeconds: 60,
      idleExpiresAt: new Date(now.getTime() - 1),
      absoluteExpiresAt: new Date(now.getTime() + 60_000),
      revokedAt: null,
      userAccount: account,
    } as never);

    await expect(service.getActiveSession('A'.repeat(43))).resolves.toBeNull();
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: {
        id: '22222222-2222-4222-8222-222222222222',
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
  });

  it('revokes one session and all active sessions for an account', async () => {
    const { prisma, service } = createService();

    await expect(service.revokeSession('A'.repeat(43))).resolves.toBe(true);
    vi.mocked(prisma.userSession.updateMany).mockResolvedValueOnce({
      count: 3,
    });
    await expect(service.revokeAllSessions(account.id)).resolves.toBe(3);
    expect(prisma.userSession.updateMany).toHaveBeenLastCalledWith({
      where: { userAccountId: account.id, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
