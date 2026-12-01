import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import { EVENT_CANCELLED_MESSAGE, EVENT_TIMING_MESSAGE, EventsService } from './events.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/**
 * Events end to end against PostgreSQL through the real context resolver and
 * service (DEC-108 to DEC-111). Steps run in order and build on each other.
 */
describe.skipIf(!enabled)('events API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let events: EventsService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const account = {
    administrator: randomUUID(),
    pastor: randomUUID(),
    secretary: randomUUID(),
    leader: randomUUID(),
    member: randomUUID(),
    otherMember: randomUUID(),
  };
  const ministry = { choir: randomUUID(), ushers: randomUUID() };
  const ctx = {} as Record<keyof typeof account, OrganizationContext>;
  const ids = { church: '', choir: '', copy: '' };
  // A Sunday in Lusaka (UTC+2): 09:00 local is 07:00Z.
  const sunday = { startsOn: '2027-03-07', startTime: '09:00', endsOn: '2027-03-07', endTime: '11:30' };
  const month = { from: '2027-03-01', to: '2027-03-31' };

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  const titles = async (who: keyof typeof ctx, range = month) =>
    (await events.list(ctx[who], range)).items.map(({ title }) => title);

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    events = new EventsService(runtime, new AuditService(runtime));

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Events API ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.create({
        data: { id: orgA, tenantId, name: `Events API ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE', timezone: 'Africa/Lusaka' },
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `events-api-${id}@example.test`,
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
            [account.secretary, R.MEMBERSHIP_SECRETARY],
            [account.leader, R.MINISTRY_LEADER],
          ] as const
        ).map(([userAccountId, role]) => ({ userAccountId, organizationId: orgA, tenantId, role })),
      });
      const memberships: Record<string, string> = {};
      for (const accountId of [account.member, account.otherMember]) {
        const personId = randomUUID();
        const membershipId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Event', familyName: 'Member' } });
        await transaction.membership.create({
          data: { id: membershipId, tenantId, organizationId: orgA, personId, status: MembershipStatus.ACTIVE },
        });
        await transaction.accountPersonLink.create({ data: { userAccountId: accountId, personId, tenantId } });
        memberships[accountId] = membershipId;
      }
      await transaction.ministry.createMany({
        data: [
          { id: ministry.choir, tenantId, organizationId: orgA, name: 'Choir' },
          { id: ministry.ushers, tenantId, organizationId: orgA, name: 'Ushers' },
        ],
      });
      await transaction.ministryLeader.create({
        data: { tenantId, organizationId: orgA, ministryId: ministry.choir, userAccountId: account.leader },
      });
      await transaction.ministryParticipant.create({
        data: { tenantId, organizationId: orgA, ministryId: ministry.choir, membershipId: memberships[account.member] },
      });
    });

    const contexts = new OrganizationContextService(runtime);
    for (const key of Object.keys(account) as Array<keyof typeof account>) {
      ctx[key] = await contexts.resolve(account[key], orgA);
    }
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.event.deleteMany({ where: { tenantId } });
        await transaction.ministryParticipant.deleteMany({ where: { tenantId } });
        await transaction.ministryLeader.deleteMany({ where: { tenantId } });
        await transaction.ministry.deleteMany({ where: { tenantId } });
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

  it('a Pastor creates a draft in the church time zone; members do not see drafts', async () => {
    const created = await events.create(ctx.pastor, {
      title: 'Harvest thanksgiving',
      venue: 'Main hall',
      description: 'Bring produce to share.',
      ...sunday,
      audience: 'CHURCH',
    });
    ids.church = created.id;
    expect(created).toMatchObject({ status: 'DRAFT', ...sunday, timeZone: 'Africa/Lusaka', canManage: true, ministry: null });
    const stored = await asOperator((transaction) => transaction.event.findUniqueOrThrow({ where: { id: created.id } }));
    expect(stored.startsAt.toISOString()).toBe('2027-03-07T07:00:00.000Z');

    await expect(titles('secretary')).resolves.toContain('Harvest thanksgiving');
    await expect(titles('member')).resolves.not.toContain('Harvest thanksgiving');
  });

  it('refuses incoherent timing and a role that cannot create', async () => {
    await expect(
      events.create(ctx.pastor, { title: 'Backwards', ...sunday, endTime: '08:00', audience: 'CHURCH' }),
    ).rejects.toThrow(new BadRequestException(EVENT_TIMING_MESSAGE));
    await expect(
      events.create(ctx.pastor, { title: 'Too long', ...sunday, endsOn: '2027-04-08', audience: 'CHURCH' }),
    ).rejects.toThrow(new BadRequestException(EVENT_TIMING_MESSAGE));
    await expect(
      events.create(ctx.secretary, { title: 'Secretary event', ...sunday, audience: 'CHURCH' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('publishing shows a church event to every member', async () => {
    const published = await events.publish(ctx.pastor, ids.church);
    expect(published.status).toBe('PUBLISHED');
    expect(published.publishedAt).not.toBeNull();
    await expect(titles('member')).resolves.toContain('Harvest thanksgiving');
    await expect(titles('otherMember')).resolves.toContain('Harvest thanksgiving');
    await expect(events.publish(ctx.pastor, ids.church)).rejects.toBeInstanceOf(ConflictException);
    // A member reads it but cannot manage it.
    await expect(events.get(ctx.member, ids.church)).resolves.toMatchObject({ canManage: false, description: 'Bring produce to share.' });
    await expect(events.update(ctx.member, ids.church, { title: 'Taken over' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("a ministry leader plans for their own ministry only, and only its participants see it", async () => {
    const list = await events.list(ctx.leader, month);
    expect(list.creatable).toEqual({ churchWide: false, ministries: [{ id: ministry.choir, name: 'Choir' }] });

    const rehearsal = await events.create(ctx.leader, {
      title: 'Choir rehearsal',
      ...sunday,
      startTime: '14:00',
      endTime: '16:00',
      audience: 'MINISTRY',
      ministryId: ministry.choir,
    });
    ids.choir = rehearsal.id;
    expect(rehearsal).toMatchObject({ ministry: { id: ministry.choir, name: 'Choir' }, canManage: true });

    await expect(
      events.create(ctx.leader, { title: 'Ushers meeting', ...sunday, audience: 'MINISTRY', ministryId: ministry.ushers }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(events.create(ctx.leader, { title: 'Church picnic', ...sunday, audience: 'CHURCH' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    // Not the church-wide event either.
    await expect(events.update(ctx.leader, ids.church, { title: 'Taken over' })).rejects.toBeInstanceOf(ForbiddenException);

    await events.publish(ctx.leader, ids.choir);
    await expect(titles('member')).resolves.toContain('Choir rehearsal');
    await expect(titles('otherMember')).resolves.not.toContain('Choir rehearsal');
    // An Administrator manages every event, the leader's included.
    await expect(events.get(ctx.administrator, ids.choir)).resolves.toMatchObject({ canManage: true });
  });

  it('edits only what changed, in local time', async () => {
    const edited = await events.update(ctx.administrator, ids.church, { startTime: '10:00', venue: 'Garden' });
    expect(edited).toMatchObject({ startTime: '10:00', endTime: '11:30', venue: 'Garden' });
    await expect(events.update(ctx.administrator, ids.church, { venue: 'Garden' })).rejects.toThrow(
      'The change does not alter anything.',
    );
  });

  it('lists events overlapping the range, and refuses a range over a year', async () => {
    await expect(titles('pastor', { from: '2027-03-07', to: '2027-03-07' })).resolves.toEqual([
      'Harvest thanksgiving',
      'Choir rehearsal',
    ]);
    await expect(titles('pastor', { from: '2027-03-08', to: '2027-03-31' })).resolves.toEqual([]);
    await expect(events.list(ctx.pastor, { from: '2027-01-01', to: '2028-01-03' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('duplicates into a new draft with the same details', async () => {
    const copy = await events.duplicate(ctx.leader, ids.choir);
    ids.copy = copy.id;
    expect(copy).toMatchObject({ title: 'Choir rehearsal', status: 'DRAFT', ministry: { id: ministry.choir } });
    expect(copy.id).not.toBe(ids.choir);
    // A draft never reaches members, even a copy of a published event.
    await expect(events.get(ctx.member, copy.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('cancels with a reason; a cancelled event stays visible as cancelled and is final', async () => {
    const cancelled = await events.cancel(ctx.pastor, ids.church, { reason: 'Rain expected' });
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Rain expected', canManage: false });
    await expect(events.get(ctx.member, ids.church)).resolves.toMatchObject({ status: 'CANCELLED', cancelReason: 'Rain expected' });
    await expect(events.update(ctx.pastor, ids.church, { title: 'Again' })).rejects.toThrow(
      new ConflictException(EVENT_CANCELLED_MESSAGE),
    );
    await expect(events.publish(ctx.pastor, ids.church)).rejects.toThrow(new ConflictException(EVENT_CANCELLED_MESSAGE));
    // A cancelled draft never reaches members.
    await events.cancel(ctx.leader, ids.copy, { reason: 'Duplicate not needed' });
    await expect(events.get(ctx.member, ids.copy)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('audits each change by event id, as the person who made it', async () => {
    const audit = await setup.auditEvent.findMany({
      where: { tenantId, eventType: { startsWith: 'event.' } },
      select: { eventType: true, actorAccountId: true, targetId: true, metadata: true },
      orderBy: { occurredAt: 'asc' },
    });
    expect(audit.map(({ eventType }) => eventType)).toEqual([
      'event.created',
      'event.published',
      'event.created',
      'event.published',
      'event.updated',
      'event.created',
      'event.cancelled',
      'event.cancelled',
    ]);
    expect(audit[2]).toMatchObject({ actorAccountId: account.leader, targetId: ids.choir });
    expect(audit[5].metadata).toMatchObject({ duplicatedFrom: ids.choir });
    expect(audit[6].metadata).toMatchObject({ wasPublished: true });
  });
});
