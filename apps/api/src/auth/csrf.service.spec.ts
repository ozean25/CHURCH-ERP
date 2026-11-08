import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { CsrfService } from './csrf.service';

describe('CsrfService', () => {
  it('creates a session-bound token and validates it in constant time', () => {
    const config = {
      get: vi.fn().mockReturnValue('csrf-signing-secret-with-32-bytes-minimum'),
    } as unknown as ConfigService;
    const service = new CsrfService(config);
    const token = service.createToken('opaque-session-token');

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(service.matches('opaque-session-token', token)).toBe(true);
    expect(service.matches('another-session-token', token)).toBe(false);
    expect(service.matches('opaque-session-token', 'malformed')).toBe(false);
  });

  it('fails closed when the CSRF signing key is not configured', () => {
    const config = {
      get: vi.fn().mockReturnValue('short'),
    } as unknown as ConfigService;
    const service = new CsrfService(config);

    expect(() => service.createToken('opaque-session-token')).toThrow(
      'Authentication is temporarily unavailable.',
    );
  });
});
