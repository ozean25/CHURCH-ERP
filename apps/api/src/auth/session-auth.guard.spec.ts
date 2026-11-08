import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from './session.service';
import {
  getCookieValue,
  SESSION_COOKIE_NAME,
  SessionAuthGuard,
} from './session-auth.guard';

const activeSession = {
  id: '22222222-2222-4222-8222-222222222222',
  userAccountId: '11111111-1111-4111-8111-111111111111',
  idleExpiresAt: new Date('2026-11-08T14:00:00Z'),
  absoluteExpiresAt: new Date('2026-11-09T14:00:00Z'),
};

function createContext(cookie?: string) {
  const request: { headers: { cookie?: string }; authenticatedSession?: unknown } =
    { headers: { cookie } };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  };
  const sessions = {
    getActiveSession: vi.fn().mockResolvedValue(activeSession),
  } as unknown as SessionService;

  return {
    context: context as never,
    guard: new SessionAuthGuard(sessions),
    request,
    sessions,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SessionAuthGuard', () => {
  it('reads named cookies without confusing similar cookie names', () => {
    expect(
      getCookieValue(
        `other=ignored; ${SESSION_COOKIE_NAME}=opaque%20value; next=ignored`,
        SESSION_COOKIE_NAME,
      ),
    ).toBe('opaque value');
    expect(
      getCookieValue('church_erp_session_extra=wrong', SESSION_COOKIE_NAME),
    ).toBeUndefined();
  });

  it('requires an active server-side session and attaches only its identity', async () => {
    const { context, guard, request, sessions } = createContext(
      `${SESSION_COOKIE_NAME}=opaque-token`,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(sessions.getActiveSession).toHaveBeenCalledWith('opaque-token');
    expect(request.authenticatedSession).toBe(activeSession);
  });

  it('rejects missing and revoked sessions', async () => {
    const missing = createContext();
    await expect(missing.guard.canActivate(missing.context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(missing.sessions.getActiveSession).not.toHaveBeenCalled();

    const revoked = createContext(`${SESSION_COOKIE_NAME}=opaque-token`);
    vi.mocked(revoked.sessions.getActiveSession).mockResolvedValue(null);
    await expect(revoked.guard.canActivate(revoked.context)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
