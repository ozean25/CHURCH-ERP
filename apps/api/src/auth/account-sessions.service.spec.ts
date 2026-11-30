import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AccountSessionsService } from './account-sessions.service';
import { describeDevice } from './device-label';

const accountId = '11111111-1111-4111-8111-111111111111';
const current = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';

function harness() {
  const prisma = {
    userSession: {
      findMany: vi.fn().mockResolvedValue([
        { id: other, deviceLabel: 'Safari on iPhone', createdAt: new Date('2026-11-29'), lastUsedAt: new Date('2026-12-01T10:00:00Z') },
        { id: current, deviceLabel: 'Chrome on Windows', createdAt: new Date('2026-11-30'), lastUsedAt: new Date('2026-12-01T09:00:00Z') },
      ]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  return { prisma, audit, service: new AccountSessionsService(prisma, audit as never) };
}

describe('AccountSessionsService', () => {
  it("lists only the account's active sessions, this device first", async () => {
    const h = harness();
    const items = await h.service.list(accountId, current);
    expect(items.map(({ id, current: isCurrent }) => [id, isCurrent])).toEqual([
      [current, true],
      [other, false],
    ]);
    expect(h.prisma.userSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userAccountId: accountId, revokedAt: null }),
      }),
    );
  });

  it('signs out one other session of the same account', async () => {
    const h = harness();
    await h.service.revoke(accountId, current, other);
    expect(h.prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: { id: other, userAccountId: accountId, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(h.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'authentication.session.revoked', metadata: { scope: 'one', count: 1 } }),
    );
  });

  it("cannot end another account's session or one that has ended", async () => {
    const h = harness();
    vi.mocked(h.prisma.userSession.updateMany).mockResolvedValue({ count: 0 });
    await expect(h.service.revoke(accountId, current, other)).rejects.toBeInstanceOf(NotFoundException);
    expect(h.audit.record).not.toHaveBeenCalled();
  });

  it('points to sign out for this device', async () => {
    const h = harness();
    await expect(h.service.revoke(accountId, current, current)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('signs out every other session and keeps this one', async () => {
    const h = harness();
    vi.mocked(h.prisma.userSession.updateMany).mockResolvedValue({ count: 3 });
    await expect(h.service.revokeOthers(accountId, current)).resolves.toBe(3);
    expect(h.prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: { userAccountId: accountId, revokedAt: null, id: { not: current } },
      data: { revokedAt: expect.any(Date) },
    });
  });
});

describe('describeDevice', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Chrome on Windows'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', 'Edge on Windows'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Safari on iPhone'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'Safari on macOS'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36', 'Samsung Internet on Android'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Linux'],
    ['curl/8.4.0', null],
    [undefined, null],
  ])('describes %s', (userAgent, expected) => {
    expect(describeDevice(userAgent)).toBe(expected);
  });
});
