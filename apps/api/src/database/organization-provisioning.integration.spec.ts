import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { OrganizationRole, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';
import { OrganizationContextService } from '../authorization/organization-context.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;

const repositoryRoot = resolve(__dirname, '..', '..', '..', '..');
const scriptPath = resolve(__dirname, '..', '..', 'scripts', 'provision-organization.ts');
const tsNodePath = resolve(repositoryRoot, 'node_modules', 'ts-node', 'dist', 'bin.js');

describe.skipIf(!runtimeDatabaseUrl || !setupDatabaseUrl)(
  'Operator organization provisioning',
  () => {
    const runId = randomUUID().slice(0, 8);
    const name = `Provisioning Test ${runId}`;
    const accounts = {
      eligible: { id: randomUUID(), email: `provision-ok-${runId}@example.test`, mfa: true },
      withoutMfa: { id: randomUUID(), email: `provision-nomfa-${runId}@example.test`, mfa: false },
    };
    let setup: PrismaClient;
    let runtime: PrismaService;

    const provision = (options: { name: string; email: string; type?: string; timeZone?: string }) =>
      spawnSync(
        process.execPath,
        [
          tsNodePath,
          scriptPath,
          '--name', options.name,
          '--type', options.type ?? 'CHURCH',
          '--admin-email', options.email,
          '--operator', 'provisioning-integration-test',
          '--time-zone', options.timeZone ?? 'Africa/Lusaka',
          '--confirm-provision',
        ],
        {
          cwd: repositoryRoot,
          encoding: 'utf8',
          env: { ...process.env, DIRECT_DATABASE_URL: setupDatabaseUrl },
          timeout: 60_000,
        },
      );

    const organizationsNamed = (organizationName: string) =>
      setup.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
        return transaction.organization.findMany({
          where: { name: organizationName },
          select: { id: true, tenantId: true, status: true, type: true, timezone: true, tenant: { select: { status: true } } },
        });
      });

    beforeAll(async () => {
      setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
      runtime = new PrismaService({ datasources: { db: { url: runtimeDatabaseUrl! } } });
      await Promise.all([setup.$connect(), runtime.$connect()]);
      for (const account of Object.values(accounts)) {
        await setup.userAccount.create({
          data: {
            id: account.id,
            email: account.email,
            passwordHash: 'integration-test-hash',
            status: UserAccountStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        });
        if (account.mfa) {
          await setup.mfaCredential.create({
            data: { userAccountId: account.id, encryptedSecret: 'integration-test-secret', enabledAt: new Date() },
          });
        }
      }
      await setup.userSession.create({
        data: {
          userAccountId: accounts.eligible.id,
          tokenHash: randomBytes(32).toString('hex'),
          idleTimeoutSeconds: 900,
          idleExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
          absoluteExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
    }, 60_000);

    afterAll(async () => {
      try {
        const ids = Object.values(accounts).map(({ id }) => id);
        await setup.$transaction(async (transaction) => {
          await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
          const organizations = await transaction.organization.findMany({
            where: { name: { startsWith: `Provisioning Test ${runId}`, mode: 'insensitive' } },
            select: { id: true, tenantId: true },
          });
          const organizationIds = organizations.map(({ id }) => id);
          await transaction.auditEvent.deleteMany({ where: { organizationId: { in: organizationIds } } });
          await transaction.organizationAssignment.deleteMany({ where: { organizationId: { in: organizationIds } } });
          await transaction.organization.deleteMany({ where: { id: { in: organizationIds } } });
          await transaction.tenant.deleteMany({ where: { id: { in: organizations.map(({ tenantId }) => tenantId) } } });
          await transaction.userSession.deleteMany({ where: { userAccountId: { in: ids } } });
          await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: ids } } });
          await transaction.userAccount.deleteMany({ where: { id: { in: ids } } });
        });
      } finally {
        await Promise.all([setup?.$disconnect(), runtime?.$disconnect()]);
      }
    }, 60_000);

    it('creates nothing when the administrator is unknown or lacks MFA', async () => {
      const unknown = provision({ name, email: `nobody-${runId}@example.test` });
      expect(unknown.status).not.toBe(0);
      expect(unknown.stderr).toContain('No account uses that email address');

      const withoutMfa = provision({ name, email: accounts.withoutMfa.email });
      expect(withoutMfa.status).not.toBe(0);
      expect(withoutMfa.stderr).toContain('must be active, email-verified, and enrolled in MFA');

      const invalidZone = provision({ name, email: accounts.eligible.email, timeZone: 'Mars/Olympus' });
      expect(invalidZone.status).not.toBe(0);
      expect(invalidZone.stderr).toContain('Unknown time zone');

      await expect(organizationsNamed(name)).resolves.toEqual([]);
    }, 120_000);

    it('creates an active church, assigns its first administrator and signs them out', async () => {
      const result = provision({ name, email: accounts.eligible.email.toUpperCase(), type: 'congregation' });
      expect(result.status, result.stderr).toBe(0);

      const [organization] = await organizationsNamed(name);
      expect(organization).toMatchObject({
        status: 'ACTIVE',
        type: 'CONGREGATION',
        timezone: 'Africa/Lusaka',
        tenant: { status: 'ACTIVE' },
      });
      expect(result.stdout).toContain(organization.id);

      // The runtime role (the API) sees the new administrator.
      const context = await new OrganizationContextService(runtime).resolve(
        accounts.eligible.id,
        organization.id,
      );
      expect(context).toMatchObject({
        organizationId: organization.id,
        tenantId: organization.tenantId,
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      });

      const sessions = await setup.userSession.findMany({
        where: { userAccountId: accounts.eligible.id },
        select: { revokedAt: true },
      });
      expect(sessions.every(({ revokedAt }) => revokedAt !== null)).toBe(true);

      const events = await setup.auditEvent.findMany({
        where: { organizationId: organization.id },
        select: { eventType: true, metadata: true },
        orderBy: { occurredAt: 'asc' },
      });
      expect(events.map(({ eventType }) => eventType).sort()).toEqual([
        'organization.assignment.first_admin_bootstrapped',
        'organization.provisioned',
      ]);
      expect(events.every(({ metadata }) =>
        (metadata as { operator?: string }).operator === 'provisioning-integration-test')).toBe(true);
    }, 120_000);

    it('refuses a second organization with the same name, whatever its case', async () => {
      const duplicate = provision({ name: name.toLowerCase(), email: accounts.eligible.email });
      expect(duplicate.status).not.toBe(0);
      expect(duplicate.stderr).toContain('already exists');
      await expect(organizationsNamed(name.toLowerCase())).resolves.toEqual([]);
    }, 120_000);
  },
);
