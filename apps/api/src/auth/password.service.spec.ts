import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('uses an Argon2id hash and verifies passwords without truncation', async () => {
    const password = '  A long passphrase with spaces  ';
    const passwordHash = await service.hash(password);

    expect(passwordHash).toMatch(/^\$argon2id\$/);
    await expect(service.verify(passwordHash, password)).resolves.toBe(true);
    await expect(service.verify(passwordHash, `${password}!`)).resolves.toBe(
      false,
    );
  });

  it('rejects passwords outside the documented length range', async () => {
    await expect(service.hash('too short')).rejects.toThrow(RangeError);
    await expect(service.hash('a'.repeat(257))).rejects.toThrow(RangeError);
  });
});
