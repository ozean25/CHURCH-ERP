import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/**
 * PostgreSQL enforcement of organization management (migration
 * 20261201140000_organization_management; DEC-112 to DEC-115).
 */
describe.skipIf(!enabled)('organization management (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const church = randomUUID();
  const otherChurch = randomUUID(); // same tenant, unrelated
  const foreignChurch = randomUUID(); // another tenant
  const runId = randomUUID().slice(0, 8);
  const account = {
    administrator: randomUUID(),
    administratorWithoutMfa: randomUUID(),
    pastor: randomUUID(),
    secretary: randomUUID(),
    auditor: randomUUID(),
    member: randomUUID(),
    unassigned: randomUUID(),
    foreignAdministrator: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor, account.foreignAdministrator];
  const created: string[] = [];

  const inOrganization = <T>(
    actor: string,
    organizationId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { purpose?: boolean; tenant?: string } = {},
  ) =>
    runtime.withTenantOrganizationAndUserAccount(options.tenant ?? tenantId, organizationId, actor, async (transaction) => {
      if (options.purpose !== false) {
        await transaction.$queryRaw`SELECT set_config('app.organization_action', 'true', true)`;
      }
      return operation(transaction);
    });

  const editProfile = (actor: string, data: Prisma.OrganizationUpdateManyMutationInput, organizationId: string = church, purpose = true) =>
    inOrganization(actor, organizationId, (transaction) => transaction.organization.updateMany({ where: { id: organizationId }, data }), {
      purpose,
    });

  const createUnit = (actor: string, name: string, type: string, organizationId: string = church, purpose = true) =>
    inOrganization(
      actor,
      organizationId,
      async (transaction) => {
        const [row] = await transaction.$queryRaw<Array<{ id: string }>>`
          SELECT "app_create_organization_unit"(${name}, ${type}::"OrganizationType", 'Africa/Lusaka') AS id
        `;
        created.push(row.id);
        return row.id;
      },
      { purpose },
    );

  const relationshipsSeenBy = (actor: string, organizationId: string) =>
    inOrganization(
      actor,
      organizationId,
      (transaction) =>
        transaction.organizationRelationship.findMany({ select: { childOrganizationId: true, relationshipType: true } }),
      { purpose: false },
    );

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);

    await asOperator(async (transaction) => {
      await transaction.tenant.createMany({
        data: [
          { id: tenantId, name: `Org management ${runId}`, status: 'ACTIVE' },
          { id: otherTenantId, name: `Org management other ${runId}`, status: 'ACTIVE' },
        ],
      });
      await transaction.organization.createMany({
        data: [
          { id: church, tenantId, name: `Grace ${runId}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: otherChurch, tenantId, name: `Hope ${runId}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: foreignChurch, tenantId: otherTenantId, name: `Faith ${runId}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `org-management-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: withMfa.map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.administrator, organizationId: church, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { userAccountId: account.administratorWithoutMfa, organizationId: church, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { userAccountId: account.pastor, organizationId: church, tenantId, role: R.PASTOR_CHURCH_LEADER },
          { userAccountId: account.secretary, organizationId: church, tenantId, role: R.MEMBERSHIP_SECRETARY },
          { userAccountId: account.auditor, organizationId: church, tenantId, role: R.READ_ONLY_AUDITOR },
          { userAccountId: account.foreignAdministrator, organizationId: foreignChurch, tenantId: otherTenantId, role: R.ORGANIZATION_ADMINISTRATOR },
        ],
      });
      const personId = randomUUID();
      await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Org member' } });
      await transaction.membership.create({
        data: { id: randomUUID(), tenantId, organizationId: church, personId, status: MembershipStatus.ACTIVE },
      });
      await transaction.accountPersonLink.create({ data: { userAccountId: account.member, personId, tenantId } });
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        const tenants = [tenantId, otherTenantId];
        await transaction.organizationRelationship.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.accountPersonLink.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.membership.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.person.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: withMfa } } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId: { in: tenants } } });
        await transaction.tenant.deleteMany({ where: { id: { in: tenants } } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  }, 60_000);

  describe('profile (DEC-112)', () => {
    it("lets the church's MFA Administrator edit its profile and time zone", async () => {
      await expect(
        editProfile(account.administrator, {
          name: `Grace Fellowship ${runId}`,
          contactEmail: 'office@grace.example',
          contactPhone: '+260 97 123 4567',
          address: 'Plot 12, Great East Road, Lusaka',
          timezone: 'Africa/Harare',
        }),
      ).resolves.toEqual({ count: 1 });
      const stored = await asOperator((transaction) => transaction.organization.findUniqueOrThrow({ where: { id: church } }));
      expect(stored).toMatchObject({ contactEmail: 'office@grace.example', timezone: 'Africa/Harare' });
    });

    it.each([
      ['a Pastor', account.pastor],
      ['a Membership Secretary', account.secretary],
      ['an Auditor', account.auditor],
      ['an Administrator without MFA', account.administratorWithoutMfa],
      ['a member', account.member],
    ])('%s cannot edit it', async (_label, actor) => {
      await expect(editProfile(actor, { name: 'Changed' })).resolves.toEqual({ count: 0 });
    });

    it('needs the purpose flag, reaches only the selected organization, and never status or type', async () => {
      await expect(editProfile(account.administrator, { name: 'No flag' }, church, false)).resolves.toEqual({ count: 0 });
      // Selected organization is the church; another church of the tenant is untouched.
      await expect(
        inOrganization(account.administrator, church, (transaction) =>
          transaction.organization.updateMany({ where: { id: otherChurch }, data: { name: 'Taken over' } }),
        ),
      ).resolves.toEqual({ count: 0 });
      await expect(editProfile(account.administrator, { status: 'SUSPENDED' })).rejects.toThrow(/permission denied/);
      await expect(editProfile(account.administrator, { type: 'DENOMINATION' })).rejects.toThrow(/permission denied/);
    });

    it('validates the time zone, email, phone and name', async () => {
      await expect(editProfile(account.administrator, { timezone: 'Mars/Olympus' })).rejects.toThrow(/Unknown time zone/);
      await expect(editProfile(account.administrator, { contactEmail: 'not-an-email' })).rejects.toThrow(/organizations_contact_email_check/);
      await expect(editProfile(account.administrator, { contactPhone: 'call us' })).rejects.toThrow(/organizations_contact_phone_check/);
      await expect(editProfile(account.administrator, { name: 'x' })).rejects.toThrow(/organizations_name_check/);
    }, 30_000);
  });

  describe('branches and congregations (DEC-113)', () => {
    it("creates a branch with its relationship and the creator as first administrator", async () => {
      const branch = await createUnit(account.administrator, `Kabwata branch ${runId}`, 'BRANCH');
      const [organization, relationship, assignment] = await asOperator((transaction) =>
        Promise.all([
          transaction.organization.findUniqueOrThrow({ where: { id: branch } }),
          transaction.organizationRelationship.findFirstOrThrow({ where: { childOrganizationId: branch } }),
          transaction.organizationAssignment.findFirstOrThrow({ where: { organizationId: branch } }),
        ]),
      );
      expect(organization).toMatchObject({ tenantId, type: 'BRANCH', status: 'ACTIVE', timezone: 'Africa/Lusaka' });
      expect(relationship).toMatchObject({
        parentOrganizationId: church,
        relationshipType: 'OPERATES_BRANCH',
        createdByAccountId: account.administrator,
        endedAt: null,
      });
      expect(assignment).toMatchObject({ userAccountId: account.administrator, role: R.ORGANIZATION_ADMINISTRATOR, revokedAt: null });

      const congregation = await createUnit(account.administrator, `Chelston congregation ${runId}`, 'CONGREGATION');
      const congregationRelationship = await asOperator((transaction) =>
        transaction.organizationRelationship.findFirstOrThrow({ where: { childOrganizationId: congregation } }),
      );
      expect(congregationRelationship.relationshipType).toBe('CONTAINS_CONGREGATION');
    });

    it.each([
      ['a Pastor', account.pastor],
      ['a Membership Secretary', account.secretary],
      ['an Administrator without MFA', account.administratorWithoutMfa],
      ['a member', account.member],
    ])('refuses %s', async (_label, actor) => {
      await expect(createUnit(actor, `Refused ${randomUUID().slice(0, 6)}`, 'BRANCH')).rejects.toThrow(
        /Only an Organization Administrator/,
      );
    });

    it('refuses without the purpose flag, other types, a taken name and a non-church parent', async () => {
      await expect(createUnit(account.administrator, `No flag ${runId}`, 'BRANCH', church, false)).rejects.toThrow(
        /organization action flag/,
      );
      await expect(createUnit(account.administrator, `Diocese ${runId}`, 'DENOMINATION')).rejects.toThrow(
        /Only branches and congregations/,
      );
      await expect(createUnit(account.administrator, `  KABWATA   branch ${runId} `, 'BRANCH')).rejects.toThrow(/already exists/);
      // The administrator also administers the branch, but a branch cannot have branches.
      const branch = created[0];
      await expect(createUnit(account.administrator, `Sub-branch ${runId}`, 'BRANCH', branch)).rejects.toThrow(
        /created under an active church/,
      );
    });

    it('shows relationships from either side to those who belong there, and to no one else', async () => {
      const fromParent = await relationshipsSeenBy(account.administrator, church);
      expect(fromParent.map(({ relationshipType }) => relationshipType).sort()).toEqual([
        'CONTAINS_CONGREGATION',
        'OPERATES_BRANCH',
      ]);
      await expect(relationshipsSeenBy(account.pastor, church)).resolves.toHaveLength(2);
      await expect(relationshipsSeenBy(account.member, church)).resolves.toHaveLength(2);
      await expect(relationshipsSeenBy(account.administrator, created[0])).resolves.toEqual([
        { childOrganizationId: created[0], relationshipType: 'OPERATES_BRANCH' },
      ]);
      await expect(relationshipsSeenBy(account.unassigned, church)).resolves.toEqual([]);
      await expect(relationshipsSeenBy(account.pastor, otherChurch)).resolves.toEqual([]);
      await expect(
        inOrganization(account.foreignAdministrator, church, (transaction) => transaction.organizationRelationship.findMany(), {
          tenant: otherTenantId,
          purpose: false,
        }),
      ).resolves.toEqual([]);
    });

    it("grants the parent's other staff nothing inside a branch (DEC-114)", async () => {
      const contexts = new OrganizationContextService(runtime);
      const branch = created[0];
      // The creator administers both…
      await expect(contexts.resolve(account.administrator, branch)).resolves.toMatchObject({
        organizationId: branch,
        role: R.ORGANIZATION_ADMINISTRATOR,
      });
      // …the church's Pastor and Secretary have no assignment there.
      for (const actor of [account.pastor, account.secretary]) {
        await expect(contexts.resolve(actor, branch)).rejects.toThrow('Organization access is not authorized.');
      }
    });
  });
});
