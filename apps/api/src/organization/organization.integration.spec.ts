import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { OrganizationService, TIME_ZONE_MESSAGE, UNIT_NAME_TAKEN_MESSAGE, UNIT_PARENT_MESSAGE } from './organization.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/** Organization management end to end through the real resolver and service (DEC-112 to DEC-114). */
describe.skipIf(!enabled)('organization API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let organizations: OrganizationService;
  let contexts: OrganizationContextService;

  const runId = randomUUID().slice(0, 8);
  const tenantId = randomUUID();
  const church = randomUUID();
  const account = { administrator: randomUUID(), secretary: randomUUID(), member: randomUUID() };
  const ctx = {} as Record<keyof typeof account, OrganizationContext>;
  let branchId = '';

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
    organizations = new OrganizationService(runtime, new AuditService(runtime));
    contexts = new OrganizationContextService(runtime);

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Organization API ${runId}`, status: 'ACTIVE' } });
      await transaction.organization.create({
        data: { id: church, tenantId, name: `Grace ${runId}`, type: 'CHURCH', status: 'ACTIVE', timezone: 'Africa/Lusaka' },
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `organization-api-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.create({ data: { userAccountId: account.administrator, encryptedSecret: 'test', enabledAt: new Date() } });
      await transaction.organizationAssignment.createMany({
        data: [
          { userAccountId: account.administrator, organizationId: church, tenantId, role: R.ORGANIZATION_ADMINISTRATOR },
          { userAccountId: account.secretary, organizationId: church, tenantId, role: R.MEMBERSHIP_SECRETARY },
        ],
      });
      const personId = randomUUID();
      await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Organization member' } });
      await transaction.membership.create({
        data: { id: randomUUID(), tenantId, organizationId: church, personId, status: MembershipStatus.ACTIVE },
      });
      await transaction.accountPersonLink.create({ data: { userAccountId: account.member, personId, tenantId } });
    });
    for (const key of Object.keys(account) as Array<keyof typeof account>) {
      ctx[key] = await contexts.resolve(account[key], church);
    }
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.organizationRelationship.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.accountPersonLink.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: account.administrator } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  }, 60_000);

  it('shows staff the full profile and members the name only', async () => {
    await expect(organizations.profile(ctx.administrator)).resolves.toMatchObject({ name: `Grace ${runId}`, type: 'CHURCH', canEdit: true });
    await expect(organizations.profile(ctx.secretary)).resolves.toMatchObject({ timezone: 'Africa/Lusaka', canEdit: false });
    await expect(organizations.profile(ctx.member)).resolves.toEqual({ id: church, name: `Grace ${runId}`, canEdit: false });
  });

  it('lets the Administrator edit only what changed, and checks the time zone', async () => {
    const updated = await organizations.updateProfile(ctx.administrator, {
      contactEmail: 'office@grace.example',
      contactPhone: '+260 97 123 4567',
      address: 'Plot 12, Great East Road, Lusaka',
      timezone: 'Africa/Harare',
    });
    expect(updated).toMatchObject({ contactEmail: 'office@grace.example', timezone: 'Africa/Harare' });
    await expect(organizations.updateProfile(ctx.administrator, { timezone: 'Africa/Harare' })).rejects.toThrow(
      'The change does not alter anything.',
    );
    await expect(organizations.updateProfile(ctx.administrator, { timezone: 'Mars/Olympus' })).rejects.toThrow(
      new BadRequestException(TIME_ZONE_MESSAGE),
    );
    await expect(organizations.updateProfile(ctx.secretary, { name: 'Taken over' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates a branch: the Administrator can open it, other staff see it but cannot enter', async () => {
    const result = await organizations.createUnit(ctx.administrator, { name: `Kabwata ${runId}`, type: 'BRANCH' });
    branchId = result.createdId;
    expect(result.units).toEqual([
      { id: branchId, name: `Kabwata ${runId}`, type: 'BRANCH', status: 'ACTIVE', youHaveAccess: true },
    ]);
    const branch = await asOperator((transaction) => transaction.organization.findUniqueOrThrow({ where: { id: branchId } }));
    // The church's (edited) time zone is the default.
    expect(branch.timezone).toBe('Africa/Harare');

    const secretaryView = await organizations.units(ctx.secretary);
    expect(secretaryView).toMatchObject({ canCreate: false, units: [{ id: branchId, youHaveAccess: false }] });
    await expect(contexts.resolve(account.secretary, branchId)).rejects.toThrow('Organization access is not authorized.');
    await expect(organizations.units(ctx.member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(organizations.createUnit(ctx.secretary, { name: 'Refused', type: 'BRANCH' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('refuses a duplicate name and a unit under a branch; a branch shows its church', async () => {
    await expect(
      organizations.createUnit(ctx.administrator, { name: `kabwata ${runId}`, type: 'CONGREGATION' }),
    ).rejects.toThrow(new ConflictException(UNIT_NAME_TAKEN_MESSAGE));

    const inBranch = await contexts.resolve(account.administrator, branchId);
    await expect(organizations.units(inBranch)).resolves.toMatchObject({
      canCreate: false,
      parent: { id: church, type: 'CHURCH', youHaveAccess: true },
      units: [],
    });
    await expect(organizations.createUnit(inBranch, { name: `Sub ${runId}`, type: 'BRANCH' })).rejects.toThrow(
      new ConflictException(UNIT_PARENT_MESSAGE),
    );
  });

  it('audits the profile change and the new unit', async () => {
    const events = await setup.auditEvent.findMany({
      where: { tenantId, eventType: { startsWith: 'organization.' } },
      select: { eventType: true, actorAccountId: true, targetId: true, metadata: true },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map(({ eventType }) => eventType)).toEqual(['organization.profile.updated', 'organization.unit.created']);
    expect(events[0].metadata).toMatchObject({ previousTimeZone: 'Africa/Lusaka', timeZone: 'Africa/Harare' });
    expect(events[1]).toMatchObject({ actorAccountId: account.administrator, targetId: branchId });
  });
});
