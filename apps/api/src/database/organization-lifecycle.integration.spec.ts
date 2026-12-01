import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { OrganizationRole, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;

const repositoryRoot = resolve(__dirname, '..', '..', '..', '..');
const scriptPath = resolve(__dirname, '..', '..', 'scripts', 'set-organization-status.ts');
const tsNodePath = resolve(repositoryRoot, 'node_modules', 'ts-node', 'dist', 'bin.js');

/** Operator lifecycle (DEC-115) through the real script, against PostgreSQL. */
describe.skipIf(!runtimeDatabaseUrl || !setupDatabaseUrl)('organization lifecycle (operator script)', () => {
  let setup: PrismaClient;
  let runtime: PrismaService;
  const tenantId = randomUUID();
  const church = randomUUID();
  const branch = randomUUID();
  const administrator = randomUUID();

  const run = (organizationId: string, action: string, reason = 'Integration test reason') =>
    spawnSync(
      process.execPath,
      [
        tsNodePath, scriptPath,
        '--organization-id', organizationId,
        '--action', action,
        '--reason', reason,
        '--operator', 'lifecycle-integration-test',
        '--confirm-status-change',
      ],
      { cwd: repositoryRoot, encoding: 'utf8', env: { ...process.env, DIRECT_DATABASE_URL: setupDatabaseUrl }, timeout: 60_000 },
    );

  const operator = <T>(operation: (transaction: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      return operation(transaction);
    });
  const statusOf = (id: string) => operator((transaction) => transaction.organization.findUniqueOrThrow({ where: { id } }).then(({ status }) => status));

  beforeAll(async () => {
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    runtime = new PrismaService({ datasources: { db: { url: runtimeDatabaseUrl! } } });
    await Promise.all([setup.$connect(), runtime.$connect()]);
    await operator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Lifecycle ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: church, tenantId, name: `Lifecycle church ${randomUUID().slice(0, 8)}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: branch, tenantId, name: `Lifecycle branch ${randomUUID().slice(0, 8)}`, type: 'BRANCH', status: 'ACTIVE' },
        ],
      });
      await transaction.organizationRelationship.create({
        data: { tenantId, parentOrganizationId: church, childOrganizationId: branch, relationshipType: 'OPERATES_BRANCH' },
      });
      await transaction.userAccount.create({
        data: {
          id: administrator,
          email: `lifecycle-${administrator}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      await transaction.mfaCredential.create({ data: { userAccountId: administrator, encryptedSecret: 'test', enabledAt: new Date() } });
      await transaction.organizationAssignment.create({
        data: { userAccountId: administrator, organizationId: church, tenantId, role: OrganizationRole.ORGANIZATION_ADMINISTRATOR },
      });
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await operator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.organizationRelationship.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: administrator } });
        await transaction.userAccount.deleteMany({ where: { id: administrator } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([setup?.$disconnect(), runtime?.$disconnect()]);
    }
  }, 60_000);

  it('suspends: nobody can open the organization until it is reactivated', async () => {
    const contexts = new OrganizationContextService(runtime);
    await expect(contexts.resolve(administrator, church)).resolves.toMatchObject({ organizationId: church });

    const suspended = run(church, 'suspend', 'Unpaid invoice since October');
    expect(suspended.status, suspended.stderr).toBe(0);
    await expect(statusOf(church)).resolves.toBe('SUSPENDED');
    await expect(contexts.resolve(administrator, church)).rejects.toThrow('Organization access is not authorized.');
    await expect(contexts.listAvailableOrganizations(administrator)).resolves.toEqual([]);

    const again = run(church, 'suspend');
    expect(again.status).not.toBe(0);
    expect(again.stderr).toContain('Cannot suspend an organization that is SUSPENDED');

    const reactivated = run(church, 'reactivate', 'Invoice paid');
    expect(reactivated.status, reactivated.stderr).toBe(0);
    await expect(contexts.resolve(administrator, church)).resolves.toMatchObject({ organizationId: church });
  }, 120_000);

  it('refuses to close a church before its branches, then closes both for good', async () => {
    const refused = run(church, 'close', 'Merged with another church');
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain('Close its branches and congregations first');
    await expect(statusOf(church)).resolves.toBe('ACTIVE');

    expect(run(branch, 'close', 'Branch merged into the main church').status).toBe(0);
    const relationship = await operator((transaction) =>
      transaction.organizationRelationship.findFirstOrThrow({ where: { childOrganizationId: branch } }),
    );
    expect(relationship.endedAt).not.toBeNull();

    expect(run(church, 'close', 'Merged with another church').status).toBe(0);
    await expect(statusOf(church)).resolves.toBe('CLOSED');
    const reopen = run(church, 'reactivate');
    expect(reopen.status).not.toBe(0);
    expect(reopen.stderr).toContain('Cannot reactivate an organization that is CLOSED');
  }, 120_000);

  it('refuses missing reasons and unknown actions, and audits every change with its reason', async () => {
    const noReason = run(church, 'suspend', 'x');
    expect(noReason.stderr).toContain('Reason must be 3 to 500 characters');
    const unknown = run(church, 'delete');
    expect(unknown.stderr).toContain('Action must be suspend, reactivate or close');

    const events = await setup.auditEvent.findMany({
      where: { tenantId, eventType: { startsWith: 'organization.' } },
      select: { eventType: true, targetId: true, metadata: true },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map(({ eventType, targetId }) => [eventType, targetId])).toEqual([
      ['organization.suspended', church],
      ['organization.reactivated', church],
      ['organization.closed', branch],
      ['organization.closed', church],
    ]);
    expect(events[0].metadata).toMatchObject({
      reason: 'Unpaid invoice since October',
      previousStatus: 'ACTIVE',
      operator: 'lifecycle-integration-test',
    });
  }, 60_000);
});
