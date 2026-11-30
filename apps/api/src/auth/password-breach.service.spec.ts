import { BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PasswordBreachService } from './password-breach.service';

const password = 'correct horse battery staple';
const digest = createHash('sha1').update(password).digest('hex').toUpperCase();
const prefix = digest.slice(0, 5);
const suffix = digest.slice(5);

function service(setting?: string) {
  return new PasswordBreachService(new ConfigService(setting ? { PASSWORD_BREACH_CHECK: setting } : {}));
}

function respondWith(body: string, status = 200) {
  // A fresh Response per call: a body can be read only once.
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body, { status }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PasswordBreachService (DEC-098)', () => {
  it('sends only the first five characters of the SHA-1 digest, with padding requested', async () => {
    const fetch = respondWith('0000000000000000000000000000000000A:3\r\n');
    await service().isBreached(password);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${prefix}`);
    expect(String(url)).not.toContain(suffix);
    expect((init?.headers as Record<string, string>)['Add-Padding']).toBe('true');
  });

  it('refuses a password whose suffix appears with a count', async () => {
    respondWith(`AAAAA:1\r\n${suffix}:3861493\r\nBBBBB:2`);
    await expect(service().assertNotBreached(password)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service().assertNotBreached(password)).rejects.toMatchObject({
      response: { code: 'PASSWORD_BREACHED' },
    });
  });

  it('ignores padding entries, which have a count of 0', async () => {
    respondWith(`${suffix}:0\r\nAAAAA:4`);
    await expect(service().isBreached(password)).resolves.toBe(false);
  });

  it('accepts the password (and logs) when the service cannot be reached', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'));
    await expect(service().assertNotBreached(password)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('auth.password_breach_check.unavailable'));
    expect(String(warn.mock.calls[0][0])).not.toContain(password);
  });

  it('accepts the password on an error status', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    respondWith('', 503);
    await expect(service().isBreached(password)).resolves.toBe(false);
  });

  it('makes no request when disabled', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await expect(service('disabled').isBreached(password)).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
