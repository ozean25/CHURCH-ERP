import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CsrfGuard, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from './csrf.guard';
import { CsrfService } from './csrf.service';
import { SESSION_COOKIE_NAME } from './session-auth.guard';

const sessionToken = 'A'.repeat(43);
const csrfToken = 'B'.repeat(43);
const origin = 'http://localhost:3000';

function createGuard(overrides: {
  cookie?: string;
  csrfHeader?: string;
  origin?: string;
} = {}) {
  const request = {
    headers: {
      cookie:
        overrides.cookie ??
        `${SESSION_COOKIE_NAME}=${sessionToken}; ${CSRF_COOKIE_NAME}=${csrfToken}`,
    },
    header: (name: string) =>
      name === CSRF_HEADER_NAME
        ? (overrides.csrfHeader ?? csrfToken)
        : name === 'origin'
          ? (overrides.origin ?? origin)
          : undefined,
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  };
  const csrf = {
    matches: vi.fn().mockReturnValue(true),
  } as unknown as CsrfService;
  const config = {
    get: vi.fn().mockReturnValue('http://localhost:3000,https://church.example'),
  } as unknown as ConfigService;

  return {
    context: context as never,
    csrf,
    guard: new CsrfGuard(csrf, config),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CsrfGuard', () => {
  it('requires matching cookie/header tokens signed for the active session', () => {
    const { context, csrf, guard } = createGuard();
    expect(guard.canActivate(context)).toBe(true);
    expect(csrf.matches).toHaveBeenCalledWith(sessionToken, csrfToken);
  });

  it('rejects a missing, cross-site, mismatched, or forged token', () => {
    const cases = [
      { cookie: '' },
      { origin: 'https://attacker.example' },
      { csrfHeader: 'C'.repeat(43) },
      { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    ];

    for (const overrides of cases) {
      const { context, guard } = createGuard(overrides);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    }

    const forged = createGuard();
    vi.mocked(forged.csrf.matches).mockReturnValue(false);
    expect(() => forged.guard.canActivate(forged.context)).toThrow(
      ForbiddenException,
    );
  });
});
