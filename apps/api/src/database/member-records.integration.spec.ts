import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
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

const RLS_VIOLATION = /row-level security/;
const S = MembershipStatus;

function runtimeClient() {
  const url = new URL(runtimeDatabaseUrl!);
  url.searchParams.set('connection_limit', '1');
  return new PrismaService({ datasources: { db: { url: url.toString() } } });
}

/**
 * PostgreSQL enforcement of member record management (migration
 * 20261130160000_member_records; DEC-087 to DEC-090). Exercises the
 * restricted runtime role directly, without application authorization.
 */
describe.skipIf(!enabled)('member records (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    secretary: randomUUID(),
    secondSecretary: randomUUID(),
    secretaryB: randomUUID(),
    administrator: randomUUID(),
  };

  const inOrganization = <T>(
    actor: string,
    organizationId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { purpose?: boolean; client?: PrismaService } = {},
  ) =>
    (options.client ?? runtime).withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      actor,
      async (transaction) => {
        if (options.purpose !== false) {
          await transaction.$queryRaw`SELECT set_config('app.member_record_action', 'true', true)`;
        }
        return operation(transaction);
      },
    );

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  /**
   * Inserts a person without RETURNING. A new person has no membership yet, so
   * no `people` read policy matches it and INSERT ... RETURNING would be
   * rejected; like the membership-request flow, use createMany with a
   * client-generated id rather than widening read access.
   */
  const insertPerson = async (
    transaction: Prisma.TransactionClient,
    givenName: string,
  ) => {
    const id = randomUUID();
    await transaction.person.createMany({ data: { id, tenantId, givenName, familyName: 'Banda' } });
    return id;
  };

  /** A secretary adds a person and a PENDING_APPROVAL membership. */
  const addMember = (
    actor: string,
    organizationId: string,
    input: { givenName?: string; membershipNumber?: string } = {},
  ) =>
    inOrganization(actor, organizationId, async (transaction) => {
      const personId = await insertPerson(transaction, input.givenName ?? 'Ruth');
      return transaction.membership.create({
        data: {
          tenantId,
          organizationId,
          personId,
          status: S.PENDING_APPROVAL,
          createdByAccountId: actor,
          membershipNumber: input.membershipNumber ?? null,
          joinedAt: new Date('2020-01-12T00:00:00Z'),
        },
        select: { id: true, personId: true },
      });
    });

  const setStatus = (
    actor: string,
    membershipId: string,
    status: MembershipStatus,
    options: { purpose?: boolean; organizationId?: string; client?: PrismaService } = {},
  ) =>
    inOrganization(
      actor,
      options.organizationId ?? orgA,
      (transaction) =>
        transaction.membership.updateMany({
          where: { id: membershipId },
          data: { status, ...(status === S.TERMINATED ? { endedAt: new Date() } : {}) },
        }),
      { purpose: options.purpose, client: options.client },
    );

  const statusOf = async (membershipId: string) =>
    (
      await asOperator((transaction) =>
        transaction.membership.findUniqueOrThrow({
          where: { id: membershipId },
          select: { status: true },
        }),
      )
    ).status;

  beforeAll(async () => {
    runtime = runtimeClient();
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) {
      throw new Error('Member record tests require a *_test database.');
    }

    await asOperator(async (transaction) => {
      await transaction.tenant.create({
        data: { id: tenantId, name: `Member records ${randomUUID()}`, status: 'ACTIVE' },
      });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Records A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Records B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `records-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.secretary, organizationId: orgA, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.secondSecretary, organizationId: orgA, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.secretaryB, organizationId: orgB, tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
          { userAccountId: account.administrator, organizationId: orgA, tenantId, role: OrganizationRole.ORGANIZATION_ADMINISTRATOR },
        ],
      });
    });
  });

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.membershipHistory.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  });

  describe('staff-added members', () => {
    it('lets a Membership Secretary add a person with a PENDING_APPROVAL membership', async () => {
      const created = await addMember(account.secretary, orgA, { membershipNumber: 'GR-100' });
      await expect(statusOf(created.id)).resolves.toBe(S.PENDING_APPROVAL);
    });

    it('requires the explicit purpose flag', async () => {
      await expect(
        inOrganization(
          account.secretary,
          orgA,
          (transaction) => insertPerson(transaction, 'No flag'),
          { purpose: false },
        ),
      ).rejects.toThrow(RLS_VIOLATION);
    });

    it.each([
      ['an Organization Administrator', account.administrator, orgA],
      ["a secretary of another organization", account.secretaryB, orgA],
    ])('denies %s', async (_label, actor, organizationId) => {
      await expect(addMember(actor, organizationId)).rejects.toThrow(RLS_VIOLATION);
    });

    it.each([
      ['an ACTIVE status', { status: S.ACTIVE }],
      ['another account as creator', { createdByAccountId: 'other' }],
      ['a self-service requester', { requestedByAccountId: 'self' }],
    ])('rejects a membership inserted with %s', async (_label, override) => {
      await expect(
        inOrganization(account.secretary, orgA, async (transaction) => {
          const personId = await insertPerson(transaction, 'Override');
          return transaction.membership.create({
            data: {
              tenantId,
              organizationId: orgA,
              personId,
              status: S.PENDING_APPROVAL,
              createdByAccountId: account.secretary,
              ...('status' in override ? { status: override.status } : {}),
              ...('createdByAccountId' in override ? { createdByAccountId: account.secondSecretary } : {}),
              ...('requestedByAccountId' in override ? { requestedByAccountId: account.secretary } : {}),
            },
          });
        }),
      ).rejects.toThrow(RLS_VIOLATION);
    });

    it('keeps membership numbers unique per organization, ignoring case and spaces', async () => {
      await expect(
        addMember(account.secondSecretary, orgA, { membershipNumber: ' gr-100 ' }),
      ).rejects.toMatchObject({ code: 'P2002' });
      await expect(
        addMember(account.secretaryB, orgB, { membershipNumber: 'GR-100' }),
      ).resolves.toMatchObject({ id: expect.any(String) });
    });
  });

  describe('status transitions', () => {
    it('stops the creator approving their own record but lets another secretary approve', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await expect(setStatus(account.secretary, id, S.ACTIVE)).rejects.toThrow(
        /cannot decide it/,
      );
      await expect(setStatus(account.secondSecretary, id, S.ACTIVE)).resolves.toEqual({ count: 1 });
    });

    it('allows only the CH-06 lifecycle transitions, and TERMINATED is final', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await setStatus(account.secondSecretary, id, S.ACTIVE);

      await expect(setStatus(account.secretary, id, S.PENDING_APPROVAL)).rejects.toThrow(
        /cannot change from ACTIVE to PENDING_APPROVAL/,
      );
      await expect(setStatus(account.secretary, id, S.INACTIVE)).resolves.toEqual({ count: 1 });
      await expect(setStatus(account.secretary, id, S.ACTIVE)).resolves.toEqual({ count: 1 });
      await expect(setStatus(account.secretary, id, S.TERMINATED)).resolves.toEqual({ count: 1 });
      await expect(setStatus(account.secretary, id, S.ACTIVE)).rejects.toThrow(
        /cannot change from TERMINATED to ACTIVE/,
      );
      await expect(statusOf(id)).resolves.toBe(S.TERMINATED);
    });

    it.each([
      ['without the purpose flag', account.secretary, { purpose: false }],
      ['by an Organization Administrator', account.administrator, {}],
      ['by a secretary of another organization', account.secretaryB, { organizationId: orgB }],
    ])('does not change an active membership %s', async (_label, actor, options) => {
      const { id } = await addMember(account.secretary, orgA);
      await setStatus(account.secondSecretary, id, S.ACTIVE);
      await expect(setStatus(actor, id, S.INACTIVE, options)).resolves.toEqual({ count: 0 });
      await expect(statusOf(id)).resolves.toBe(S.ACTIVE);
    });

    it('serializes conflicting concurrent changes so only a valid sequence commits', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await setStatus(account.secondSecretary, id, S.ACTIVE);

      const second = runtimeClient();
      await second.$connect();
      let release!: () => void;
      const mayCommit = new Promise<void>((resolve) => {
        release = resolve;
      });
      let terminated!: () => void;
      const hasTerminated = new Promise<void>((resolve) => {
        terminated = resolve;
      });
      try {
        const first = inOrganization(account.secretary, orgA, async (transaction) => {
          const result = await transaction.membership.updateMany({
            where: { id },
            data: { status: S.TERMINATED, endedAt: new Date() },
          });
          terminated();
          await mayCommit;
          return result;
        });
        await hasTerminated;

        // A second connection, so the update reaches PostgreSQL and waits on
        // the row lock (the default client has a single connection).
        const conflicting = setStatus(account.secondSecretary, id, S.INACTIVE, { client: second }).then(
          () => 'committed',
          (error: unknown) => String(error),
        );
        // Wait until the second update is blocked on the first one's row lock.
        await expect
          .poll(async () => {
            const [row] = await setup.$queryRaw<Array<{ waiting: bigint }>>`
              SELECT count(*) AS waiting FROM pg_locks WHERE NOT granted
            `;
            return Number(row?.waiting ?? 0);
          }, { timeout: 4_000, interval: 50 })
          .toBeGreaterThan(0);

        release();
        await expect(first).resolves.toEqual({ count: 1 });
        await expect(conflicting).resolves.toMatch(/cannot change from TERMINATED to INACTIVE/);
        await expect(statusOf(id)).resolves.toBe(S.TERMINATED);
      } finally {
        release?.();
        await second.$disconnect();
      }
    });

    it('lets operator tooling override the transition table (break-glass)', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await expect(
        asOperator((transaction) =>
          transaction.membership.update({ where: { id }, data: { status: S.TERMINATED } }),
        ),
      ).resolves.toMatchObject({ status: S.TERMINATED });
    });
  });

  describe('corrections', () => {
    it('lets a secretary correct names in their organization only', async () => {
      const { personId } = await addMember(account.secretary, orgA, { givenName: 'Ruht' });
      const correct = (actor: string, organizationId: string) =>
        inOrganization(actor, organizationId, (transaction) =>
          transaction.person.updateMany({ where: { id: personId }, data: { givenName: 'Ruth' } }),
        );

      await expect(correct(account.secretaryB, orgB)).resolves.toEqual({ count: 0 });
      await expect(correct(account.administrator, orgA)).resolves.toEqual({ count: 0 });
      await expect(correct(account.secretary, orgA)).resolves.toEqual({ count: 1 });
    });

    it.each([
      ['the person on a membership', { personId: randomUUID() }],
      ['the creator of a membership', { createdByAccountId: randomUUID() }],
      ['the organization of a membership', { organizationId: randomUUID() }],
    ])('never lets the runtime role change %s', async (_label, data) => {
      const { id } = await addMember(account.secretary, orgA);
      await expect(
        inOrganization(account.secretary, orgA, (transaction) =>
          transaction.membership.updateMany({ where: { id }, data }),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('membership history', () => {
    const record = (
      actor: string,
      organizationId: string,
      membershipId: string,
      data: Partial<Prisma.MembershipHistoryUncheckedCreateInput>,
    ) =>
      inOrganization(actor, organizationId, (transaction) =>
        transaction.membershipHistory.create({
          data: {
            tenantId,
            organizationId,
            membershipId,
            event: 'STATUS_CHANGED',
            fromStatus: S.ACTIVE,
            toStatus: S.INACTIVE,
            reason: 'Moved away from the area',
            actorAccountId: actor,
            ...data,
          },
          select: { id: true },
        }),
      );

    it('records secretary actions and requires a reason for status changes and corrections', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await expect(record(account.secretary, orgA, id, {})).resolves.toEqual({ id: expect.any(String) });
      await expect(record(account.secretary, orgA, id, { reason: null })).rejects.toThrow(
        /membership_history_reason_required/,
      );
      // A correction must name what changed: JSON null and {} record nothing.
      for (const changes of [Prisma.JsonNull, {}]) {
        await expect(
          record(account.secretary, orgA, id, { event: 'CORRECTED', fromStatus: null, toStatus: null, changes }),
        ).rejects.toThrow(/membership_history_correction_shape/);
      }
      await expect(
        record(account.secretary, orgA, id, {
          event: 'CORRECTED',
          fromStatus: null,
          toStatus: null,
          changes: { givenName: { from: 'Ruht', to: 'Ruth' } },
          reason: 'Spelling corrected from baptism record',
        }),
      ).resolves.toEqual({ id: expect.any(String) });
    });

    it('denies history written by non-secretaries or attributed to someone else', async () => {
      const { id } = await addMember(account.secretary, orgA);
      await expect(record(account.administrator, orgA, id, {})).rejects.toThrow(RLS_VIOLATION);
      await expect(
        record(account.secretary, orgA, id, { actorAccountId: account.secondSecretary }),
      ).rejects.toThrow(RLS_VIOLATION);
    });

    it('is append-only and scoped to the organization', async () => {
      const { id } = await addMember(account.secretary, orgA);
      const entry = await record(account.secretary, orgA, id, {});

      await expect(
        inOrganization(account.secretary, orgA, (transaction) =>
          transaction.membershipHistory.updateMany({ where: { id: entry.id }, data: { reason: 'Rewritten' } }),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        inOrganization(account.secretary, orgA, (transaction) =>
          transaction.membershipHistory.deleteMany({ where: { id: entry.id } }),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        inOrganization(account.secretaryB, orgB, (transaction) =>
          transaction.membershipHistory.findMany({ where: { id: entry.id } }),
        ),
      ).resolves.toEqual([]);
    });
  });
});
