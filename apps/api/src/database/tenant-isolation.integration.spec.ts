import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  MembershipStatus,
  OrganizationRole,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { permissionsForRole } from '../authorization/permissions';
import { MembersService } from '../members/members.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const integrationTestsEnabled = Boolean(runtimeDatabaseUrl);

type DatabaseIdentity = {
  role: string;
  database_name: string;
  bypass_rls: boolean;
};

describe.skipIf(!integrationTestsEnabled)('tenant isolation (PostgreSQL)', () => {
  let runtime: PrismaService | undefined;
  let tenantIds: string[] = [];
  let organizationIds: string[] = [];

  beforeAll(async () => {
    if (!runtimeDatabaseUrl) {
      throw new Error('Tenant isolation test database URL is required.');
    }

    const isolatedRuntimeUrl = new URL(runtimeDatabaseUrl);
    isolatedRuntimeUrl.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({
      datasources: { db: { url: isolatedRuntimeUrl.toString() } },
    });

    await runtime.$connect();

    const [runtimeIdentity] = await runtime.$queryRaw<DatabaseIdentity[]>`
      SELECT current_user AS role,
             current_database() AS database_name,
             r.rolbypassrls AS bypass_rls
      FROM pg_roles AS r
      WHERE r.rolname = current_user
    `;

    if (!runtimeIdentity?.database_name.toLowerCase().endsWith('_test')) {
      throw new Error(
        'Tenant isolation tests require a dedicated *_test database.',
      );
    }
    if (runtimeIdentity.role !== 'church_erp_runtime' || runtimeIdentity.bypass_rls) {
      throw new Error(
        'Tenant isolation tests must use the restricted church_erp_runtime role.',
      );
    }

    tenantIds = [randomUUID(), randomUUID()];
    organizationIds = [randomUUID(), randomUUID()];
    // Tenants and organizations are created only by operator tooling: the
    // runtime role may not insert them (migration
    // 20261201140000_organization_management).
    const seeder = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    for (let index = 0; index < tenantIds.length; index += 1) {
      await seeder.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
        await transaction.tenant.create({
          data: {
            id: tenantIds[index],
            name: `Tenant isolation fixture ${randomUUID()}`,
            status: 'ACTIVE',
          },
        });
        await transaction.organization.create({
          data: {
            id: organizationIds[index],
            tenantId: tenantIds[index],
            name: `Organization isolation fixture ${randomUUID()}`,
            type: 'CHURCH',
            status: 'ACTIVE',
          },
        });
      });
    }
    await seeder.$disconnect();
  });

  afterAll(async () => {
    await runtime?.$disconnect();
  });

  it('forces row-level security on tenant-owned tables', async () => {
    const client = runtime!;
    const tables = await client.$queryRaw<
      Array<{ table_name: string; enabled: boolean; forced: boolean }>
    >`
      SELECT c.relname AS table_name,
             c.relrowsecurity AS enabled,
             c.relforcerowsecurity AS forced
      FROM pg_class AS c
      WHERE c.oid IN (
        '"public"."tenants"'::regclass,
        '"public"."organizations"'::regclass,
        '"public"."organization_assignments"'::regclass,
        '"public"."people"'::regclass,
        '"public"."account_person_links"'::regclass,
        '"public"."memberships"'::regclass
      )
    `;

    expect(tables).toHaveLength(6);
    expect(tables.every((table) => table.enabled && table.forced)).toBe(true);
  });

  it('returns no tenant-owned rows when no transaction context is set', async () => {
    const client = runtime!;
    const tenants = await client.tenant.findMany({
      where: { id: { in: tenantIds } },
    });
    const organizations = await client.organization.findMany({
      where: { id: { in: organizationIds } },
    });
    const assignments = await client.organizationAssignment.findMany();
    const people = await client.person.findMany();
    const personLinks = await client.accountPersonLink.findMany();
    const memberships = await client.membership.findMany();

    expect(tenants).toHaveLength(0);
    expect(organizations).toHaveLength(0);
    expect(assignments).toHaveLength(0);
    expect(people).toHaveLength(0);
    expect(personLinks).toHaveLength(0);
    expect(memberships).toHaveLength(0);
  });

  it('isolates sequential transactions when reusing one pooled connection', async () => {
    const client = runtime!;
    const firstTenantOrganizations = await client.withTenant(
      tenantIds[0],
      (transaction) => transaction.organization.findMany(),
    );
    const secondTenantOrganizations = await client.withTenant(
      tenantIds[1],
      (transaction) => transaction.organization.findMany(),
    );
    const firstTenantAgain = await client.withTenant(
      tenantIds[0],
      (transaction) => transaction.organization.findMany(),
    );

    expect(firstTenantOrganizations.map(({ id }) => id)).toEqual([
      organizationIds[0],
    ]);
    expect(secondTenantOrganizations.map(({ id }) => id)).toEqual([
      organizationIds[1],
    ]);
    expect(firstTenantAgain.map(({ id }) => id)).toEqual([organizationIds[0]]);
  });

  it('denies cross-tenant reads and writes', async () => {
    const client = runtime!;
    const foreignOrganization = organizationIds[1];

    await expect(
      client.withTenant(tenantIds[0], (transaction) =>
        transaction.organization.findUnique({
          where: { id: foreignOrganization },
        }),
      ),
    ).resolves.toBeNull();

    await expect(
      client.withTenant(tenantIds[0], (transaction) =>
        transaction.organization.create({
          data: {
            tenantId: tenantIds[1],
            name: 'Unauthorized cross-tenant organization',
            type: 'CHURCH',
          },
        }),
      ),
    ).rejects.toThrow();

    // Organizations are never deleted by the application, and only an
    // organization's own MFA Administrator may edit its profile, so these
    // match nothing (another tenant) or are refused outright.
    const updated = await client.withTenant(tenantIds[0], (transaction) =>
      transaction.organization.updateMany({
        where: { id: foreignOrganization },
        data: { name: 'Unauthorized update' },
      }),
    );
    expect(updated.count).toBe(0);
    for (const id of [foreignOrganization, organizationIds[0]]) {
      await expect(
        client.withTenant(tenantIds[0], (transaction) => transaction.organization.deleteMany({ where: { id } })),
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      client.withTenant(tenantIds[0], (transaction) =>
        transaction.organization.updateMany({ where: { id: organizationIds[0] }, data: { status: 'SUSPENDED' } }),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      client.withTenant(tenantIds[0], (transaction) =>
        transaction.tenant.create({ data: { name: 'Unauthorized tenant', status: 'ACTIVE' } }),
      ),
    ).rejects.toThrow(/permission denied/);
    const ownOrganizations = await client.withTenant(
      tenantIds[0],
      (transaction) => transaction.organization.findMany(),
    );
    expect(ownOrganizations.map(({ id }) => id)).toEqual([organizationIds[0]]);
  });

  it.skipIf(!setupDatabaseUrl)(
    'scopes member directory and self reads to the active organization and linked person',
    async () => {
      const setup = new PrismaClient({
        datasources: { db: { url: setupDatabaseUrl! } },
      });
      const staffAccountId = randomUUID();
      const memberAccountId = randomUUID();
      const otherOrganizationId = randomUUID();
      const staffPersonId = randomUUID();
      const memberPersonId = randomUUID();
      const staffMembershipId = randomUUID();
      const memberMembershipId = randomUUID();
      const otherOrganizationMembershipId = randomUUID();
      const rejectedMemberMembershipId = randomUUID();

      await setup.$connect();
      try {
        await setup.$transaction(async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;
          await transaction.$queryRaw`
            SELECT set_config('app.member_data_admin', 'true', true)
          `;
          await transaction.organization.create({
            data: {
              id: otherOrganizationId,
              tenantId: tenantIds[0],
              name: `Second organization ${randomUUID()}`,
              type: 'CONGREGATION',
              status: 'ACTIVE',
            },
          });
          await transaction.userAccount.createMany({
            data: [
              {
                id: staffAccountId,
                email: `member-staff-${randomUUID()}@example.test`,
                passwordHash: 'integration-test-hash',
                status: UserAccountStatus.ACTIVE,
                emailVerifiedAt: new Date(),
              },
              {
                id: memberAccountId,
                email: `member-self-${randomUUID()}@example.test`,
                passwordHash: 'integration-test-hash',
                status: UserAccountStatus.ACTIVE,
                emailVerifiedAt: new Date(),
              },
            ],
          });
          await transaction.organizationAssignment.create({
            data: {
              userAccountId: staffAccountId,
              organizationId: organizationIds[0],
              tenantId: tenantIds[0],
              role: OrganizationRole.MEMBERSHIP_SECRETARY,
            },
          });
          await transaction.person.createMany({
            data: [
              {
                id: staffPersonId,
                tenantId: tenantIds[0],
                givenName: 'Grace',
                familyName: 'Ndlovu',
              },
              {
                id: memberPersonId,
                tenantId: tenantIds[0],
                givenName: 'Sam',
                familyName: 'Phiri',
              },
            ],
          });
          await transaction.membership.createMany({
            data: [
              {
                id: staffMembershipId,
                tenantId: tenantIds[0],
                organizationId: organizationIds[0],
                personId: staffPersonId,
                membershipNumber: 'GR-001',
                status: MembershipStatus.ACTIVE,
              },
              {
                id: memberMembershipId,
                tenantId: tenantIds[0],
                organizationId: organizationIds[0],
                personId: memberPersonId,
                membershipNumber: 'GR-002',
                status: MembershipStatus.ACTIVE,
              },
              {
                id: otherOrganizationMembershipId,
                tenantId: tenantIds[0],
                organizationId: otherOrganizationId,
                personId: staffPersonId,
                status: MembershipStatus.INACTIVE,
              },
              {
                id: rejectedMemberMembershipId,
                tenantId: tenantIds[0],
                organizationId: otherOrganizationId,
                personId: memberPersonId,
                status: MembershipStatus.REJECTED,
              },
            ],
          });
          await transaction.accountPersonLink.create({
            data: {
              userAccountId: memberAccountId,
              personId: memberPersonId,
              tenantId: tenantIds[0],
            },
          });
        });

        const authorization = new OrganizationContextService(runtime!);
        const members = new MembersService(runtime!);
        const staffContext = await authorization.resolve(
          staffAccountId,
          organizationIds[0],
        );

        // A Membership Secretary can find and confirm their organization
        // (the web selection flow) without gaining organization.read.
        const secretaryOrganizations =
          await authorization.listAvailableOrganizations(staffAccountId);
        expect(secretaryOrganizations.map(({ id }) => id)).toEqual([
          organizationIds[0],
        ]);
        expect(staffContext.permissions).not.toContain('organization.read');
        await expect(authorization.describe(staffContext)).resolves.toMatchObject({
          organization: { id: organizationIds[0] },
          role: OrganizationRole.MEMBERSHIP_SECRETARY,
        });

        const staffDirectory = await members.listMembers(staffContext, {
          q: 'Grace Ndlovu',
          page: 1,
          pageSize: 10,
        });
        expect(staffDirectory.items.map(({ id }) => id)).toEqual([
          staffMembershipId,
        ]);

        const memberContext = await authorization.resolve(
          memberAccountId,
          organizationIds[0],
        );

        // Member self-service listing: only organizations where the linked
        // person has a non-rejected membership.
        const memberOrganizations =
          await authorization.listAvailableOrganizations(memberAccountId);
        expect(
          memberOrganizations.map(({ id, role }) => [id, role]),
        ).toEqual([[organizationIds[0], OrganizationRole.MEMBER]]);

        // The listing policy reveals nothing without its purpose flag, and
        // nothing outside the tenant set for the transaction.
        const withoutListingFlag = await runtime!.withTenantAndUserAccount(
          tenantIds[0],
          memberAccountId,
          async (transaction) => {
            await transaction.$queryRaw`
              SELECT set_config('app.linked_person_id', ${memberPersonId}, true)
            `;
            return transaction.membership.findMany({
              where: { personId: memberPersonId },
            });
          },
        );
        expect(withoutListingFlag).toEqual([]);
        const otherTenantListing = await runtime!.withTenantAndUserAccount(
          tenantIds[1],
          memberAccountId,
          async (transaction) => {
            await transaction.$queryRaw`
              SELECT set_config('app.linked_person_id', ${memberPersonId}, true)
            `;
            await transaction.$queryRaw`
              SELECT set_config('app.member_self_listing', 'true', true)
            `;
            return transaction.membership.findMany({
              where: { personId: memberPersonId },
            });
          },
        );
        expect(otherTenantListing).toEqual([]);
        const selfDirectory = await members.listMembers(memberContext, {});
        expect(selfDirectory.items.map(({ id }) => id)).toEqual([
          memberMembershipId,
        ]);
        await expect(
          members.getMember(memberContext, staffMembershipId),
        ).rejects.toThrow('Member was not found.');

        await expect(
          authorization.resolve(
            staffAccountId,
            otherOrganizationId,
          ),
        ).rejects.toThrow('Organization access is not authorized.');
        await expect(
          authorization.resolve(
            staffAccountId,
            organizationIds[1],
          ),
        ).rejects.toThrow('Organization access is not authorized.');

        const organizationIsolatedRecords =
          await runtime!.withTenantOrganizationAndUserAccount(
            tenantIds[0],
            otherOrganizationId,
            staffAccountId,
            (transaction) =>
              transaction.membership.findMany({
                where: { id: staffMembershipId },
              }),
          );
        expect(organizationIsolatedRecords).toEqual([]);

        const tenantIsolatedRecords =
          await runtime!.withTenantOrganizationAndUserAccount(
            tenantIds[1],
            organizationIds[1],
            staffAccountId,
            (transaction) =>
              transaction.membership.findMany({
                where: { id: staffMembershipId },
              }),
          );
        expect(tenantIsolatedRecords).toEqual([]);

        const unauthorizedMembershipUpdate =
          await runtime!.withTenantOrganizationAndUserAccount(
            tenantIds[0],
            organizationIds[0],
            staffAccountId,
            (transaction) =>
              transaction.membership.updateMany({
                where: { id: staffMembershipId },
                data: { status: MembershipStatus.INACTIVE },
              }),
          );
        expect(unauthorizedMembershipUpdate.count).toBe(0);
      } finally {
        await setup.$transaction(async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;
          await transaction.$queryRaw`
            SELECT set_config('app.member_data_admin', 'true', true)
          `;
          await transaction.accountPersonLink.deleteMany({
            where: { userAccountId: memberAccountId },
          });
          await transaction.membership.deleteMany({
            where: {
              id: {
                in: [
                  staffMembershipId,
                  memberMembershipId,
                  otherOrganizationMembershipId,
                  rejectedMemberMembershipId,
                ],
              },
            },
          });
          await transaction.person.deleteMany({
            where: { id: { in: [staffPersonId, memberPersonId] } },
          });
          await transaction.organizationAssignment.deleteMany({
            where: { userAccountId: staffAccountId },
          });
          await transaction.organization.deleteMany({
            where: { id: otherOrganizationId },
          });
          await transaction.userAccount.deleteMany({
            where: { id: { in: [staffAccountId, memberAccountId] } },
          });
        });
        await setup.$disconnect();
      }
    },
    120_000,
  );

  it.skipIf(!setupDatabaseUrl)(
    'authorizes only active assignments and enforces first-admin bootstrap controls',
    async () => {
      const setup = new PrismaClient({
        datasources: { db: { url: setupDatabaseUrl! } },
      });
      const authorization = new OrganizationContextService(runtime!);
      const userAccountIds = [randomUUID(), randomUUID(), randomUUID()];
      const organizationToTenant = [
        { organizationId: organizationIds[0], tenantId: tenantIds[0] },
        { organizationId: organizationIds[1], tenantId: tenantIds[1] },
      ];
      const operator = 'tenant-isolation-integration-test';
      const scriptPath = resolve(
        __dirname,
        '..',
        '..',
        'scripts',
        'bootstrap-first-organization-admin.ts',
      );
      const tsNodePath = resolve(
        __dirname,
        '..',
        '..',
        '..',
        '..',
        'node_modules',
        'ts-node',
        'dist',
        'bin.js',
      );

      const runBootstrap = (
        userAccountId: string,
        organizationId: string,
      ) =>
        spawnSync(
          process.execPath,
          [
            tsNodePath,
            scriptPath,
            '--user-account-id',
            userAccountId,
            '--organization-id',
            organizationId,
            '--operator',
            operator,
            '--confirm-first-admin',
          ],
          {
            cwd: resolve(__dirname, '..', '..', '..', '..'),
            encoding: 'utf8',
            env: {
              ...process.env,
              DIRECT_DATABASE_URL: setupDatabaseUrl,
            },
            timeout: 30_000,
          },
        );

      await setup.$connect();
      try {
        await setup.$transaction(async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;

          for (const { organizationId, tenantId } of organizationToTenant) {
            await transaction.organization.update({
              where: { id: organizationId },
              data: { status: 'ACTIVE' },
            });
            await transaction.tenant.update({
              where: { id: tenantId },
              data: { status: 'ACTIVE' },
            });
          }

          for (const [index, userAccountId] of userAccountIds.entries()) {
            await transaction.userAccount.create({
              data: {
                id: userAccountId,
                email: `assignment-${randomUUID()}@example.test`,
                passwordHash: 'integration-test-hash',
                status: UserAccountStatus.ACTIVE,
                emailVerifiedAt: new Date(),
              },
            });
            if (index < 2) {
              await transaction.mfaCredential.create({
                data: {
                  userAccountId,
                  encryptedSecret: 'integration-test-encrypted-secret',
                  enabledAt: new Date(),
                },
              });
            }
          }

          await transaction.userSession.create({
            data: {
              userAccountId: userAccountIds[0],
              tokenHash: randomBytes(32).toString('hex'),
              idleTimeoutSeconds: 900,
              idleExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
              absoluteExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
        });

        const successfulBootstrap = runBootstrap(
          userAccountIds[0],
          organizationIds[0],
        );
        expect(successfulBootstrap.status, successfulBootstrap.stderr).toBe(0);

        const available = await authorization.listAvailableOrganizations(
          userAccountIds[0],
        );
        expect(available.map(({ id }) => id)).toEqual([organizationIds[0]]);

        await expect(
          authorization.resolve(userAccountIds[0], organizationIds[0]),
        ).resolves.toMatchObject({
          organizationId: organizationIds[0],
          tenantId: tenantIds[0],
          role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
          personId: null,
          // The exact list is pinned by the golden matrix (permissions.spec.ts);
          // this test proves the database resolves the bootstrapped role.
          permissions: permissionsForRole(OrganizationRole.ORGANIZATION_ADMINISTRATOR),
        });
        await expect(
          authorization.resolve(userAccountIds[0], organizationIds[1]),
        ).rejects.toThrow('Organization access is not authorized.');

        const duplicateBootstrap = runBootstrap(
          userAccountIds[1],
          organizationIds[0],
        );
        expect(duplicateBootstrap.status).not.toBe(0);
        expect(duplicateBootstrap.stderr).toContain(
          'An active organization administrator already exists',
        );

        const unprotectedBootstrap = runBootstrap(
          userAccountIds[2],
          organizationIds[1],
        );
        expect(unprotectedBootstrap.status).not.toBe(0);
        expect(unprotectedBootstrap.stderr).toContain(
          'must be active, email-verified, and enrolled in MFA',
        );

        await setup.$transaction(async (transaction) => {
          await transaction.$queryRaw`
            SELECT set_config('app.assignment_admin', 'true', true)
          `;
          await transaction.organizationAssignment.updateMany({
            where: {
              userAccountId: userAccountIds[0],
              organizationId: organizationIds[0],
            },
            data: { revokedAt: new Date() },
          });
        });

        await expect(
          authorization.resolve(userAccountIds[0], organizationIds[0]),
        ).rejects.toThrow('Organization access is not authorized.');
        await expect(
          authorization.listAvailableOrganizations(userAccountIds[0]),
        ).resolves.toEqual([]);

        const session = await setup.userSession.findFirstOrThrow({
          where: { userAccountId: userAccountIds[0] },
          select: { revokedAt: true },
        });
        expect(session.revokedAt).not.toBeNull();

        const auditEvent = await setup.auditEvent.findFirst({
          where: {
            eventType: 'organization.assignment.first_admin_bootstrapped',
            organizationId: organizationIds[0],
          },
          select: { id: true },
        });
        expect(auditEvent).not.toBeNull();
      } finally {
        try {
          await setup.$transaction(async (transaction) => {
            await transaction.$queryRaw`
              SELECT set_config('app.assignment_admin', 'true', true)
            `;
            await transaction.auditEvent.deleteMany({
              where: { organizationId: { in: organizationIds } },
            });
            await transaction.organizationAssignment.deleteMany({
              where: { userAccountId: { in: userAccountIds } },
            });
            await transaction.userSession.deleteMany({
              where: { userAccountId: { in: userAccountIds } },
            });
            await transaction.mfaCredential.deleteMany({
              where: { userAccountId: { in: userAccountIds } },
            });
            await transaction.organization.deleteMany({
              where: { id: { in: organizationIds } },
            });
            await transaction.tenant.deleteMany({
              where: { id: { in: tenantIds } },
            });
            await transaction.userAccount.deleteMany({
              where: { id: { in: userAccountIds } },
            });
          });
        } finally {
          await setup.$disconnect();
        }
      }
    },
    120_000,
  );
});
