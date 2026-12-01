import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { UserAccountStatus } from '@prisma/client';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService, AUTH_AUDIT_EVENT } from './audit.service';
import { CsrfService } from './csrf.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { PrismaService } from '../database/prisma.service';
import { RegistrationService } from './registration.service';
import { sessionPolicyFor } from './session-policy';
import { CreatedSession, SessionService } from './session.service';

const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 60 * 60;
/** Failed sign-ins allowed per network address per hour (DEC-097). */
const LOGIN_RATE_LIMIT_NETWORK = 30;

export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED';

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly csrf: CsrfService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    private readonly registration: RegistrationService,
  ) {}

  async login(
    email: string,
    password: string,
    networkAddress: string,
    deviceLabel: string | null = null,
  ): Promise<CreatedSession | { mfaRequired: true; challengeToken: string }> {
    this.csrf.assertConfigured();
    const normalizedEmail = email.trim().toLowerCase();
    await this.rateLimit.assertFailuresBelow(
      'login-failure',
      `network:${networkAddress}`,
      LOGIN_RATE_LIMIT_NETWORK,
      LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    );
    const backoffMilliseconds =
      await this.rateLimit.getLoginBackoffMilliseconds(normalizedEmail);
    if (backoffMilliseconds > 0) {
      await new Promise<void>((resolve) =>
        setTimeout(resolve, backoffMilliseconds),
      );
    }

    const account = await this.prisma.userAccount.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        emailVerifiedAt: true,
        credentialVersion: true,
      },
    });

    const passwordMatches = await this.passwords.verifyAccountPassword(
      account?.passwordHash,
      password,
    );

    // DEC-095: only someone who knows the password learns that the email is
    // unverified; they are sent a fresh verification link.
    if (
      account &&
      passwordMatches &&
      !account.emailVerifiedAt &&
      (account.status === UserAccountStatus.PENDING_VERIFICATION ||
        account.status === UserAccountStatus.ACTIVE)
    ) {
      const verificationEmailSent =
        await this.registration.resendForUnverifiedSignIn(account);
      throw new ForbiddenException({
        statusCode: 403,
        code: EMAIL_NOT_VERIFIED_CODE,
        message: 'Verify your email address before signing in.',
        verificationEmailSent,
      });
    }

    if (
      !account ||
      account.status !== UserAccountStatus.ACTIVE ||
      !account.emailVerifiedAt ||
      !passwordMatches
    ) {
      await this.rateLimit.recordLoginFailure(normalizedEmail);
      await this.rateLimit.recordFailure(
        'login-failure',
        `network:${networkAddress}`,
        LOGIN_RATE_LIMIT_WINDOW_SECONDS,
      );
      await this.audit.record({
        eventType: AUTH_AUDIT_EVENT.LOGIN_FAILED,
        targetType: account ? 'user_account' : null,
        targetId: account?.id ?? null,
      });
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (await this.mfa.isEnabled(account.id)) {
      return this.mfa.createLoginChallenge(
        account.id,
        account.credentialVersion,
      );
    }

    return this.createAuthenticatedSession(account, deviceLabel);
  }

  async completeMfaLogin(
    challengeToken: string,
    code: string,
    networkAddress: string,
    deviceLabel: string | null = null,
  ): Promise<CreatedSession> {
    this.csrf.assertConfigured();
    const verifiedChallenge = await this.mfa.completeLoginChallenge(
      challengeToken,
      code,
      networkAddress,
    );
    if (!verifiedChallenge) {
      throw new UnauthorizedException('Invalid authenticator code.');
    }

    const account = await this.prisma.userAccount.findUnique({
      where: { id: verifiedChallenge.userAccountId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        status: true,
        emailVerifiedAt: true,
        credentialVersion: true,
      },
    });
    if (
      !account ||
      account.credentialVersion !== verifiedChallenge.credentialVersion ||
      !this.isActiveAccount(account)
    ) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.createAuthenticatedSession(account, deviceLabel);
  }

  private async createAuthenticatedSession(account: {
    id: string;
    email: string;
    passwordHash: string;
    status: UserAccountStatus;
    emailVerifiedAt: Date | null;
    credentialVersion: number;
  }, deviceLabel: string | null): Promise<CreatedSession> {
    // DEC-105: the strictest role the person holds sets the session length.
    const assignments = await this.prisma.withUserAccount(account.id, (transaction) =>
      transaction.organizationAssignment.findMany({
        where: { userAccountId: account.id, revokedAt: null },
        select: { role: true },
      }),
    );
    const session = await this.sessions.createSession(
      account.id,
      sessionPolicyFor(assignments.map(({ role }) => role)),
      deviceLabel,
    );

    try {
      const authenticationRecorded = await this.prisma.userAccount.updateMany({
        where: {
          id: account.id,
          email: account.email,
          passwordHash: account.passwordHash,
          credentialVersion: account.credentialVersion,
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: { not: null },
        },
        data: { lastAuthenticatedAt: new Date() },
      });
      if (authenticationRecorded.count !== 1) {
        await this.rateLimit.recordLoginFailure(account.email);
        await this.audit.record({
          eventType: AUTH_AUDIT_EVENT.LOGIN_FAILED,
          targetType: 'user_account',
          targetId: account.id,
        });
        throw new UnauthorizedException('Invalid email or password.');
      }
      await this.audit.record({
        eventType: AUTH_AUDIT_EVENT.LOGIN_SUCCEEDED,
        actorAccountId: account.id,
        targetType: 'user_account',
        targetId: account.id,
      });
      await this.rateLimit.clearLoginFailures(account.email);
    } catch (error) {
      await this.sessions.revokeSession(session.token);
      throw error;
    }

    return session;
  }

  private isActiveAccount(account: {
    status: UserAccountStatus;
    emailVerifiedAt: Date | null;
  }): boolean {
    return (
      account.status === UserAccountStatus.ACTIVE &&
      account.emailVerifiedAt !== null
    );
  }

  async logout(userAccountId: string, sessionToken: string): Promise<void> {
    if (!(await this.sessions.revokeSession(sessionToken))) {
      throw new UnauthorizedException('Authentication required.');
    }

    await this.audit.record({
      eventType: AUTH_AUDIT_EVENT.LOGOUT_SUCCEEDED,
      actorAccountId: userAccountId,
      targetType: 'user_account',
      targetId: userAccountId,
    });
  }

  async getAuthenticatedAccount(userAccountId: string) {
    const account = await this.prisma.userAccount.findUnique({
      where: { id: userAccountId },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        mfaCredential: { select: { enabledAt: true } },
      },
    });
    if (
      !account ||
      account.status !== UserAccountStatus.ACTIVE ||
      !account.emailVerifiedAt
    ) {
      throw new UnauthorizedException('Authentication required.');
    }
    return {
      id: account.id,
      email: account.email,
      emailVerified: true,
      mfaEnabled: account.mfaCredential?.enabledAt !== null &&
        account.mfaCredential?.enabledAt !== undefined,
    };
  }
}
