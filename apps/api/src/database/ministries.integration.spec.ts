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
const R = OrganizationRole;

/**
 * PostgreSQL enforcement of ministries (migration 20261201120000_ministries;
 * DEC-102 to DEC-104), exercised through the restricted runtime role.
 */
describe.skipIf(!enabled)('ministries (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    administrator: randomUUID(),
    administratorWithoutMfa: randomUUID(),
    pastor: randomUUID(),
    secretary: randomUUID(),
    auditor: randomUUID(),
    ministryLeader: randomUUID(),
    treasurer: randomUUID(),
    member: randomUUID(),
    unassigned: randomUUID(),
    secretaryB: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor];
  const member = {
    linked: randomUUID(), // the person linked to account.member
    active: randomUUID(),
    inactive: randomUUID(),
    terminated: randomUUID(),
    pending: randomUUID(),
    toTerminate: randomUUID(),
    otherOrganization: randomUUID(),
  };

  const asRole = <T>(
    actor: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { organizationId?: string; purpose?: boolean } = {},
  ) =>
    runtime.withTenantOrganizationAndUserAccount(
      tenantId,
      options.organizationId ?? orgA,
      actor,
      async (transaction) => {
        if (options.purpose !== false) {
          await transaction.$queryRaw`SELECT set_config('app.ministry_action', 'true', true)`;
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

  let counter = 0;
  const createMinistry = (
    actor: string,
    options: { name?: string; organizationId?: string; purpose?: boolean; createdBy?: string } = {},
  ) => {
    const id = randomUUID();
    return asRole(
      actor,
      async (transaction) => {
        // No RETURNING: the creator may read it, but a uniform shape keeps
        // the helper usable for roles whose create is refused.
        await transaction.ministry.createMany({
          data: {
            id,
            tenantId,
            organizationId: options.organizationId ?? orgA,
            name: options.name ?? `Ministry ${++counter}`,
            createdByAccountId: options.createdBy ?? actor,
          },
        });
        return id;
      },
      options,
    );
  };

  const nameLeader = (actor: string, ministryId: string, leader: string, purpose = true) =>
    asRole(
      actor,
      (transaction) =>
        transaction.ministryLeader.createMany({
          data: { tenantId, organizationId: orgA, ministryId, userAccountId: leader, assignedByAccountId: actor },
        }),
      { purpose },
    );

  const addParticipant = (actor: string, ministryId: string, membershipId: string, organizationId = orgA) =>
    asRole(
      actor,
      (transaction) =>
        transaction.ministryParticipant.createMany({
          data: { tenantId, organizationId, ministryId, membershipId, addedByAccountId: actor },
        }),
      { organizationId },
    );

  const visibleMinistries = (actor: string, organizationId = orgA) =>
    asRole(
      actor,
      async (transaction) =>
        (await transaction.ministry.findMany({ select: { id: true } })).map(({ id }) => id),
      { organizationId, purpose: false },
    );

  const visibleParticipants = (actor: string, ministryId: string) =>
    asRole(
      actor,
      async (transaction) =>
        (
          await transaction.ministryParticipant.findMany({
            where: { ministryId, removedAt: null },
            select: { membershipId: true },
          })
        ).map(({ membershipId }) => membershipId),
      { purpose: false },
    );

  const participantCount = (actor: string, ministryId: string) =>
    asRole(
      actor,
      async (transaction) => {
        const [row] = await transaction.$queryRaw<Array<{ count: number | null }>>`
          SELECT "ministry_participant_count"(${ministryId}::uuid) AS count
        `;
        return row.count;
      },
      { purpose: false },
    );

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) {
      throw new Error('Ministry tests require a *_test database.');
    }

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Ministries ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Ministries A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Ministries B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `ministries-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: withMfa.map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      const assign = (userAccountId: string, role: OrganizationRole, organizationId = orgA) => ({
        userAccountId,
        organizationId,
        tenantId,
        role,
      });
      await transaction.organizationAssignment.createMany({
        data: [
          assign(account.administrator, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.administratorWithoutMfa, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.pastor, R.PASTOR_CHURCH_LEADER),
          assign(account.secretary, R.MEMBERSHIP_SECRETARY),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.ministryLeader, R.MINISTRY_LEADER),
          assign(account.treasurer, R.TREASURER),
          assign(account.secretaryB, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });
      const statuses: Array<[string, MembershipStatus, string]> = [
        [member.linked, MembershipStatus.ACTIVE, orgA],
        [member.active, MembershipStatus.ACTIVE, orgA],
        [member.inactive, MembershipStatus.INACTIVE, orgA],
        [member.terminated, MembershipStatus.TERMINATED, orgA],
        [member.pending, MembershipStatus.PENDING_APPROVAL, orgA],
        [member.toTerminate, MembershipStatus.ACTIVE, orgA],
        [member.otherOrganization, MembershipStatus.ACTIVE, orgB],
      ];
      for (const [id, status, organizationId] of statuses) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Participant' } });
        await transaction.membership.create({
          data: {
            id,
            tenantId,
            organizationId,
            personId,
            status,
            ...(status === MembershipStatus.TERMINATED ? { endedAt: new Date() } : {}),
          },
        });
        if (id === member.linked) {
          await transaction.accountPersonLink.create({
            data: { userAccountId: account.member, personId, tenantId },
          });
        }
      }
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.ministryParticipant.deleteMany({ where: { tenantId } });
        await transaction.ministryLeader.deleteMany({ where: { tenantId } });
        await transaction.ministry.deleteMany({ where: { tenantId } });
        await transaction.membershipHistory.deleteMany({ where: { tenantId } });
        await transaction.accountPersonLink.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: withMfa } } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  }, 60_000);

  describe('creating, renaming and archiving (DEC-104)', () => {
    it.each([
      ['an Organization Administrator', account.administrator],
      ['a Pastor', account.pastor],
    ])('%s may create a ministry', async (_label, actor) => {
      const id = await createMinistry(actor);
      await expect(visibleMinistries(actor)).resolves.toContain(id);
    });

    it.each([
      ['a Membership Secretary', account.secretary],
      ['an Auditor', account.auditor],
      ['a Ministry Leader', account.ministryLeader],
      ['a Treasurer', account.treasurer],
      ['an Administrator without MFA', account.administratorWithoutMfa],
      ['an account with no role', account.unassigned],
    ])('%s may not create a ministry', async (_label, actor) => {
      await expect(createMinistry(actor)).rejects.toThrow(RLS_VIOLATION);
    });

    it('needs the purpose flag and the creator recorded as the caller', async () => {
      await expect(createMinistry(account.pastor, { purpose: false })).rejects.toThrow(RLS_VIOLATION);
      await expect(createMinistry(account.pastor, { createdBy: account.administrator })).rejects.toThrow(
        RLS_VIOLATION,
      );
    });

    it('refuses a second current ministry with the same name in any letter case; archiving frees it', async () => {
      const name = `Choir ${randomUUID().slice(0, 8)}`;
      const first = await createMinistry(account.pastor, { name });
      await expect(createMinistry(account.administrator, { name: `  ${name.toUpperCase()} ` })).rejects.toThrow(
        /ministries_org_name_active_key|Unique constraint/,
      );
      // The same name is fine in another organization's scope… of this tenant.
      await asRole(account.pastor, (transaction) =>
        transaction.ministry.updateMany({
          where: { id: first },
          data: { archivedAt: new Date(), archivedByAccountId: account.pastor },
        }),
      );
      await expect(createMinistry(account.administrator, { name })).resolves.toEqual(expect.any(String));
    });

    it('renames a current ministry; an archived ministry is final', async () => {
      const id = await createMinistry(account.administrator);
      const rename = (actor: string, name: string) =>
        asRole(actor, (transaction) => transaction.ministry.updateMany({ where: { id }, data: { name } }));
      await expect(rename(account.pastor, `Renamed ${randomUUID().slice(0, 6)}`)).resolves.toEqual({ count: 1 });
      // A secretary's update matches no row it may change.
      await expect(rename(account.secretary, 'Secretary rename')).resolves.toEqual({ count: 0 });
      // Archiving must name the caller as the archiver.
      await expect(
        asRole(account.pastor, (transaction) =>
          transaction.ministry.updateMany({
            where: { id },
            data: { archivedAt: new Date(), archivedByAccountId: account.administrator },
          }),
        ),
      ).rejects.toThrow(RLS_VIOLATION);
      await asRole(account.pastor, (transaction) =>
        transaction.ministry.updateMany({
          where: { id },
          data: { archivedAt: new Date(), archivedByAccountId: account.pastor },
        }),
      );
      await expect(rename(account.pastor, 'After archive')).resolves.toEqual({ count: 0 });
      await expect(
        asRole(account.pastor, (transaction) =>
          transaction.ministry.updateMany({ where: { id }, data: { archivedAt: null, archivedByAccountId: null } }),
        ),
      ).resolves.toEqual({ count: 0 });
      await expect(nameLeader(account.pastor, id, account.secretary)).rejects.toThrow(/archived ministry/);
      await expect(addParticipant(account.pastor, id, member.active)).rejects.toThrow(/archived ministry/);
    });

    it('never lets the application delete ministries, leaders or participants', async () => {
      const id = await createMinistry(account.pastor);
      for (const table of ['ministries', 'ministry_leaders', 'ministry_participants']) {
        await expect(
          asRole(account.pastor, (transaction) =>
            transaction.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "id" = $1::uuid`, id),
          ),
        ).rejects.toThrow(/permission denied/);
      }
    });
  });

  describe('who sees which ministries (DEC-103)', () => {
    it('shows every ministry to Administrators, Pastors, Secretaries and Auditors, none to others', async () => {
      const id = await createMinistry(account.pastor);
      for (const actor of [account.administrator, account.pastor, account.secretary, account.auditor]) {
        await expect(visibleMinistries(actor)).resolves.toContain(id);
      }
      for (const actor of [
        account.ministryLeader,
        account.treasurer,
        account.administratorWithoutMfa,
        account.unassigned,
        account.member,
      ]) {
        await expect(visibleMinistries(actor)).resolves.not.toContain(id);
      }
      await expect(visibleMinistries(account.secretaryB, orgB)).resolves.not.toContain(id);
    });

    it('shows a leader and a participant the ministries they lead or take part in', async () => {
      const led = await createMinistry(account.pastor);
      const joined = await createMinistry(account.pastor);
      const other = await createMinistry(account.pastor);
      await nameLeader(account.pastor, led, account.ministryLeader);
      await addParticipant(account.pastor, joined, member.linked);

      const leaderSees = await visibleMinistries(account.ministryLeader);
      expect(leaderSees).toContain(led);
      expect(leaderSees).not.toContain(other);
      const memberSees = await visibleMinistries(account.member);
      expect(memberSees).toContain(joined);
      expect(memberSees).not.toContain(led);
      expect(memberSees).not.toContain(other);
    });
  });

  describe('leaders (DEC-102)', () => {
    it('lets Administrators and Pastors name leaders from accounts assigned in the organization', async () => {
      const id = await createMinistry(account.pastor);
      await expect(nameLeader(account.pastor, id, account.secretary)).resolves.toEqual({ count: 1 });
      await expect(nameLeader(account.administrator, id, account.treasurer)).resolves.toEqual({ count: 1 });
      await expect(nameLeader(account.pastor, id, account.unassigned)).rejects.toThrow(
        /must hold a role in this organization/,
      );
      // An assignment in another organization does not count.
      await expect(nameLeader(account.pastor, id, account.secretaryB)).rejects.toThrow(
        /must hold a role in this organization/,
      );
      await expect(nameLeader(account.pastor, id, account.secretary)).rejects.toThrow(
        /ministry_leaders_active_key|Unique constraint/,
      );
    });

    it('refuses leader changes from other roles and without the purpose flag', async () => {
      const id = await createMinistry(account.pastor);
      await expect(nameLeader(account.secretary, id, account.secretary)).rejects.toThrow(RLS_VIOLATION);
      await expect(nameLeader(account.ministryLeader, id, account.ministryLeader)).rejects.toThrow(RLS_VIOLATION);
      await expect(nameLeader(account.pastor, id, account.secretary, false)).rejects.toThrow(RLS_VIOLATION);
    });

    it('ends a leadership by recording who removed it, keeping the row', async () => {
      const id = await createMinistry(account.pastor);
      await nameLeader(account.pastor, id, account.ministryLeader);
      const remove = (actor: string, removedBy: string) =>
        asRole(actor, (transaction) =>
          transaction.ministryLeader.updateMany({
            where: { ministryId: id, removedAt: null },
            data: { removedAt: new Date(), removedByAccountId: removedBy },
          }),
        );
      await expect(remove(account.secretary, account.secretary)).resolves.toEqual({ count: 0 });
      await expect(remove(account.pastor, account.administrator)).rejects.toThrow(RLS_VIOLATION);
      await expect(remove(account.pastor, account.pastor)).resolves.toEqual({ count: 1 });
      await expect(visibleMinistries(account.ministryLeader)).resolves.not.toContain(id);
      const rows = await asOperator((transaction) =>
        transaction.ministryLeader.findMany({ where: { ministryId: id }, select: { removedByAccountId: true } }),
      );
      expect(rows).toEqual([{ removedByAccountId: account.pastor }]);
    });

    it('lets leadership lapse when the leader loses their organization role', async () => {
      const id = await createMinistry(account.pastor);
      const temporary = randomUUID();
      await asOperator(async (transaction) => {
        await transaction.userAccount.create({
          data: {
            id: temporary,
            email: `ministries-${temporary}@example.test`,
            passwordHash: 'integration-test-hash',
            status: UserAccountStatus.ACTIVE,
            emailVerifiedAt: new Date(),
          },
        });
        await transaction.organizationAssignment.create({
          data: { userAccountId: temporary, organizationId: orgA, tenantId, role: R.MINISTRY_LEADER },
        });
      });
      try {
        await nameLeader(account.pastor, id, temporary);
        await addParticipant(temporary, id, member.active);
        await expect(visibleParticipants(temporary, id)).resolves.toEqual([member.active]);

        await asOperator((transaction) =>
          transaction.organizationAssignment.updateMany({
            where: { userAccountId: temporary },
            data: { revokedAt: new Date() },
          }),
        );
        await expect(visibleMinistries(temporary)).resolves.not.toContain(id);
        await expect(visibleParticipants(temporary, id)).resolves.toEqual([]);
        await expect(addParticipant(temporary, id, member.inactive)).rejects.toThrow(RLS_VIOLATION);
      } finally {
        await asOperator(async (transaction) => {
          await transaction.ministryParticipant.deleteMany({ where: { ministryId: id } });
          await transaction.ministryLeader.deleteMany({ where: { userAccountId: temporary } });
          await transaction.organizationAssignment.deleteMany({ where: { userAccountId: temporary } });
          await transaction.userAccount.deleteMany({ where: { id: temporary } });
        });
      }
    });
  });

  describe('participants (DEC-103, DEC-104)', () => {
    it('lets Pastors, Secretaries and the ministry’s own leaders add active or inactive members', async () => {
      const id = await createMinistry(account.pastor);
      const otherMinistry = await createMinistry(account.pastor);
      await nameLeader(account.pastor, id, account.ministryLeader);

      await expect(addParticipant(account.ministryLeader, id, member.active)).resolves.toEqual({ count: 1 });
      await expect(addParticipant(account.secretary, id, member.inactive)).resolves.toEqual({ count: 1 });
      await expect(addParticipant(account.pastor, otherMinistry, member.active)).resolves.toEqual({ count: 1 });
      // A leader of one ministry cannot add to another.
      await expect(addParticipant(account.ministryLeader, otherMinistry, member.inactive)).rejects.toThrow(
        RLS_VIOLATION,
      );
      for (const actor of [account.administrator, account.auditor, account.treasurer]) {
        await expect(addParticipant(actor, id, member.linked)).rejects.toThrow(RLS_VIOLATION);
      }
      await expect(addParticipant(account.pastor, id, member.active)).rejects.toThrow(
        /ministry_participants_active_key|Unique constraint/,
      );
    });

    it.each([
      ['terminated', member.terminated],
      ['pending approval', member.pending],
    ])('refuses a %s member', async (_label, membershipId) => {
      const id = await createMinistry(account.pastor);
      await expect(addParticipant(account.secretary, id, membershipId)).rejects.toThrow(
        /Only active or inactive members/,
      );
    });

    it('refuses a member of another organization', async () => {
      const id = await createMinistry(account.pastor);
      // The membership is invisible from this organization, so the
      // eligibility check refuses it before the foreign key would.
      await expect(addParticipant(account.secretary, id, member.otherOrganization)).rejects.toThrow(
        /Only active or inactive members|ministry_participants_membership_fkey/,
      );
    });

    it('shows names to Pastors, Secretaries, leaders and the participant; counts to Administrators and Auditors', async () => {
      const id = await createMinistry(account.pastor);
      await nameLeader(account.pastor, id, account.ministryLeader);
      await addParticipant(account.secretary, id, member.active);
      await addParticipant(account.secretary, id, member.linked);

      for (const actor of [account.pastor, account.secretary, account.ministryLeader]) {
        await expect(visibleParticipants(actor, id)).resolves.toEqual(
          expect.arrayContaining([member.active, member.linked]),
        );
      }
      await expect(visibleParticipants(account.member, id)).resolves.toEqual([member.linked]);
      for (const actor of [account.administrator, account.auditor, account.treasurer]) {
        await expect(visibleParticipants(actor, id)).resolves.toEqual([]);
      }

      for (const actor of [account.administrator, account.auditor, account.pastor, account.ministryLeader]) {
        await expect(participantCount(actor, id)).resolves.toBe(2);
      }
      for (const actor of [account.treasurer, account.member, account.administratorWithoutMfa]) {
        await expect(participantCount(actor, id)).resolves.toBeNull();
      }
    });

    it('ends a participation by recording who removed it', async () => {
      const id = await createMinistry(account.pastor);
      await addParticipant(account.secretary, id, member.inactive);
      const remove = (actor: string, data: Prisma.MinistryParticipantUpdateManyMutationInput) =>
        asRole(actor, (transaction) =>
          transaction.ministryParticipant.updateMany({ where: { ministryId: id, removedAt: null }, data }),
        );
      await expect(
        remove(account.administrator, { removedAt: new Date(), removedByAccountId: account.administrator, endCause: 'REMOVED' }),
      ).resolves.toEqual({ count: 0 });
      await expect(
        remove(account.secretary, { removedAt: new Date(), removedByAccountId: account.secretary, endCause: 'MEMBERSHIP_ENDED' }),
      ).rejects.toThrow(/ministry_participants_end_check|row-level security/);
      await expect(
        remove(account.secretary, { removedAt: new Date(), removedByAccountId: account.secretary, endCause: 'REMOVED' }),
      ).resolves.toEqual({ count: 1 });
      await expect(visibleParticipants(account.secretary, id)).resolves.toEqual([]);
      // The same member may rejoin later; the ended row stays as history.
      await expect(addParticipant(account.secretary, id, member.inactive)).resolves.toEqual({ count: 1 });
    });

    it('ends current participations when the membership ends, whoever changes it', async () => {
      const first = await createMinistry(account.pastor);
      const second = await createMinistry(account.pastor);
      await addParticipant(account.secretary, first, member.toTerminate);
      await addParticipant(account.secretary, second, member.toTerminate);

      // A secretary terminates the membership through the member-records path.
      await runtime.withTenantOrganizationAndUserAccount(tenantId, orgA, account.secretary, async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.member_record_action', 'true', true)`;
        await transaction.membership.updateMany({
          where: { id: member.toTerminate },
          data: { status: MembershipStatus.TERMINATED, endedAt: new Date() },
        });
      });

      const rows = await asOperator((transaction) =>
        transaction.ministryParticipant.findMany({
          where: { membershipId: member.toTerminate },
          select: { removedAt: true, endCause: true, removedByAccountId: true },
        }),
      );
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({ endCause: 'MEMBERSHIP_ENDED', removedByAccountId: null });
        expect(row.removedAt).not.toBeNull();
      }
    });
  });
});
