import { randomBytes, randomUUID } from 'node:crypto';
import { OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { MfaManagementService } from './mfa-management.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { SecurityNotificationService } from './security-notification.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

/**
 * DEC-100 against PostgreSQL under the runtime role and RLS: the check that
 * someone holds a role requiring MFA must see their own assignments, or an
 * Administrator could turn two-step verification off. The second factor
 * itself is stubbed (it has unit tests).
 */
describe.skipIf(!enabled)('turning off two-step verification (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let service: MfaManagementService;
  const notify = vi.fn().mockResolvedValue(undefined);

  const tenantId = randomUUID();
  const organizationId = randomUUID();
  const administrator = randomUUID();
  const secretary = randomUUID();
  const administratorAssignment = randomUUID();
  const currentSession = randomUUID();
  const otherSession = randomUUID();
  const accounts = [administrator, secretary];

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      return operation(transaction);
    });

  beforeAll(async () => {
    runtime = new PrismaService({ datasources: { db: { url: runtimeDatabaseUrl! } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);

    service = new MfaManagementService(
      runtime,
      { assertAllowed: async () => undefined } as unknown as AuthRateLimitService,
      { verify: async () => true } as unknown as PasswordService,
      {
        lockAccountFor: async () => undefined,
        consumeSecondFactor: async () => ({ enabled: true, factor: 'totp' }),
        createRecoveryCodeSet: () => ({ codes: [], digests: [] }),
      } as unknown as MfaService,
      new AuditService(runtime),
      { notify } as unknown as SecurityNotificationService,
    );

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `MFA off ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.create({
        data: { id: organizationId, tenantId, name: `MFA off org ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
      });
      await transaction.userAccount.createMany({
        data: accounts.map((id) => ({
          id,
          email: `mfa-off-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: accounts.map((userAccountId) => ({
          userAccountId,
          encryptedSecret: 'integration-test-secret',
          enabledAt: new Date(),
        })),
      });
      await transaction.mfaRecoveryCode.createMany({
        data: accounts.map((userAccountId) => ({ userAccountId, codeHash: randomBytes(32).toString('hex') })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { id: administratorAssignment, userAccountId: administrator, organizationId, tenantId, role: OrganizationRole.ORGANIZATION_ADMINISTRATOR },
          { userAccountId: secretary, organizationId, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
        ],
      });
      const later = new Date(Date.now() + 60 * 60 * 1000);
      await transaction.userSession.createMany({
        data: [currentSession, otherSession].map((id) => ({
          id,
          userAccountId: secretary,
          tokenHash: randomBytes(32).toString('hex'),
          idleTimeoutSeconds: 1800,
          idleExpiresAt: later,
          absoluteExpiresAt: later,
        })),
      });
    });
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { actorAccountId: { in: accounts } } });
        await transaction.organizationAssignment.deleteMany({ where: { organizationId } });
        await transaction.userAccount.deleteMany({ where: { id: { in: accounts } } });
        await transaction.organization.deleteMany({ where: { id: organizationId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('refuses while the person holds an Administrator assignment', async () => {
    await expect(
      service.disable(administrator, randomUUID(), 'password', '123456', '127.0.0.1'),
    ).rejects.toMatchObject({ response: { code: 'MFA_REQUIRED_BY_ROLE' } });
    await expect(setup.mfaCredential.count({ where: { userAccountId: administrator } })).resolves.toBe(1);
  });

  it('turns it off for a Membership Secretary, keeping this device signed in', async () => {
    await service.disable(secretary, currentSession, 'password', '123456', '127.0.0.1');
    await expect(setup.mfaCredential.count({ where: { userAccountId: secretary } })).resolves.toBe(0);
    await expect(setup.mfaRecoveryCode.count({ where: { userAccountId: secretary } })).resolves.toBe(0);
    const sessions = await setup.userSession.findMany({
      where: { userAccountId: secretary },
      select: { id: true, revokedAt: true },
    });
    expect(sessions.find(({ id }) => id === currentSession)?.revokedAt).toBeNull();
    expect(sessions.find(({ id }) => id === otherSession)?.revokedAt).toBeInstanceOf(Date);
    expect(notify).toHaveBeenCalledWith(`mfa-off-${secretary}@example.test`, 'mfa-disabled');
    await expect(
      setup.auditEvent.count({ where: { actorAccountId: secretary, eventType: 'authentication.mfa.disabled' } }),
    ).resolves.toBe(1);
  });

  it('allows it once the Administrator assignment is revoked', async () => {
    await asOperator((transaction) =>
      transaction.organizationAssignment.update({
        where: { id: administratorAssignment },
        data: { revokedAt: new Date() },
      }),
    );
    await service.disable(administrator, randomUUID(), 'password', '123456', '127.0.0.1');
    await expect(setup.mfaCredential.count({ where: { userAccountId: administrator } })).resolves.toBe(0);
  });
});
