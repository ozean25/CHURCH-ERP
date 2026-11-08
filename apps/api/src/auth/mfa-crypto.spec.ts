import { describe, expect, it } from 'vitest';
import {
  decodeBase32,
  encodeBase32,
  generateTotpCode,
  verifyTotpCode,
} from './mfa-crypto';

describe('MFA authenticator primitives', () => {
  it('round-trips base32 secrets', () => {
    const secret = Buffer.from('12345678901234567890', 'ascii');
    expect(decodeBase32(encodeBase32(secret))).toEqual(secret);
  });

  it('matches RFC 6238 SHA-1 test vectors', () => {
    const secret = Buffer.from('12345678901234567890', 'ascii');
    expect(generateTotpCode(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(
      generateTotpCode(secret, Math.floor(1_111_111_109 / 30), 8),
    ).toBe('07081804');
    expect(
      generateTotpCode(secret, Math.floor(1_234_567_890 / 30), 8),
    ).toBe('89005924');
  });

  it('accepts a bounded time window and rejects already-used steps', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const now = new Date(1_700_000_000_000);
    const currentStep = Math.floor(now.getTime() / 1000 / 30);
    const currentCode = generateTotpCode(
      decodeBase32(secret),
      currentStep,
    );
    expect(verifyTotpCode(secret, currentCode, now, null)).toBe(currentStep);
    expect(
      verifyTotpCode(secret, currentCode, now, currentStep),
    ).toBeNull();
    expect(verifyTotpCode(secret, '12345', now, null)).toBeNull();
  });
});
