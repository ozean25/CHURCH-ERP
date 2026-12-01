import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService } from './audit.service';
import { AuthenticationService } from './authentication.service';
import { CsrfService } from './csrf.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { RegistrationService } from './registration.service';
import { SessionService } from './session.service';

const account = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'person@example.test',
  passwordHash: '$argon2id$test',
  status: UserAccountStatus.ACTIVE,
  emailVerifiedAt: new Date('2026-11-08T10:00:00Z'),
  credentialVersion: 0,
};
const createdSession = {
  id: '22222222-2222-4222-8222-222222222222',
  token: 'A'.repeat(43),
  idleExpiresAt: new Date('2026-11-08T10:30:00Z'),
  absoluteExpiresAt: new Date('2026-11-15T10:00:00Z'),
};

function createService() {
  const assignmentLookup = {
    organizationAssignment: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const prisma = {
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(account),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    withUserAccount: vi.fn((_id: string, operation) => operation(assignmentLookup)),
  } as unknown as PrismaService;
  const rateLimit = {
    assertFailuresBelow: vi.fn().mockResolvedValue(undefined),
    recordFailure: vi.fn().mockResolvedValue(undefined),
    getLoginBackoffMilliseconds: vi.fn().mockResolvedValue(0),
    recordLoginFailure: vi.fn().mockResolvedValue(undefined),
    clearLoginFailures: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRateLimitService;
  const passwords = {
    verifyAccountPassword: vi.fn().mockResolvedValue(true),
  } as unknown as PasswordService;
  const sessions = {
    createSession: vi.fn().mockResolvedValue(createdSession),
    revokeSession: vi.fn().mockResolvedValue(true),
  } as unknown as SessionService;
  const csrf = {
    assertConfigured: vi.fn(),
  } as unknown as CsrfService;
  const mfa = {
    isEnabled: vi.fn().mockResolvedValue(false),
    createLoginChallenge: vi.fn(),
    completeLoginChallenge: vi.fn(),
  } as unknown as MfaService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const registration = {
    resendForUnverifiedSignIn: vi.fn().mockResolvedValue(true),
  } as unknown as RegistrationService;

  return {
    assignmentLookup,
    audit,
    registration,
    mfa,
    passwords,
    prisma,
    rateLimit,
    service: new AuthenticationService(
      prisma,
      rateLimit,
      passwords,
      sessions,
      csrf,
      mfa,
      audit,
      registration,
    ),
    sessions,
  };
}

describe('AuthenticationService', () => {
  it('rate-limits and creates sessions for active accounts', async () => {
    const { audit, prisma, rateLimit, service, sessions } = createService();
    await expect(
      service.login(' Person@Example.Test ', 'a long password', '127.0.0.1', 'Chrome on Windows'),
    ).resolves.toEqual(createdSession);

    // DEC-097: the network limit counts failures only.
    expect(rateLimit.assertFailuresBelow).toHaveBeenCalledWith(
      'login-failure',
      'network:127.0.0.1',
      30,
      3600,
    );
    expect(rateLimit.recordFailure).not.toHaveBeenCalled();
    expect(rateLimit.getLoginBackoffMilliseconds).toHaveBeenCalledWith(
      account.email,
    );
    expect(rateLimit.clearLoginFailures).toHaveBeenCalledWith(account.email);
    // No organization role: the member session length (DEC-105).
    expect(sessions.createSession).toHaveBeenCalledWith(
      account.id,
      { idleTimeoutSeconds: 1800, absoluteLifetimeSeconds: 604800 },
      'Chrome on Windows',
    );
    expect(prisma.userAccount.updateMany).toHaveBeenCalledWith({
      where: {
        id: account.id,
        email: account.email,
        passwordHash: account.passwordHash,
        credentialVersion: account.credentialVersion,
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: { not: null },
      },
      data: { lastAuthenticatedAt: expect.any(Date) },
    });

    expect(audit.record).toHaveBeenCalledWith({
      eventType: 'authentication.login.succeeded',
      actorAccountId: account.id,
      targetType: 'user_account',
      targetId: account.id,
    });
  });

  it('gives an administrator the shortest session (DEC-105)', async () => {
    const { assignmentLookup, service, sessions } = createService();
    assignmentLookup.organizationAssignment.findMany.mockResolvedValue([
      { role: 'MEMBERSHIP_SECRETARY' },
      { role: 'ORGANIZATION_ADMINISTRATOR' },
    ]);
    await service.login(account.email, 'correct long password', '127.0.0.1');
    expect(assignmentLookup.organizationAssignment.findMany).toHaveBeenCalledWith({
      where: { userAccountId: account.id, revokedAt: null },
      select: { role: true },
    });
    expect(sessions.createSession).toHaveBeenCalledWith(
      account.id,
      { idleTimeoutSeconds: 900, absoluteLifetimeSeconds: 28800 },
      null,
    );
  });

  it('tells someone with the correct password that the email is unverified and resends the link (DEC-095)', async () => {
    const { prisma, rateLimit, registration, service, sessions } = createService();
    const unverified = {
      ...account,
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    };
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue(unverified as never);

    const failure = await service
      .login(account.email, 'correct long password', '127.0.0.1')
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ForbiddenException);
    expect((failure as ForbiddenException).getResponse()).toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      verificationEmailSent: true,
    });
    expect(registration.resendForUnverifiedSignIn).toHaveBeenCalledWith(unverified);
    expect(sessions.createSession).not.toHaveBeenCalled();
    // Not a password failure: no backoff and no network failure recorded.
    expect(rateLimit.recordLoginFailure).not.toHaveBeenCalled();
    expect(rateLimit.recordFailure).not.toHaveBeenCalled();
  });

  it('reports when the fresh verification link could not be sent', async () => {
    const { prisma, registration, service } = createService();
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      ...account,
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    } as never);
    vi.mocked(registration.resendForUnverifiedSignIn).mockResolvedValue(false);
    const failure = await service
      .login(account.email, 'correct long password', '127.0.0.1')
      .catch((error: unknown) => error);
    expect((failure as ForbiddenException).getResponse()).toMatchObject({
      verificationEmailSent: false,
    });
  });

  it('does not create an authenticated session before MFA is completed', async () => {
    const { audit, mfa, service, sessions } = createService();
    const challenge = {
      mfaRequired: true as const,
      challengeToken: 'B'.repeat(43),
    };
    vi.mocked(mfa.isEnabled).mockResolvedValue(true);
    vi.mocked(mfa.createLoginChallenge).mockResolvedValue(challenge);

    await expect(
      service.login(account.email, 'correct long password', '127.0.0.1'),
    ).resolves.toEqual(challenge);
    expect(sessions.createSession).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'authentication.login.succeeded',
      }),
    );
  });

  it('returns the same authentication failure for unknown, inactive, unverified-with-wrong-password, or invalid credentials', async () => {
    const { audit, passwords, prisma, rateLimit, registration, service, sessions } =
      createService();
    vi.mocked(passwords.verifyAccountPassword).mockResolvedValue(false);
    await expect(
      service.login(account.email, 'wrong password', '127.0.0.1'),
    ).rejects.toThrow(UnauthorizedException);
    expect(sessions.createSession).not.toHaveBeenCalled();

    // An unverified account with a wrong password reveals nothing.
    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      ...account,
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    } as never);
    vi.mocked(passwords.verifyAccountPassword).mockResolvedValue(false);
    await expect(
      service.login(account.email, 'correct long password', '127.0.0.1'),
    ).rejects.toThrow('Invalid email or password.');

    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue({
      ...account,
      status: UserAccountStatus.SUSPENDED,
    } as never);
    vi.mocked(passwords.verifyAccountPassword).mockResolvedValue(true);
    await expect(
      service.login(account.email, 'correct long password', '127.0.0.1'),
    ).rejects.toThrow('Invalid email or password.');

    vi.mocked(prisma.userAccount.findUnique).mockResolvedValue(null as never);
    vi.mocked(passwords.verifyAccountPassword).mockResolvedValue(false);
    await expect(
      service.login('missing@example.test', 'wrong password', '127.0.0.1'),
    ).rejects.toThrow('Invalid email or password.');
    expect(audit.record).toHaveBeenNthCalledWith(1, {
      eventType: 'authentication.login.failed',
      targetType: 'user_account',
      targetId: account.id,
    });
    expect(audit.record).toHaveBeenNthCalledWith(2, {
      eventType: 'authentication.login.failed',
      targetType: 'user_account',
      targetId: account.id,
    });
    expect(audit.record).toHaveBeenNthCalledWith(3, {
      eventType: 'authentication.login.failed',
      targetType: 'user_account',
      targetId: account.id,
    });
    expect(audit.record).toHaveBeenNthCalledWith(4, {
      eventType: 'authentication.login.failed',
      targetType: null,
      targetId: null,
    });
    expect(rateLimit.recordLoginFailure).toHaveBeenCalledTimes(4);
    expect(rateLimit.recordFailure).toHaveBeenCalledTimes(4);
    expect(rateLimit.recordFailure).toHaveBeenCalledWith('login-failure', 'network:127.0.0.1', 3600);
    expect(registration.resendForUnverifiedSignIn).not.toHaveBeenCalled();
  });

  it('revokes the new session if updating the account fails', async () => {
    const { prisma, service, sessions } = createService();
    vi.mocked(prisma.userAccount.updateMany).mockRejectedValue(
      new Error('database unavailable'),
    );

    await expect(
      service.login(account.email, 'correct long password', '127.0.0.1'),
    ).rejects.toThrow('database unavailable');
    expect(sessions.revokeSession).toHaveBeenCalledWith(createdSession.token);
  });

  it('rejects and revokes a login session if the password changed during sign-in', async () => {
    const { audit, prisma, service, sessions } = createService();
    vi.mocked(prisma.userAccount.updateMany).mockResolvedValue({
      count: 0,
    });

    await expect(
      service.login(account.email, 'previously valid password', '127.0.0.1'),
    ).rejects.toThrow('Invalid email or password.');
    expect(sessions.revokeSession).toHaveBeenCalledWith(createdSession.token);
    expect(audit.record).toHaveBeenCalledWith({
      eventType: 'authentication.login.failed',
      targetType: 'user_account',
      targetId: account.id,
    });
  });

  it('revokes the new session if the successful-login audit write fails', async () => {
    const { audit, service, sessions } = createService();
    vi.mocked(audit.record).mockRejectedValue(
      new Error('audit storage unavailable'),
    );

    await expect(
      service.login(account.email, 'correct long password', '127.0.0.1'),
    ).rejects.toThrow('audit storage unavailable');
    expect(sessions.revokeSession).toHaveBeenCalledWith(createdSession.token);
  });

  it('records logout only after revoking the session', async () => {
    const { audit, service, sessions } = createService();

    await service.logout(account.id, createdSession.token);

    expect(sessions.revokeSession).toHaveBeenCalledWith(createdSession.token);
    expect(audit.record).toHaveBeenCalledWith({
      eventType: 'authentication.logout.succeeded',
      actorAccountId: account.id,
      targetType: 'user_account',
      targetId: account.id,
    });
  });

  it('checks progressive delay before password verification', async () => {
    const { passwords, rateLimit, service } = createService();
    const order: string[] = [];
    vi.mocked(rateLimit.getLoginBackoffMilliseconds).mockImplementation(
      async () => {
        order.push('backoff');
        return 0;
      },
    );
    vi.mocked(passwords.verifyAccountPassword).mockImplementation(async () => {
      order.push('password');
      return true;
    });

    await service.login(account.email, 'correct long password', '127.0.0.1');

    expect(order).toEqual(['backoff', 'password']);
  });
});
