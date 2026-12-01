import { createHmac, createHash, randomUUID } from 'node:crypto';
import { PrismaClient, UserAccountStatus } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService } from './audit.service';
import { AuthenticationService } from './authentication.service';
import { CsrfService } from './csrf.service';
import { PasswordService } from './password.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { EmailChangeService } from './email-change.service';
import { MfaService } from './mfa.service';
import { decodeBase32, generateTotpCode } from './mfa-crypto';
import { PasswordBreachService } from './password-breach.service';
import { RegistrationService } from './registration.service';
import { SecurityNotificationService } from './security-notification.service';
import { SessionService } from './session.service';
import { VerificationEmailService } from './verification-email.service';

const testDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
// The application may neither delete accounts nor read the audit log; the
// migration role cleans up and inspects audit events.
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const rateLimitSecret = 'registration-integration-secret-32-bytes';

describe.skipIf(!testDatabaseUrl)('PostgreSQL-backed registration', () => {
  let prisma: PrismaService | undefined;
  let setup: PrismaClient | undefined;
  let service: RegistrationService | undefined;
  let verificationToken: string | undefined;
  let recoveryToken: string | undefined;
  let emailChangeToken: string | undefined;
  let testAccountId: string | undefined;
  const email = `${randomUUID()}@registration-test.invalid`;
  const changedEmail = `${randomUUID()}@registration-change.test`;
  const networkAddress = `registration-test-${randomUUID()}`;
  const verificationTokens: string[] = [];
  const notices: unknown[][] = [];
  const notifications = {
    notify: vi.fn((to: string, kind: string, detail?: string) => {
      notices.push(detail === undefined ? [kind, to] : [kind, to, detail]);
      return Promise.resolve();
    }),
  };
  // No outbound calls from the test suite (DEC-098 is unit-tested).
  const breaches = new PasswordBreachService(new ConfigService({ PASSWORD_BREACH_CHECK: 'disabled' }));
  const emailService = {
    sendVerification: vi.fn().mockImplementation((_email: string, value: string) => {
      verificationToken = value;
      verificationTokens.push(value);
      return Promise.resolve();
    }),
    sendPasswordRecovery: vi.fn().mockImplementation((_email: string, value: string) => {
      recoveryToken = value;
      return Promise.resolve();
    }),
    sendEmailChangeVerification: vi.fn().mockImplementation((_email: string, value: string) => {
      emailChangeToken = value;
      return Promise.resolve();
    }),
  };

  beforeAll(async () => {
    if (!testDatabaseUrl) {
      throw new Error('Registration integration test database URL is required.');
    }

    prisma = new PrismaService({
      datasources: { db: { url: testDatabaseUrl } },
    });
    await prisma.$connect();
    if (!setupDatabaseUrl) {
      throw new Error('Registration integration setup database URL is required.');
    }
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl } } });
    await setup.$connect();

    const [identity] = await prisma.$queryRaw<
      Array<{ role: string; database_name: string; bypass_rls: boolean }>
    >`
      SELECT current_user AS role,
             current_database() AS database_name,
             r.rolbypassrls AS bypass_rls
      FROM pg_roles AS r
      WHERE r.rolname = current_user
    `;

    if (
      !identity?.database_name.toLowerCase().endsWith('_test') ||
      identity.role !== 'church_erp_runtime' ||
      identity.bypass_rls
    ) {
      throw new Error(
        'Registration integration tests require the restricted runtime role on a *_test database.',
      );
    }

    service = new RegistrationService(
      prisma,
      new AuthRateLimitService(
        prisma,
        new ConfigService({ AUTH_RATE_LIMIT_SECRET: rateLimitSecret }),
      ),
      new PasswordService(),
      new AuditService(prisma),
      emailService as never as VerificationEmailService,
      breaches,
    );
  });

  afterAll(async () => {
    try {
      await setup?.userSession.deleteMany({
        where: { userAccount: { email } },
      });
      await prisma?.passwordRecoveryChallenge.deleteMany({
        where: { userAccount: { email } },
      });
      await prisma?.emailChangeChallenge.deleteMany({
        where: { userAccount: { id: testAccountId } },
      });
      await setup?.auditEvent.deleteMany({
        where: { OR: [{ actorAccountId: testAccountId }, { targetId: testAccountId }] },
      });
      await setup?.userAccount.deleteMany({
        where: { id: testAccountId, email: { in: [email, changedEmail] } },
      });
      await prisma?.emailVerificationChallenge.deleteMany({ where: { email } });
      const keys = [
        `registration:email:${email}`,
        `registration:network:${networkAddress}`,
        `registration-complete:network:${networkAddress}`,
        `login:email:${email}`,
        `login:email:${changedEmail}`,
        `login:network:${networkAddress}`,
        `login-failure:email:${email}`,
        `login-failure:email:${changedEmail}`,
        `login-failure:network:${networkAddress}`,
        `verification-resend:email:${email}`,
        ...(testAccountId ? [`mfa-failure:account:${testAccountId}`] : []),
        ...verificationTokens.map(
          (token) =>
            `registration-complete:token:${createHash('sha256').update(token).digest('hex')}`,
        ),
        `password-recovery-request:email:${email}`,
        `password-recovery-request:network:${networkAddress}`,
        `password-recovery-complete:network:${networkAddress}`,
        ...(testAccountId
          ? [`email-change-request:account:${testAccountId}`]
          : []),
        `email-change-request:network:${networkAddress}`,
        `email-change-complete:network:${networkAddress}`,
        ...(verificationToken
          ? [
              `registration-complete:token:${createHash('sha256')
                .update(verificationToken)
                .digest('hex')}`,
            ]
          : []),
        ...(recoveryToken
          ? [
              `password-recovery-complete:token:${createHash('sha256')
                .update(recoveryToken)
                .digest('hex')}`,
            ]
          : []),
        ...(emailChangeToken
          ? [
              `email-change-complete:token:${createHash('sha256')
                .update(emailChangeToken)
                .digest('hex')}`,
            ]
          : []),
      ].map((value) =>
        createHmac('sha256', rateLimitSecret).update(value).digest('hex'),
      );
      await prisma?.authRateLimitBucket.deleteMany({
        where: { key: { in: keys } },
      });
    } finally {
      await Promise.all([prisma?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('requires email verification before sign-in and activates only once', async () => {
    await service!.register(
      email,
      'a sufficiently long registration password',
      networkAddress,
    );
    expect(verificationToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const storedChallenge = await prisma!.emailVerificationChallenge.findUnique({
      where: {
        tokenHash: createHash('sha256').update(verificationToken!).digest('hex'),
      },
    });
    const account = await prisma!.userAccount.findUnique({ where: { email } });
    testAccountId = account?.id;
    expect(account).toMatchObject({
      email,
      status: UserAccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });
    expect(account?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(storedChallenge?.tokenHash).not.toBe(verificationToken);

    const csrf = new CsrfService(
      new ConfigService({ CSRF_SECRET: rateLimitSecret }),
    );
    const sessions = new SessionService(prisma!);
    const authenticationRateLimit = new AuthRateLimitService(
      prisma!,
      new ConfigService({ AUTH_RATE_LIMIT_SECRET: rateLimitSecret }),
    );
    const authenticationPasswords = new PasswordService();
    const authenticationAudit = new AuditService(prisma!);
    const mfa = new MfaService(
      prisma!,
      new ConfigService({
        MFA_ENCRYPTION_KEY: Buffer.alloc(32, 0x4d).toString('base64url'),
      }),
      authenticationPasswords,
      authenticationRateLimit,
      authenticationAudit,
    );
    const authentication = new AuthenticationService(
      prisma!,
      authenticationRateLimit,
      authenticationPasswords,
      sessions,
      csrf,
      mfa,
      authenticationAudit,
      service!,
    );
    // DEC-095: the correct password before verification explains why and
    // sends a fresh link carrying that password.
    const firstToken = verificationToken!;
    await expect(
      authentication.login(
        email,
        'a sufficiently long registration password',
        networkAddress,
      ),
    ).rejects.toMatchObject({
      response: { code: 'EMAIL_NOT_VERIFIED', verificationEmailSent: true },
    });
    const resentToken = verificationToken!;
    expect(resentToken).not.toBe(firstToken);
    // A wrong password learns nothing.
    await expect(
      authentication.login(email, 'an entirely wrong long password', networkAddress),
    ).rejects.toThrow('Invalid email or password.');

    // Registering again with another password issues its own link; the
    // account keeps whichever password belongs to the link that is used.
    await service!.register(email, 'a second different registration password', networkAddress);
    const secondRegistrationToken = verificationToken!;
    expect(secondRegistrationToken).not.toBe(resentToken);

    await service!.completeRegistration(resentToken, networkAddress);
    verificationToken = resentToken;
    // Using one link consumes the others.
    for (const unused of [firstToken, secondRegistrationToken]) {
      await expect(service!.completeRegistration(unused, networkAddress)).rejects.toThrow(
        'This link is invalid, has expired or has already been used.',
      );
    }
    const verifiedAccount = await prisma!.userAccount.findUnique({
      where: { email },
    });
    expect(verifiedAccount).toMatchObject({
      status: UserAccountStatus.ACTIVE,
      emailVerifiedAt: expect.any(Date),
    });
    await expect(
      prisma!.emailVerificationChallenge.findUnique({
        where: {
          tokenHash: createHash('sha256').update(verificationToken!).digest('hex'),
        },
      }),
    ).resolves.toMatchObject({ consumedAt: expect.any(Date) });
    const login = await authentication.login(
      email,
      'a sufficiently long registration password',
      networkAddress,
    );
    if ('mfaRequired' in login) {
      throw new Error('MFA should not be required before enrollment.');
    }
    const csrfToken = csrf.createToken(login.token);
    expect(csrf.matches(login.token, csrfToken)).toBe(true);
    await expect(sessions.getActiveSession(login.token)).resolves.toMatchObject({
      id: login.id,
    });
    await expect(
      authentication.getAuthenticatedAccount(account!.id),
    ).resolves.toMatchObject({
      email,
      emailVerified: true,
    });
    await expect(
      authentication.login(
        email,
        'incorrect registration password',
        networkAddress,
      ),
    ).rejects.toThrow();
    const recovery = new PasswordRecoveryService(
      prisma!,
      new AuthRateLimitService(
        prisma!,
        new ConfigService({ AUTH_RATE_LIMIT_SECRET: rateLimitSecret }),
      ),
      new PasswordService(),
      new AuditService(prisma!),
      emailService as never as VerificationEmailService,
      breaches,
      notifications as never as SecurityNotificationService,
    );
    await recovery.requestRecovery(email, networkAddress);
    expect(recoveryToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(
      prisma!.passwordRecoveryChallenge.findUnique({
        where: {
          tokenHash: createHash('sha256')
            .update(recoveryToken!)
            .digest('hex'),
        },
      }),
    ).resolves.toMatchObject({
      tokenHash: createHash('sha256').update(recoveryToken!).digest('hex'),
      consumedAt: null,
    });
    await recovery.completeRecovery(
      recoveryToken!,
      'a newly chosen registration password',
      networkAddress,
    );
    await expect(sessions.getActiveSession(login.token)).resolves.toBeNull();
    // DEC-099: the account holder is told the password was reset.
    expect(notices).toContainEqual(['password-reset', email]);
    await expect(
      authentication.login(
        email,
        'a sufficiently long registration password',
        networkAddress,
      ),
    ).rejects.toThrow();
    const renewedLogin = await authentication.login(
      email,
      'a newly chosen registration password',
      networkAddress,
    );
    if ('mfaRequired' in renewedLogin) {
      throw new Error('MFA should not be required before enrollment.');
    }
    const emailChange = new EmailChangeService(
      prisma!,
      new AuthRateLimitService(
        prisma!,
        new ConfigService({ AUTH_RATE_LIMIT_SECRET: rateLimitSecret }),
      ),
      new PasswordService(),
      new AuditService(prisma!),
      emailService as never as VerificationEmailService,
      notifications as never as SecurityNotificationService,
    );
    await emailChange.requestChange(
      account!.id,
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    expect(emailChangeToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(
      prisma!.emailChangeChallenge.findUnique({
        where: {
          tokenHash: createHash('sha256')
            .update(emailChangeToken!)
            .digest('hex'),
        },
      }),
    ).resolves.toMatchObject({
      newEmail: changedEmail,
      consumedAt: null,
    });
    await emailChange.completeChange(emailChangeToken!, networkAddress);
    // DEC-099: the previous address is told of the change.
    expect(notices).toContainEqual(['email-changed', email, changedEmail]);
    await expect(sessions.getActiveSession(renewedLogin.token)).resolves.toBeNull();
    await expect(
      authentication.login(
        email,
        'a newly chosen registration password',
        networkAddress,
      ),
    ).rejects.toThrow();
    const changedEmailLogin = await authentication.login(
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    if ('mfaRequired' in changedEmailLogin) {
      throw new Error('MFA should not be required before enrollment.');
    }

    const enrollment = await mfa.startEnrollment(
      account!.id,
      'a newly chosen registration password',
      networkAddress,
    );
    const storedCredential = await prisma!.mfaCredential.findUnique({
      where: { userAccountId: account!.id },
    });
    expect(storedCredential?.encryptedSecret).not.toContain(enrollment.secret);
    expect(storedCredential?.encryptedSecret).toMatch(/^v1\./);
    const enrollmentStep = Math.floor(Date.now() / 1000 / 30);
    const enrollmentCode = generateTotpCode(
      decodeBase32(enrollment.secret),
      enrollmentStep,
    );
    const recoveryCodes = await mfa.completeEnrollment(
      account!.id,
      enrollmentCode,
      networkAddress,
    );
    expect(recoveryCodes.recoveryCodes).toHaveLength(10);

    await expect(
      sessions.getActiveSession(changedEmailLogin.token),
    ).resolves.toBeNull();
    const totpLogin = await authentication.login(
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    expect(totpLogin).toMatchObject({ mfaRequired: true });
    if (!('mfaRequired' in totpLogin)) {
      throw new Error('An MFA challenge was expected.');
    }
    const storedMfaChallenge = await prisma!.mfaLoginChallenge.findUnique({
      where: {
        tokenHash: createHash('sha256')
          .update(totpLogin.challengeToken)
          .digest('hex'),
      },
    });
    expect(storedMfaChallenge).toMatchObject({
      tokenHash: createHash('sha256')
        .update(totpLogin.challengeToken)
        .digest('hex'),
      consumedAt: null,
    });
    const signInStep = Math.max(
      enrollmentStep + 1,
      Math.floor(Date.now() / 1000 / 30),
    );
    const totpSession = await authentication.completeMfaLogin(
      totpLogin.challengeToken,
      generateTotpCode(decodeBase32(enrollment.secret), signInStep),
      networkAddress,
    );
    await expect(sessions.getActiveSession(totpSession.token)).resolves.toMatchObject({
      id: totpSession.id,
    });
    await authentication.logout(account!.id, totpSession.token);
    await expect(
      authentication.completeMfaLogin(
        totpLogin.challengeToken,
        generateTotpCode(decodeBase32(enrollment.secret), signInStep),
        networkAddress,
      ),
    ).rejects.toThrow();

    const recoveryLogin = await authentication.login(
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    if (!('mfaRequired' in recoveryLogin)) {
      throw new Error('An MFA challenge was expected.');
    }
    const recoverySession = await authentication.completeMfaLogin(
      recoveryLogin.challengeToken,
      recoveryCodes.recoveryCodes[0],
      networkAddress,
    );
    await authentication.logout(account!.id, recoverySession.token);
    const recoveryReuseLogin = await authentication.login(
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    if (!('mfaRequired' in recoveryReuseLogin)) {
      throw new Error('An MFA challenge was expected.');
    }
    await expect(
      authentication.completeMfaLogin(
        recoveryReuseLogin.challengeToken,
        recoveryCodes.recoveryCodes[0],
        networkAddress,
      ),
    ).rejects.toThrow();

    const staleMfaLogin = await authentication.login(
      changedEmail,
      'a newly chosen registration password',
      networkAddress,
    );
    if (!('mfaRequired' in staleMfaLogin)) {
      throw new Error('An MFA challenge was expected.');
    }
    await recovery.requestRecovery(
      changedEmail,
      networkAddress,
    );
    await recovery.completeRecovery(
      recoveryToken!,
      'a further newly chosen registration password',
      networkAddress,
    );
    await expect(
      authentication.completeMfaLogin(
        staleMfaLogin.challengeToken,
        recoveryCodes.recoveryCodes[1],
        networkAddress,
      ),
    ).rejects.toThrow();
    await expect(mfa.isEnabled(account!.id)).resolves.toBe(true);

    const postRecoveryLogin = await authentication.login(
      changedEmail,
      'a further newly chosen registration password',
      networkAddress,
    );
    if (!('mfaRequired' in postRecoveryLogin)) {
      throw new Error('MFA must remain enabled after password recovery.');
    }
    const postRecoverySession = await authentication.completeMfaLogin(
      postRecoveryLogin.challengeToken,
      recoveryCodes.recoveryCodes[1],
      networkAddress,
    );
    await authentication.logout(account!.id, postRecoverySession.token);

    await expect(sessions.getActiveSession(login.token)).resolves.toBeNull();

    const events = await setup!.auditEvent.findMany({
      where: { targetType: 'user_account', targetId: account!.id },
      select: { eventType: true, actorAccountId: true },
    });
    expect(events).toEqual(
      expect.arrayContaining([
        {
          eventType: 'authentication.registration.completed',
          actorAccountId: null,
        },
        {
          eventType: 'authentication.login.succeeded',
          actorAccountId: account!.id,
        },
        {
          eventType: 'authentication.login.failed',
          actorAccountId: null,
        },
        {
          eventType: 'authentication.logout.succeeded',
          actorAccountId: account!.id,
        },
        {
          eventType: 'authentication.password_recovery.completed',
          actorAccountId: account!.id,
        },
        {
          eventType: 'authentication.email_change.completed',
          actorAccountId: account!.id,
        },
        {
          eventType: 'authentication.mfa.enrollment_completed',
          actorAccountId: account!.id,
        },
        {
          eventType: 'authentication.mfa.recovery_code_used',
          actorAccountId: account!.id,
        },
      ]),
    );
    await expect(
      prisma!.$executeRaw`
        UPDATE "audit_events"
        SET "event_type" = 'authentication.audit.tampered'
        WHERE "target_id" = ${account!.id}
      `,
    ).rejects.toThrow();
  }, 30_000);
});
