import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;

export function encodeBase32(value: Buffer): string {
  let bits = 0;
  let buffer = 0;
  let output = '';

  for (const byte of value) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(value: string): Buffer {
  const normalized = value.toUpperCase().replace(/=+$/, '');
  if (!/^[A-Z2-7]+$/.test(normalized)) {
    throw new RangeError('Authenticator secret is invalid.');
  }

  let bits = 0;
  let buffer = 0;
  const output: number[] = [];
  for (const character of normalized) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpCode(
  secret: Buffer,
  timeStep: number,
  digits = 6,
): string {
  if (
    !Number.isSafeInteger(timeStep) ||
    timeStep < 0 ||
    !Number.isSafeInteger(digits) ||
    digits < 6 ||
    digits > 8
  ) {
    throw new RangeError('Authenticator code parameters are invalid.');
  }

  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(timeStep));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function verifyTotpCode(
  base32Secret: string,
  code: string,
  now: Date,
  lastAcceptedTimeStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code) || Number.isNaN(now.getTime())) {
    return null;
  }

  const secret = decodeBase32(base32Secret);
  const currentStep = Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS);
  let matchedStep: number | null = null;
  const supplied = Buffer.from(code, 'ascii');

  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step < 0 || (lastAcceptedTimeStep !== null && step <= lastAcceptedTimeStep)) {
      continue;
    }
    const expected = Buffer.from(generateTotpCode(secret, step), 'ascii');
    if (timingSafeEqual(expected, supplied)) {
      matchedStep = step;
    }
  }
  return matchedStep;
}
