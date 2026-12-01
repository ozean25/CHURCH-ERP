import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { EventsService } from '../events/events.service';
import { MembershipRequestsService } from '../membership-requests/membership-requests.service';
import { MinistriesService } from '../ministries/ministries.service';
import { OrganizationAssignmentsService } from '../tenant/organization-assignments.service';
import { AnnouncementsService } from './announcements.service';
import { InboxService } from './inbox.service';
import { NotificationService } from './notification.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/**
 * Communications end to end against PostgreSQL (DEC-116 to DEC-119): real
 * services wired as the application wires them, steps in order.
 */
describe.skipIf(!enabled)('communications API (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let notifications: NotificationService;
  let announcements: AnnouncementsService;
  let inbox: InboxService;
  let events: EventsService;
  let ministries: MinistriesService;
  let assignments: OrganizationAssignmentsService;
  let requests: MembershipRequestsService;
  let contexts: OrganizationContextService;

  const runId = randomUUID().slice(0, 8);
  const tenantId = randomUUID();
  const orgA = randomUUID();
  const choir = randomUUID();
  const account = {
    administrator: randomUUID(),
    pastor: randomUUID(),
    communications: randomUUID(),
    secretary: randomUUID(),
    leader: randomUUID(),
    member: randomUUID(),
    otherMember: randomUUID(),
    newcomer: randomUUID(),
    candidate: randomUUID(),
    stranger: randomUUID(),
  };
  const email = (id: string) => `comms-api-${id}@example.test`;
  const membership = { member: randomUUID(), otherMember: randomUUID() };
  const ctx = {} as Record<'administrator' | 'pastor' | 'communications' | 'secretary' | 'leader' | 'member', OrganizationContext>;

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });
  const titlesFor = async (accountId: string) => (await inbox.list(accountId, {})).items.map(({ title }) => title);
  const outbox = (dedupePrefix: string) =>
    asOperator((transaction) =>
      transaction.emailOutbox.findMany({ where: { idempotencyKey: { startsWith: dedupePrefix } }, select: { recipientAccountId: true, category: true, subject: true } }),
    );

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const audit = new AuditService(runtime);
    const rateLimit = { assertAllowed: async () => undefined } as unknown as AuthRateLimitService;
    notifications = new NotificationService(runtime, { get: () => 'http://localhost:3000' } as unknown as ConfigService);
    announcements = new AnnouncementsService(runtime, audit, notifications);
    inbox = new InboxService(runtime);
    events = new EventsService(runtime, audit, notifications);
    ministries = new MinistriesService(runtime, audit, rateLimit, notifications);
    assignments = new OrganizationAssignmentsService(runtime, audit, rateLimit, notifications);
    requests = new MembershipRequestsService(runtime, audit, notifications);
    contexts = new OrganizationContextService(runtime);

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Comms API ${runId}`, status: 'ACTIVE' } });
      await transaction.organization.create({
        data: { id: orgA, tenantId, name: `Grace ${runId}`, type: 'CHURCH', status: 'ACTIVE', timezone: 'Africa/Lusaka' },
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: email(id),
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: [account.administrator, account.pastor].map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      await transaction.organizationAssignment.createMany({
        data: (
          [
            [account.administrator, R.ORGANIZATION_ADMINISTRATOR],
            [account.pastor, R.PASTOR_CHURCH_LEADER],
            [account.communications, R.COMMUNICATIONS_OFFICER],
            [account.secretary, R.MEMBERSHIP_SECRETARY],
            [account.leader, R.MINISTRY_LEADER],
          ] as const
        ).map(([userAccountId, role]) => ({ userAccountId, organizationId: orgA, tenantId, role })),
      });
      for (const [accountId, membershipId] of [[account.member, membership.member], [account.otherMember, membership.otherMember]]) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Comms', familyName: 'Member' } });
        await transaction.membership.create({ data: { id: membershipId, tenantId, organizationId: orgA, personId, status: MembershipStatus.ACTIVE } });
        await transaction.accountPersonLink.create({ data: { userAccountId: accountId, personId, tenantId } });
      }
      await transaction.ministry.create({ data: { id: choir, tenantId, organizationId: orgA, name: `Choir ${runId}` } });
      await transaction.ministryLeader.create({ data: { tenantId, organizationId: orgA, ministryId: choir, userAccountId: account.leader } });
      await transaction.ministryParticipant.create({ data: { tenantId, organizationId: orgA, ministryId: choir, membershipId: membership.member } });
    });
    for (const key of ['administrator', 'pastor', 'communications', 'secretary', 'leader', 'member'] as const) {
      ctx[key] = await contexts.resolve(account[key], orgA);
    }
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.emailOutbox.deleteMany({ where: { tenantId } });
        await transaction.notification.deleteMany({ where: { tenantId } });
        await transaction.emailPreference.deleteMany({ where: { userAccountId: { in: Object.values(account) } } });
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.announcement.deleteMany({ where: { tenantId } });
        await transaction.event.deleteMany({ where: { tenantId } });
        await transaction.ministryParticipant.deleteMany({ where: { tenantId } });
        await transaction.ministryLeader.deleteMany({ where: { tenantId } });
        await transaction.ministry.deleteMany({ where: { tenantId } });
        await transaction.membershipHistory.deleteMany({ where: { tenantId } });
        await transaction.accountPersonLink.deleteMany({ where: { tenantId } });
        await transaction.membership.deleteMany({ where: { tenantId } });
        await transaction.person.deleteMany({ where: { tenantId } });
        await transaction.organizationAssignment.deleteMany({ where: { tenantId } });
        await transaction.mfaCredential.deleteMany({ where: { userAccountId: { in: Object.values(account) } } });
        await transaction.userAccount.deleteMany({ where: { id: { in: Object.values(account) } } });
        await transaction.organization.deleteMany({ where: { tenantId } });
        await transaction.tenant.deleteMany({ where: { id: tenantId } });
      });
    } finally {
      await Promise.all([runtime?.$disconnect(), setup?.$disconnect()]);
    }
  }, 60_000);

  it('publishes a church announcement to everyone but its author, queuing one email each', async () => {
    const draft = await announcements.create(ctx.communications, {
      title: 'Harvest Sunday',
      body: 'Bring produce to share on Sunday.',
      audience: 'CHURCH',
      emailRequested: true,
    });
    expect(draft).toMatchObject({ status: 'DRAFT', canManage: true });
    await expect(announcements.get(ctx.member, draft.id)).rejects.toBeInstanceOf(NotFoundException);

    const published = await announcements.publish(ctx.communications, draft.id);
    expect(published.status).toBe('PUBLISHED');
    for (const accountId of [account.member, account.otherMember, account.pastor, account.secretary]) {
      await expect(titlesFor(accountId)).resolves.toContain('Harvest Sunday');
    }
    await expect(titlesFor(account.communications)).resolves.not.toContain('Harvest Sunday');
    const emails = await outbox(`announcement:${draft.id}`);
    expect(emails.map(({ recipientAccountId }) => recipientAccountId).sort()).toEqual(
      [account.administrator, account.pastor, account.secretary, account.leader, account.member, account.otherMember].sort(),
    );
    expect(emails.every(({ category, subject }) => category === 'ANNOUNCEMENT' && subject === 'Harvest Sunday')).toBe(true);

    await expect(announcements.publish(ctx.communications, draft.id)).rejects.toBeInstanceOf(ConflictException);
    await expect(announcements.update(ctx.communications, draft.id, { title: 'Changed' })).rejects.toBeInstanceOf(ConflictException);
    await expect(
      announcements.create(ctx.secretary, { title: 'From a secretary', body: 'Hello', audience: 'CHURCH' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lets a ministry's leader reach only that ministry", async () => {
    const draft = await announcements.create(ctx.leader, { title: 'Choir practice moved', body: 'Now Thursday.', audience: 'MINISTRY', ministryId: choir });
    await announcements.publish(ctx.leader, draft.id);
    await expect(titlesFor(account.member)).resolves.toContain('Choir practice moved');
    await expect(titlesFor(account.otherMember)).resolves.not.toContain('Choir practice moved');
    await expect(outbox(`announcement:${draft.id}`)).resolves.toEqual([]);
    await expect(
      announcements.create(ctx.leader, { title: 'To everyone', body: 'Hello', audience: 'CHURCH' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const withdrawn = await announcements.withdraw(ctx.leader, draft.id, { reason: 'Practice cancelled' });
    expect(withdrawn.status).toBe('WITHDRAWN');
    await expect(announcements.get(ctx.member, draft.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('keeps each inbox its own, with unread counts and read marks', async () => {
    const own = await inbox.list(account.member, {});
    expect(own.unread).toBeGreaterThanOrEqual(2);
    expect(own.items[0]).toMatchObject({ organizationName: `Grace ${runId}` });
    const after = await inbox.markRead(account.member, own.items[0].id);
    expect(after.unread).toBe(own.unread - 1);
    await expect(inbox.markRead(account.otherMember, own.items[0].id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(inbox.markAllRead(account.member)).resolves.toEqual({ unread: 0 });
    await expect(inbox.unreadCount(account.member)).resolves.toEqual({ unread: 0 });
  });

  it('stores email preferences per account', async () => {
    await expect(inbox.preferences(account.member)).resolves.toEqual({ announcementEmails: true, eventEmails: true });
    await expect(inbox.updatePreferences(account.member, { announcementEmails: false })).resolves.toEqual({
      announcementEmails: false,
      eventEmails: true,
    });
    await expect(inbox.preferences(account.member)).resolves.toMatchObject({ announcementEmails: false });
    await expect(inbox.preferences(account.otherMember)).resolves.toMatchObject({ announcementEmails: true });
  });

  it('tells the audience when an event is published, and again by email when it is cancelled', async () => {
    const event = await events.create(ctx.pastor, {
      title: 'Youth night',
      startsOn: '2027-04-02',
      startTime: '18:00',
      endsOn: '2027-04-02',
      endTime: '20:00',
      audience: 'CHURCH',
    });
    await events.publish(ctx.pastor, event.id);
    await expect(titlesFor(account.otherMember)).resolves.toContain('New event: Youth night');
    await events.cancel(ctx.pastor, event.id, { reason: 'Venue unavailable' });
    await expect(titlesFor(account.otherMember)).resolves.toContain('Cancelled: Youth night');
    const cancellations = await outbox(`event:${event.id}:cancelled`);
    expect(cancellations.length).toBeGreaterThan(0);
    expect(cancellations.every(({ category }) => category === 'EVENT')).toBe(true);

    // A draft cancelled before anyone saw it notifies no one.
    const draft = await events.create(ctx.pastor, { title: 'Never shown', startsOn: '2027-04-03', startTime: '09:00', endsOn: '2027-04-03', endTime: '10:00', audience: 'CHURCH' });
    await events.cancel(ctx.pastor, draft.id, { reason: 'Not needed' });
    await expect(titlesFor(account.otherMember)).resolves.not.toContain('Cancelled: Never shown');
  });

  it('tells people when they join or leave a ministry, or start or stop leading one', async () => {
    const participants = await ministries.addParticipant(ctx.leader, choir, { membershipId: membership.otherMember });
    await expect(titlesFor(account.otherMember)).resolves.toContain(`You were added to Choir ${runId}`);
    const added = participants.items.find(({ membershipId }) => membershipId === membership.otherMember)!;
    await ministries.removeParticipant(ctx.leader, choir, added.id);
    await expect(titlesFor(account.otherMember)).resolves.toContain(`You were removed from Choir ${runId}`);

    const detail = await ministries.addLeader(ctx.pastor, choir, { email: email(account.secretary) });
    await expect(titlesFor(account.secretary)).resolves.toContain(`You now lead Choir ${runId}`);
    const named = detail.leaders.find(({ email: leaderEmail }) => leaderEmail === email(account.secretary))!;
    await ministries.removeLeader(ctx.pastor, choir, named.id);
    await expect(titlesFor(account.secretary)).resolves.toContain(`You no longer lead Choir ${runId}`);
  });

  it('tells a person when they are given a role, and when it is removed', async () => {
    const created = await assignments.create(ctx.administrator, { email: email(account.candidate), role: R.COMMUNICATIONS_OFFICER });
    await expect(titlesFor(account.candidate)).resolves.toContain('You were given the communications officer role');
    await assignments.revoke(ctx.administrator, created.id);
    await expect(titlesFor(account.candidate)).resolves.toContain('Your communications officer role was removed');
  });

  it('puts a new membership request in the Secretaries’ queue, and tells the requester the decision', async () => {
    const request = await requests.createRequest(account.newcomer, { organizationId: orgA, givenName: 'New', familyName: 'Comer' });
    await expect(titlesFor(account.secretary)).resolves.toContain('A new membership request is waiting for review');
    // The queue notice names no one (DEC-118).
    const queued = (await inbox.list(account.secretary, {})).items.find(({ title }) => title.startsWith('A new membership request'))!;
    expect(`${queued.title} ${queued.body ?? ''}`).not.toMatch(/New|Comer/);

    await requests.verifyRequest(ctx.secretary, request.id);
    await requests.approveRequest(ctx.secretary, request.id);
    await expect(titlesFor(account.newcomer)).resolves.toContain('Your membership request was approved');
  });

  it('never fails the action when a notification cannot be created', async () => {
    await expect(
      notifications.notify(
        { tenantId, organizationId: orgA, actorAccountId: account.pastor },
        { accounts: [account.stranger] },
        { category: 'ROLE', title: 'Should not arrive', dedupeKey: `test:${runId}:stranger` },
      ),
    ).resolves.toBe(0);
    await expect(titlesFor(account.stranger)).resolves.toEqual([]);
  });
});
