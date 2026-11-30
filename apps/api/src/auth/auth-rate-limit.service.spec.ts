import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';

function createService(requestCount = 1, secret = 's'.repeat(32)) {
  const transaction = {
    $queryRaw: vi.fn().mockResolvedValue([{ request_count: requestCount }]),
    $executeRaw: vi.fn().mockResolvedValue(0),
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ request_count: requestCount }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn((operation) => operation(transaction)),
  } as unknown as PrismaService;
  const config = {
    get: vi.fn().mockReturnValue(secret),
  } as unknown as ConfigService;

  return {
    prisma,
    service: new AuthRateLimitService(prisma, config),
    transaction,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AuthRateLimitService', () => {
  it('stores only HMAC-derived bucket keys and prunes expired rows', async () => {
    const { prisma, service, transaction } = createService();
    await service.assertAllowed(
      'registration',
      [{ value: 'email:person@example.test', limit: 3 }],
      3600,
    );

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    const query = vi.mocked(transaction.$queryRaw).mock.calls[0];
    expect(JSON.stringify(query)).not.toContain('person@example.test');
  });

  it('rejects requests over the configured limit', async () => {
    const { service } = createService(4);
    await expect(
      service.assertAllowed(
        'registration',
        [{ value: 'email:person@example.test', limit: 3 }],
        3600,
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
  });

  it('fails closed when the HMAC secret is missing or too short', async () => {
    const { service, prisma } = createService(1, 'short');
    await expect(
      service.assertAllowed(
        'registration',
        [{ value: 'email:person@example.test', limit: 3 }],
        3600,
      ),
    ).rejects.toThrow('Authentication is temporarily unavailable.');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('uses escalating bounded delays and stores only HMAC login-failure keys', async () => {
    const { prisma, service, transaction } = createService(4);
    await expect(
      service.getLoginBackoffMilliseconds('person@example.test'),
    ).resolves.toBe(800);
    expect(JSON.stringify(vi.mocked(prisma.$queryRaw).mock.calls)).not.toContain(
      'person@example.test',
    );

    await service.recordLoginFailure('person@example.test');
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
    expect(JSON.stringify(vi.mocked(transaction.$queryRaw).mock.calls)).not.toContain(
      'person@example.test',
    );
    await service.clearLoginFailures('person@example.test');
    expect(prisma.$executeRaw).toHaveBeenCalledOnce();
  });

  it('caps login backoff and returns no delay for accounts without recent failures', async () => {
    const { prisma, service } = createService(0);
    await expect(
      service.getLoginBackoffMilliseconds('person@example.test'),
    ).resolves.toBe(0);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { request_count: 100 },
    ] as never);
    await expect(
      service.getLoginBackoffMilliseconds('person@example.test'),
    ).resolves.toBe(2000);
  });

  it('counts only recorded failures and refuses at the limit (DEC-097)', async () => {
    const below = createService(29);
    await expect(
      below.service.assertFailuresBelow('login-failure', 'network:127.0.0.1', 30, 3600),
    ).resolves.toBeUndefined();
    // The read ignores a window that has already ended.
    expect(String(vi.mocked(below.prisma.$queryRaw).mock.calls[0][0])).toContain('window_started_at');

    const atLimit = createService(30);
    await expect(
      atLimit.service.assertFailuresBelow('login-failure', 'network:127.0.0.1', 30, 3600),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    const none = createService();
    vi.mocked(none.prisma.$queryRaw).mockResolvedValue([] as never);
    await expect(none.service.getFailureCount('mfa-failure', 'account:a', 900)).resolves.toBe(0);
  });

  it('keeps the existing key derivation for login-failure email buckets', async () => {
    const { service, transaction } = createService();
    await service.recordLoginFailure('person@example.test');
    const values = vi.mocked(transaction.$queryRaw).mock.calls[0].slice(1);
    const { createHmac } = await import('node:crypto');
    expect(values[0]).toBe(
      createHmac('sha256', 's'.repeat(32)).update('login-failure:email:person@example.test').digest('hex'),
    );
  });
});
