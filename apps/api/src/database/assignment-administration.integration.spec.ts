import { randomUUID } from 'node:crypto';
import {
  OrganizationRole,
  Prisma,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

const R = OrganizationRole;
const RLS_VIOLATION = /row-level security/;

function runtimeClient() {
  const url = new URL(runtimeDatabaseUrl!);
  url.searchParams.set('connection_limit', '1');
  return new PrismaService({ datasources: { db: { url: url.toString() } } });
}

/**
 * PostgreSQL enforcement of organization-assignment administration
 * (migration 20261130140000_assignment_administration). Exercises the
 * restricted runtime role directly, without application authorization, to
 * prove the database layer holds on its own.
 */
describe.skipIf(!enabled)('organization assignment administration (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const otherTenantOrg = randomUUID();

  const account = {
    adminA: randomUUID(),
    adminA2: randomUUID(),
    secretaryA: randomUUID(),
    adminB: randomUUID(),
    adminWithoutMfaB: randomUUID(),
    target: randomUUID(),
    targetWithoutMfa: randomUUID(),
  };
  const withMfa = [
    account.adminA,
    account.adminA2,
    account.adminB,
    account.target,
  ];
  const assignment = {
    adminA: randomUUID(),
    adminA2: randomUUID(),
    secretaryA: randomUUID(),
    adminB: randomUUID(),
    adminWithoutMfaB: randomUUID(),
  };

  const inOrganization = <T>(
    actor: string,
    organizationId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    client: PrismaService = runtime,
    tenant = tenantId,
  ) =>
    client.withTenantOrganizationAndUserAccount(
      tenant,
      organizationId,
      actor,
      operation,
    );

  const asOperator = <T>(
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      return operation(transaction);
    });

  const activeAdministrators = (organizationId: string) =>
    asOperator((transaction) =>
      transaction.organizationAssignment.findMany({
        where: { organizationId, role: R.ORGANIZATION_ADMINISTRATOR, revokedAt: null },
        select: { userAccountId: true },
      }),
    );

  beforeAll(async () => {
    runtime = runtimeClient();
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);

    const [database] = await setup.$queryRaw<Array<{ name: string }>>`
      SELECT current_database() AS name
    `;
    if (!database?.name.toLowerCase().endsWith('_test')) {
      throw new Error('Assignment administration tests require a *_test database.');
    }

    await asOperator(async (transaction) => {
      await transaction.tenant.createMany({
        data: [
          { id: tenantId, name: `Assignment admin ${randomUUID()}`, status: 'ACTIVE' },
          { id: otherTenantId, name: `Assignment other ${randomUUID()}`, status: 'ACTIVE' },
        ],
      });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Org A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Org B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          {
            id: otherTenantOrg,
            tenantId: otherTenantId,
            name: `Org C ${randomUUID()}`,
            type: 'CHURCH',
            status: 'ACTIVE',
          },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `assignment-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: withMfa.map((userAccountId) => ({
          userAccountId,
          encryptedSecret: 'integration-test-secret',
          enabledAt: new Date(),
        })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { id: assignment.adminA, userAccountId: account.adminA, organizationId: orgA, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { id: assignment.adminA2, userAccountId: account.adminA2, organizationId: orgA, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { id: assignment.secretaryA, userAccountId: account.secretaryA, organizationId: orgA, tenantId, role: R.MEMBERSHIP_SECRETARY },
          { id: assignment.adminB, userAccountId: account.adminB, organizationId: orgB, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { id: assignment.adminWithoutMfaB, userAccountId: account.adminWithoutMfaB, organizationId: orgB, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
        ],
      });
    });
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.organizationAssignment.deleteMany({
          where: { organizationId: { in: [orgA, orgB, otherTenantOrg] } },
        });
        await transaction.mfaCredential.deleteMany({
          where: { userAccountId: { in: Object.values(account) } },
        });
        await transaction.userAccount.deleteMany({
          where: { id: { in: Object.values(account) } },
        });
        await transaction.organization.deleteMany({
          where: { id: { in: [orgA, orgB, otherTenantOrg] } },
        });
        await transaction.tenant.deleteMany({
          where: { id: { in: [tenantId, otherTenantId] } },
        });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  describe('reads', () => {
    it('lets an MFA-enrolled administrator read every assignment in their organization only', async () => {
      const visible = await inOrganization(account.adminA, orgA, (transaction) =>
        transaction.organizationAssignment.findMany({ select: { id: true } }),
      );
      expect(visible.map(({ id }) => id).sort()).toEqual(
        [assignment.adminA, assignment.adminA2, assignment.secretaryA].sort(),
      );

      const otherOrganization = await inOrganization(account.adminA, orgB, (transaction) =>
        transaction.organizationAssignment.findMany({
          where: { organizationId: orgB },
          select: { id: true },
        }),
      );
      expect(otherOrganization).toEqual([]);
    });

    it('clears the definer-only authority flag after each check', async () => {
      const [state] = await inOrganization(account.adminA, orgA, async (transaction) => {
        await transaction.organizationAssignment.findMany({ select: { id: true } });
        return transaction.$queryRaw<Array<{ flag: string | null }>>`
          SELECT current_setting('app.authority_check', true) AS flag
        `;
      });
      expect(state?.flag ?? '').toBe('');
    });

    it.each([
      ['a non-administrator', 'secretaryA', orgA, 'secretaryA'],
      ['an administrator without MFA', 'adminWithoutMfaB', orgB, 'adminWithoutMfaB'],
    ] as const)('limits %s to their own assignment', async (_label, actor, organizationId, own) => {
      const visible = await inOrganization(account[actor], organizationId, (transaction) =>
        transaction.organizationAssignment.findMany({ select: { id: true } }),
      );
      expect(visible.map(({ id }) => id)).toEqual([assignment[own]]);
    });
  });

  describe('inserts', () => {
    const create = (
      actor: string,
      organizationId: string,
      data: { userAccountId: string; role: OrganizationRole; organizationId?: string },
      tenant = tenantId,
    ) =>
      inOrganization(
        actor,
        organizationId,
        (transaction) =>
          transaction.organizationAssignment.create({
            data: {
              tenantId: tenant,
              organizationId: data.organizationId ?? organizationId,
              userAccountId: data.userAccountId,
              role: data.role,
            },
            select: { id: true },
          }),
        runtime,
        tenant,
      );

    it('lets an administrator assign an eligible account in their organization', async () => {
      await expect(
        create(account.adminA, orgA, { userAccountId: account.target, role: R.PASTOR_CHURCH_LEADER }),
      ).resolves.toEqual({ id: expect.any(String) });
    });

    it('rejects a second active assignment for the same account and organization', async () => {
      await expect(
        create(account.adminA, orgA, { userAccountId: account.target, role: R.READ_ONLY_AUDITOR }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('requires MFA on the target of a privileged role but not of other roles', async () => {
      await expect(
        create(account.adminA, orgA, {
          userAccountId: account.targetWithoutMfa,
          role: R.ORGANIZATION_ADMINISTRATOR,
        }),
      ).rejects.toThrow(RLS_VIOLATION);
      await expect(
        create(account.adminA, orgA, {
          userAccountId: account.targetWithoutMfa,
          role: R.READ_ONLY_AUDITOR,
        }),
      ).resolves.toEqual({ id: expect.any(String) });
    });

    it.each([
      ['a non-administrator', () => create(account.secretaryA, orgA, { userAccountId: account.adminB, role: R.MEMBERSHIP_SECRETARY })],
      ['an administrator without MFA', () => create(account.adminWithoutMfaB, orgB, { userAccountId: account.target, role: R.MEMBERSHIP_SECRETARY })],
      ['an administrator of another organization', () => create(account.adminA, orgB, { userAccountId: account.secretaryA, role: R.MEMBERSHIP_SECRETARY })],
      ['a row for a different organization than the context', () => create(account.adminA, orgA, { userAccountId: account.secretaryA, role: R.MEMBERSHIP_SECRETARY, organizationId: orgB })],
      ['an administrator in another tenant', () => create(account.adminA, otherTenantOrg, { userAccountId: account.target, role: R.MEMBERSHIP_SECRETARY }, otherTenantId)],
      ['an administrator assigning themselves', () => create(account.adminB, orgB, { userAccountId: account.adminB, role: R.READ_ONLY_AUDITOR })],
      // The former FOR ALL self-scope policy would have allowed this once
      // INSERT was granted.
      ['an account assigning itself to an organization (self-promotion)', () => create(account.secretaryA, orgB, { userAccountId: account.secretaryA, role: R.READ_ONLY_AUDITOR })],
    ])('denies an insert by %s', async (_label, attempt) => {
      await expect(attempt()).rejects.toThrow(RLS_VIOLATION);
    });
  });

  describe('updates', () => {
    const revoke = (actor: string, organizationId: string, id: string) =>
      inOrganization(actor, organizationId, (transaction) =>
        transaction.organizationAssignment.updateMany({
          where: { id },
          data: { revokedAt: new Date() },
        }),
      );

    it('does not allow changing an assignment role', async () => {
      await expect(
        inOrganization(account.adminA, orgA, (transaction) =>
          transaction.organizationAssignment.updateMany({
            where: { id: assignment.secretaryA },
            data: { role: R.ORGANIZATION_ADMINISTRATOR },
          }),
        ),
      ).rejects.toThrow(/permission denied/);
    });

    it('lets an administrator revoke, and then reassign, an account', async () => {
      await expect(revoke(account.adminA, orgA, assignment.secretaryA)).resolves.toEqual({ count: 1 });
      await expect(
        inOrganization(account.adminA, orgA, (transaction) =>
          transaction.organizationAssignment.create({
            data: { tenantId, organizationId: orgA, userAccountId: account.secretaryA, role: R.MEMBERSHIP_SECRETARY },
            select: { id: true },
          }),
        ),
      ).resolves.toEqual({ id: expect.any(String) });
    });

    it('does not reinstate a revoked assignment', async () => {
      await expect(
        inOrganization(account.adminA, orgA, (transaction) =>
          transaction.organizationAssignment.updateMany({
            where: { id: assignment.secretaryA },
            data: { revokedAt: null },
          }),
        ),
      ).resolves.toEqual({ count: 0 });
    });

    it.each([
      ['their own assignment', account.adminA, orgA, assignment.adminA],
      ['as a non-administrator', account.secretaryA, orgA, assignment.adminA2],
      ['in another organization', account.adminA, orgB, assignment.adminB],
      ['without MFA', account.adminWithoutMfaB, orgB, assignment.adminB],
    ])('does not let an administrator revoke %s', async (_label, actor, organizationId, id) => {
      await expect(revoke(actor, organizationId, id)).resolves.toEqual({ count: 0 });
    });

    it('does not allow the runtime role to delete assignments', async () => {
      await expect(
        inOrganization(account.adminA, orgA, (transaction) =>
          transaction.organizationAssignment.deleteMany({ where: { id: assignment.adminA2 } }),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('last administrator protection', () => {
    it('keeps one administrator when two revoke each other concurrently', async () => {
      const second = runtimeClient();
      await second.$connect();
      let releaseFirst!: () => void;
      const firstMayCommit = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      let firstHasRevoked!: () => void;
      const firstRevoked = new Promise<void>((resolve) => {
        firstHasRevoked = resolve;
      });

      try {
        // adminA revokes adminA2 and holds the transaction open.
        const first = inOrganization(account.adminA, orgA, async (transaction) => {
          const result = await transaction.organizationAssignment.updateMany({
            where: { id: assignment.adminA2 },
            data: { revokedAt: new Date() },
          });
          firstHasRevoked();
          await firstMayCommit;
          return result;
        });
        await firstRevoked;

        // adminA2, still an administrator in its snapshot, revokes adminA.
        const secondAttempt = inOrganization(
          account.adminA2,
          orgA,
          (transaction) =>
            transaction.organizationAssignment.updateMany({
              where: { id: assignment.adminA },
              data: { revokedAt: new Date() },
            }),
          second,
        );
        const secondOutcome = secondAttempt.then(
          (value) => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error }),
        );

        // Wait until the second revocation is blocked on the advisory lock,
        // so the race is deterministic.
        await expect
          .poll(
            async () => {
              const [row] = await setup.$queryRaw<Array<{ waiting: bigint }>>`
                SELECT count(*) AS waiting FROM pg_locks
                WHERE locktype = 'advisory' AND NOT granted
              `;
              return Number(row?.waiting ?? 0);
            },
            { timeout: 4_000, interval: 50 },
          )
          .toBeGreaterThan(0);

        releaseFirst();
        await expect(first).resolves.toEqual({ count: 1 });
        const outcome = await secondOutcome;
        expect(outcome.ok).toBe(false);
        expect(String((outcome as { error: unknown }).error)).toMatch(
          /last active organization administrator/,
        );
        expect(await activeAdministrators(orgA)).toEqual([
          { userAccountId: account.adminA },
        ]);
      } finally {
        releaseFirst?.();
        await second.$disconnect();
      }
    });

    it('lets operator tooling revoke the sole administrator (break-glass)', async () => {
      await expect(
        asOperator((transaction) =>
          transaction.organizationAssignment.updateMany({
            where: { id: assignment.adminA },
            data: { revokedAt: new Date() },
          }),
        ),
      ).resolves.toEqual({ count: 1 });
      expect(await activeAdministrators(orgA)).toEqual([]);
    });
  });
});
