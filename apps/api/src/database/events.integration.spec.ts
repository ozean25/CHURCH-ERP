import { randomUUID } from 'node:crypto';
import {
  EventAudience,
  EventStatus,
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
const HOUR = 60 * 60 * 1000;

/**
 * PostgreSQL enforcement of events (migration 20261201130000_events;
 * DEC-108 to DEC-111), exercised through the restricted runtime role.
 */
describe.skipIf(!enabled)('events (PostgreSQL)', () => {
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
    communications: randomUUID(),
    auditor: randomUUID(),
    leader: randomUUID(), // Ministry Leader role; leads ministry A
    treasurer: randomUUID(),
    member: randomUUID(), // linked member taking part in ministry A
    otherMember: randomUUID(), // linked member not taking part
    formerMember: randomUUID(), // linked, membership terminated
    unassigned: randomUUID(),
    secretaryB: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor];
  const ministry = { a: randomUUID(), b: randomUUID(), archived: randomUUID() };

  const asRole = <T>(
    actor: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { organizationId?: string; purpose?: boolean } = {},
  ) =>
    runtime.withTenantOrganizationAndUserAccount(tenantId, options.organizationId ?? orgA, actor, async (transaction) => {
      if (options.purpose !== false) {
        await transaction.$queryRaw`SELECT set_config('app.event_action', 'true', true)`;
      }
      return operation(transaction);
    });

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  let offset = 0;
  const createEvent = (
    actor: string,
    data: Partial<Prisma.EventUncheckedCreateInput> = {},
    options: { purpose?: boolean } = {},
  ) => {
    const id = randomUUID();
    const start = new Date(Date.UTC(2027, 0, 10, 9) + offset++ * HOUR);
    return asRole(
      actor,
      async (transaction) => {
        await transaction.event.createMany({
          data: {
            id,
            tenantId,
            organizationId: orgA,
            title: 'Sunday service',
            startsAt: start,
            endsAt: new Date(start.getTime() + 2 * HOUR),
            createdByAccountId: actor,
            ...data,
          },
        });
        return id;
      },
      options,
    );
  };

  const update = (actor: string, id: string, data: Prisma.EventUpdateManyMutationInput & { ministryId?: string | null }) =>
    asRole(actor, (transaction) => transaction.event.updateMany({ where: { id }, data }));

  const visible = (actor: string, organizationId = orgA) =>
    asRole(
      actor,
      async (transaction) => (await transaction.event.findMany({ select: { id: true } })).map(({ id }) => id),
      { organizationId, purpose: false },
    );

  const stored = (id: string) => asOperator((transaction) => transaction.event.findUniqueOrThrow({ where: { id } }));

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) throw new Error('Event tests require a *_test database.');

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Events ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Events A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Events B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `events-${id}@example.test`,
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
          assign(account.communications, R.COMMUNICATIONS_OFFICER),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.leader, R.MINISTRY_LEADER),
          assign(account.treasurer, R.TREASURER),
          assign(account.secretaryB, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });
      const memberships: Record<string, string> = {};
      for (const [accountId, status] of [
        [account.member, MembershipStatus.ACTIVE],
        [account.otherMember, MembershipStatus.INACTIVE],
        [account.formerMember, MembershipStatus.TERMINATED],
      ] as const) {
        const personId = randomUUID();
        const membershipId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Event person' } });
        await transaction.membership.create({
          data: {
            id: membershipId,
            tenantId,
            organizationId: orgA,
            personId,
            status,
            ...(status === MembershipStatus.TERMINATED ? { endedAt: new Date() } : {}),
          },
        });
        await transaction.accountPersonLink.create({ data: { userAccountId: accountId, personId, tenantId } });
        memberships[accountId] = membershipId;
      }
      await transaction.ministry.createMany({
        data: [
          { id: ministry.a, tenantId, organizationId: orgA, name: 'Choir' },
          { id: ministry.b, tenantId, organizationId: orgA, name: 'Ushers' },
          { id: ministry.archived, tenantId, organizationId: orgA, name: 'Old', archivedAt: new Date(), archivedByAccountId: account.pastor },
        ],
      });
      await transaction.ministryLeader.create({
        data: { tenantId, organizationId: orgA, ministryId: ministry.a, userAccountId: account.leader },
      });
      await transaction.ministryParticipant.create({
        data: { tenantId, organizationId: orgA, ministryId: ministry.a, membershipId: memberships[account.member] },
      });
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.event.deleteMany({ where: { tenantId } });
        await transaction.ministryParticipant.deleteMany({ where: { tenantId } });
        await transaction.ministryLeader.deleteMany({ where: { tenantId } });
        await transaction.ministry.deleteMany({ where: { tenantId } });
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

  describe('creating (DEC-108)', () => {
    it.each([
      ['an Organization Administrator', account.administrator],
      ['a Pastor', account.pastor],
    ])('%s may create a church-wide event, always as a draft', async (_label, actor) => {
      const id = await createEvent(actor);
      await expect(stored(id)).resolves.toMatchObject({ status: EventStatus.DRAFT, createdByAccountId: actor });
    });

    it.each([
      ['a Membership Secretary', account.secretary],
      ['a Communications Officer', account.communications],
      ['an Auditor', account.auditor],
      ['a Ministry Leader (church-wide)', account.leader],
      ['a Treasurer', account.treasurer],
      ['an Administrator without MFA', account.administratorWithoutMfa],
      ['a member', account.member],
      ['an account with no role', account.unassigned],
    ])('%s may not create a church-wide event', async (_label, actor) => {
      await expect(createEvent(actor)).rejects.toThrow(RLS_VIOLATION);
    });

    it("lets a ministry's leader create events for that ministry only", async () => {
      await expect(
        createEvent(account.leader, { audience: EventAudience.MINISTRY, ministryId: ministry.a }),
      ).resolves.toEqual(expect.any(String));
      await expect(
        createEvent(account.leader, { audience: EventAudience.MINISTRY, ministryId: ministry.b }),
      ).rejects.toThrow(RLS_VIOLATION);
    });

    it('needs the purpose flag, the caller as creator, and a draft', async () => {
      await expect(createEvent(account.pastor, {}, { purpose: false })).rejects.toThrow(RLS_VIOLATION);
      await expect(createEvent(account.pastor, { createdByAccountId: account.administrator })).rejects.toThrow(RLS_VIOLATION);
      await expect(createEvent(account.pastor, { status: EventStatus.PUBLISHED, publishedAt: new Date() })).rejects.toThrow(
        RLS_VIOLATION,
      );
    });

    it('checks timing, audience and the ministry being current', async () => {
      const start = new Date(Date.UTC(2027, 5, 1, 9));
      await expect(createEvent(account.pastor, { startsAt: start, endsAt: start })).rejects.toThrow(/events_timing_check/);
      await expect(
        createEvent(account.pastor, { startsAt: start, endsAt: new Date(start.getTime() + 32 * 24 * HOUR) }),
      ).rejects.toThrow(/events_timing_check/);
      await expect(createEvent(account.pastor, { ministryId: ministry.a })).rejects.toThrow(/events_audience_check/);
      await expect(createEvent(account.pastor, { audience: EventAudience.MINISTRY })).rejects.toThrow(/events_audience_check/);
      await expect(
        createEvent(account.pastor, { audience: EventAudience.MINISTRY, ministryId: ministry.archived }),
      ).rejects.toThrow(/archived ministry/);
    });
  });

  describe('lifecycle (DEC-109)', () => {
    it('publishing records who and when from the transaction, whatever the caller sends', async () => {
      const id = await createEvent(account.pastor);
      await update(account.pastor, id, {
        status: EventStatus.PUBLISHED,
        publishedAt: new Date('2000-01-01T00:00:00Z'),
        publishedByAccountId: account.administrator,
      });
      const event = await stored(id);
      expect(event.status).toBe(EventStatus.PUBLISHED);
      expect(event.publishedByAccountId).toBe(account.pastor);
      expect(event.publishedAt!.getFullYear()).toBeGreaterThan(2020);

      // Publication facts cannot be rewritten later.
      await update(account.administrator, id, { title: 'Renamed', publishedByAccountId: account.administrator });
      await expect(stored(id)).resolves.toMatchObject({ title: 'Renamed', publishedByAccountId: account.pastor });
    });

    it('never returns a published event to draft', async () => {
      const id = await createEvent(account.pastor);
      await update(account.pastor, id, { status: EventStatus.PUBLISHED });
      await expect(update(account.pastor, id, { status: EventStatus.DRAFT })).rejects.toThrow(/cannot return to draft/);
    });

    it('cancels with a reason, keeps the publication facts, and is final', async () => {
      const id = await createEvent(account.pastor);
      await update(account.pastor, id, { status: EventStatus.PUBLISHED });
      await expect(update(account.pastor, id, { status: EventStatus.CANCELLED })).rejects.toThrow(/events_status_shape_check/);
      await expect(update(account.pastor, id, { status: EventStatus.CANCELLED, cancelReason: 'no' })).rejects.toThrow(
        /events_status_shape_check/,
      );
      await update(account.administrator, id, { status: EventStatus.CANCELLED, cancelReason: 'Venue unavailable' });
      const event = await stored(id);
      expect(event).toMatchObject({
        status: EventStatus.CANCELLED,
        cancelledByAccountId: account.administrator,
        publishedByAccountId: account.pastor,
        cancelReason: 'Venue unavailable',
      });
      await expect(update(account.pastor, id, { title: 'After cancelling' })).rejects.toThrow(/cancelled event cannot be changed/);
    });

    it('lets a draft be cancelled without ever having been published', async () => {
      const id = await createEvent(account.pastor);
      await update(account.pastor, id, { status: EventStatus.CANCELLED, cancelReason: 'Not needed' });
      await expect(stored(id)).resolves.toMatchObject({ status: EventStatus.CANCELLED, publishedAt: null });
    });

    it("keeps a leader's changes inside their ministry", async () => {
      const own = await createEvent(account.leader, { audience: EventAudience.MINISTRY, ministryId: ministry.a });
      const other = await createEvent(account.pastor, { audience: EventAudience.MINISTRY, ministryId: ministry.b });
      const church = await createEvent(account.pastor);

      await expect(update(account.leader, own, { title: 'Choir rehearsal' })).resolves.toEqual({ count: 1 });
      await expect(update(account.leader, own, { status: EventStatus.PUBLISHED })).resolves.toEqual({ count: 1 });
      // Not another ministry's or a church-wide event…
      await expect(update(account.leader, other, { title: 'Taken over' })).resolves.toEqual({ count: 0 });
      await expect(update(account.leader, church, { title: 'Taken over' })).resolves.toEqual({ count: 0 });
      // …and their own cannot be moved out of their ministry.
      await expect(update(account.leader, own, { ministryId: ministry.b })).rejects.toThrow(RLS_VIOLATION);
      await expect(
        update(account.leader, own, { audience: EventAudience.CHURCH, ministryId: null }),
      ).rejects.toThrow(RLS_VIOLATION);
      // Others with read access cannot change anything.
      for (const actor of [account.secretary, account.communications, account.auditor]) {
        await expect(update(actor, church, { title: 'Edited' })).resolves.toEqual({ count: 0 });
      }
    });

    it('never lets the application delete an event', async () => {
      const id = await createEvent(account.pastor);
      await expect(
        asRole(account.pastor, (transaction) => transaction.$executeRaw`DELETE FROM "events" WHERE "id" = ${id}::uuid`),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('who sees which events (DEC-108, DEC-110)', () => {
    const fresh = async () => {
      const churchDraft = await createEvent(account.pastor);
      const churchPublished = await createEvent(account.pastor);
      await update(account.pastor, churchPublished, { status: EventStatus.PUBLISHED });
      const ministryDraft = await createEvent(account.leader, { audience: EventAudience.MINISTRY, ministryId: ministry.a });
      const ministryPublished = await createEvent(account.leader, { audience: EventAudience.MINISTRY, ministryId: ministry.a });
      await update(account.leader, ministryPublished, { status: EventStatus.PUBLISHED });
      const otherMinistryPublished = await createEvent(account.pastor, { audience: EventAudience.MINISTRY, ministryId: ministry.b });
      await update(account.pastor, otherMinistryPublished, { status: EventStatus.PUBLISHED });
      const cancelledAfterPublishing = await createEvent(account.pastor);
      await update(account.pastor, cancelledAfterPublishing, { status: EventStatus.PUBLISHED });
      await update(account.pastor, cancelledAfterPublishing, { status: EventStatus.CANCELLED, cancelReason: 'Weather' });
      const cancelledDraft = await createEvent(account.pastor);
      await update(account.pastor, cancelledDraft, { status: EventStatus.CANCELLED, cancelReason: 'Not needed' });
      return {
        churchDraft,
        churchPublished,
        ministryDraft,
        ministryPublished,
        otherMinistryPublished,
        cancelledAfterPublishing,
        cancelledDraft,
      };
    };

    it('shows every event, drafts included, to the organization-wide readers', async () => {
      const events = await fresh();
      for (const actor of [account.administrator, account.pastor, account.secretary, account.communications, account.auditor]) {
        await expect(visible(actor)).resolves.toEqual(expect.arrayContaining(Object.values(events)));
      }
      await expect(visible(account.secretaryB, orgB)).resolves.toEqual([]);
    });

    it('shows a member published church events and their own ministries’ events, never drafts', async () => {
      const events = await fresh();
      const seen = await visible(account.member);
      expect(seen).toEqual(
        expect.arrayContaining([events.churchPublished, events.ministryPublished, events.cancelledAfterPublishing]),
      );
      for (const hidden of [events.churchDraft, events.ministryDraft, events.otherMinistryPublished, events.cancelledDraft]) {
        expect(seen).not.toContain(hidden);
      }

      const otherSeen = await visible(account.otherMember);
      expect(otherSeen).toContain(events.churchPublished);
      expect(otherSeen).not.toContain(events.ministryPublished);
    });

    it("shows a leader their ministry's drafts, and staff without an organization-wide read what members do", async () => {
      const events = await fresh();
      const leaderSees = await visible(account.leader);
      expect(leaderSees).toEqual(expect.arrayContaining([events.ministryDraft, events.ministryPublished, events.churchPublished]));
      expect(leaderSees).not.toContain(events.churchDraft);
      expect(leaderSees).not.toContain(events.otherMinistryPublished);

      const treasurerSees = await visible(account.treasurer);
      expect(treasurerSees).toContain(events.churchPublished);
      expect(treasurerSees).not.toContain(events.churchDraft);
      expect(treasurerSees).not.toContain(events.ministryPublished);
    });

    it('shows nothing to former members, accounts with no role, or an Administrator without MFA beyond what belonging allows', async () => {
      const events = await fresh();
      await expect(visible(account.formerMember)).resolves.toEqual([]);
      await expect(visible(account.unassigned)).resolves.toEqual([]);
      // Without MFA the administrator role does not count (DEC-082), but the
      // assignment still means they belong: published church events only.
      const seen = await visible(account.administratorWithoutMfa);
      expect(seen).toContain(events.churchPublished);
      expect(seen).not.toContain(events.churchDraft);
    });
  });
});
