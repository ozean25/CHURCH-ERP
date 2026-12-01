import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  MembershipStatus,
  OrganizationRole,
  Prisma,
  PrismaClient,
  UserAccountStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthRateLimitService } from '../auth/auth-rate-limit.service';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PrismaService } from '../database/prisma.service';
import {
  LEADER_CONFLICT_MESSAGE,
  LEADER_TARGET_UNAVAILABLE_MESSAGE,
  MINISTRY_ARCHIVED_MESSAGE,
  MINISTRY_NAME_TAKEN_MESSAGE,
  MinistriesService,
  PARTICIPANT_NOT_ELIGIBLE_MESSAGE,
} from './ministries.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;

/**
 * Ministries end to end against PostgreSQL through the real context resolver
 * and service (DEC-102 to DEC-104). The steps run in order and build on each
 * other, as a church would use the feature.
 */
describe.skipIf(!enabled)('ministries API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let ministries: MinistriesService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    administrator: randomUUID(),
    pastor: randomUUID(),
    secretary: randomUUID(),
    auditor: randomUUID(),
    ministryLeader: randomUUID(),
    communications: randomUUID(),
    member: randomUUID(),
    noRole: randomUUID(),
    secretaryB: randomUUID(),
  };
  const email = (id: string) => `ministries-api-${id}@example.test`;
  const member = { ruth: randomUUID(), amos: randomUUID(), esther: randomUUID() };
  const ctx = {} as Record<Exclude<keyof typeof account, 'noRole'>, OrganizationContext>;
  let choirId = '';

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
    ministries = new MinistriesService(
      runtime,
      new AuditService(runtime),
      { assertAllowed: async () => undefined } as unknown as AuthRateLimitService,
    );

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Ministries API ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Ministries API A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Ministries API B ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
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
        data: [account.administrator, account.pastor].map((userAccountId) => ({
          userAccountId,
          encryptedSecret: 'test',
          enabledAt: new Date(),
        })),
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
          assign(account.pastor, R.PASTOR_CHURCH_LEADER),
          assign(account.secretary, R.MEMBERSHIP_SECRETARY),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.ministryLeader, R.MINISTRY_LEADER),
          assign(account.communications, R.COMMUNICATIONS_OFFICER),
          assign(account.secretaryB, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });
      for (const [id, status, givenName] of [
        [member.ruth, MembershipStatus.ACTIVE, 'Ruth'],
        [member.amos, MembershipStatus.INACTIVE, 'Amos'],
        [member.esther, MembershipStatus.TERMINATED, 'Esther'],
      ] as const) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName, familyName: 'Banda' } });
        await transaction.membership.create({
          data: {
            id,
            tenantId,
            organizationId: orgA,
            personId,
            status,
            ...(status === MembershipStatus.TERMINATED ? { endedAt: new Date() } : {}),
          },
        });
        // Ruth signs in as the member account (member self-service).
        if (id === member.ruth) {
          await transaction.accountPersonLink.create({ data: { userAccountId: account.member, personId, tenantId } });
        }
      }
    });

    const contexts = new OrganizationContextService(runtime);
    const inOrgA = ['administrator', 'pastor', 'secretary', 'auditor', 'ministryLeader', 'communications', 'member'] as const;
    for (const key of inOrgA) ctx[key] = await contexts.resolve(account[key], orgA);
    ctx.secretaryB = await contexts.resolve(account.secretaryB, orgB);
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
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

  it('resolves a Ministry Leader and a Communications Officer into the ministries area, and a member into their own view', () => {
    expect(ctx.ministryLeader.permissions).toEqual(['ministry.read', 'event.read', 'announcement.read']);
    expect(ctx.communications.permissions).toEqual(['ministry.read', 'event.read', 'announcement.read', 'announcement.manage']);
    expect(ctx.member.role).toBe(R.MEMBER);
    expect(ctx.member.permissions).toContain('ministry.read.own');
  });

  it('lets a Pastor create a ministry; refuses a duplicate name and a Secretary', async () => {
    const choir = await ministries.create(ctx.pastor, { name: 'Choir', description: 'Sunday music' });
    choirId = choir.id;
    expect(choir).toMatchObject({ name: 'Choir', participantCount: 0, canManage: true });

    await expect(ministries.create(ctx.administrator, { name: 'choir' })).rejects.toThrow(
      new ConflictException(MINISTRY_NAME_TAKEN_MESSAGE),
    );
    await expect(ministries.create(ctx.secretary, { name: 'Ushers' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets an Administrator name a leader by email, with one answer for every ineligible address', async () => {
    const detail = await ministries.addLeader(ctx.administrator, choirId, {
      email: email(account.ministryLeader),
    });
    expect(detail.leaders.map(({ email: leaderEmail }) => leaderEmail)).toEqual([email(account.ministryLeader)]);

    for (const target of [email(account.noRole), 'nobody-here@example.test', email(account.secretaryB)]) {
      await expect(ministries.addLeader(ctx.administrator, choirId, { email: target })).rejects.toThrow(
        new UnprocessableEntityException(LEADER_TARGET_UNAVAILABLE_MESSAGE),
      );
    }
    await expect(
      ministries.addLeader(ctx.pastor, choirId, { email: email(account.ministryLeader) }),
    ).rejects.toThrow(new ConflictException(LEADER_CONFLICT_MESSAGE));
    await expect(
      ministries.addLeader(ctx.secretary, choirId, { email: email(account.secretary) }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the leader find and add active or inactive members, but not a terminated one', async () => {
    const list = await ministries.list(ctx.ministryLeader, {});
    expect(list.items.map(({ name }) => name)).toEqual(['Choir']);
    expect(list.items[0]).toMatchObject({ isLeader: true, canReadParticipants: true, canManageParticipants: true, canManage: false });

    const candidates = await ministries.candidates(ctx.ministryLeader, choirId, { q: 'banda' });
    expect(candidates.items.map(({ displayName }) => displayName).sort()).toEqual(['Amos Banda', 'Ruth Banda']);

    await ministries.addParticipant(ctx.ministryLeader, choirId, { membershipId: member.ruth });
    const after = await ministries.addParticipant(ctx.ministryLeader, choirId, { membershipId: member.amos });
    expect(after.items.map(({ displayName }) => displayName)).toEqual(['Amos Banda', 'Ruth Banda']);

    await expect(
      ministries.addParticipant(ctx.ministryLeader, choirId, { membershipId: member.esther }),
    ).rejects.toThrow(new UnprocessableEntityException(PARTICIPANT_NOT_ELIGIBLE_MESSAGE));
    // Already added: no longer a candidate.
    await expect(ministries.candidates(ctx.ministryLeader, choirId, { q: 'Banda' })).resolves.toEqual({ items: [] });
  });

  it('gives Administrators and Auditors the count, never the names (DEC-103)', async () => {
    for (const role of ['administrator', 'auditor'] as const) {
      const detail = await ministries.get(ctx[role], choirId);
      expect(detail).toMatchObject({ participantCount: 2, canReadParticipants: false, canManageParticipants: false });
      await expect(ministries.listParticipants(ctx[role], choirId)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(ministries.candidates(ctx[role], choirId, { q: 'Banda' })).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        ministries.addParticipant(ctx[role], choirId, { membershipId: member.amos }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    const names = await ministries.listParticipants(ctx.secretary, choirId);
    expect(names.items).toHaveLength(2);
  });

  it('hides a ministry from staff who neither lead it nor hold an organization-wide role', async () => {
    await expect(ministries.list(ctx.communications, {})).resolves.toMatchObject({ items: [] });
    await expect(ministries.get(ctx.communications, choirId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(ministries.listParticipants(ctx.communications, choirId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(ministries.get(ctx.secretaryB, choirId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('shows a member the ministries they take part in, without other people', async () => {
    const list = await ministries.list(ctx.member, {});
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ name: 'Choir', isParticipant: true, participantCount: null, canReadParticipants: false });
    const detail = await ministries.get(ctx.member, choirId);
    expect(detail.leaders).toEqual([]);
    await expect(ministries.listParticipants(ctx.member, choirId)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets a Secretary remove a participant, keeping the history', async () => {
    const before = await ministries.listParticipants(ctx.secretary, choirId);
    const amos = before.items.find(({ displayName }) => displayName === 'Amos Banda')!;
    const after = await ministries.removeParticipant(ctx.secretary, choirId, amos.id);
    expect(after.items.map(({ displayName }) => displayName)).toEqual(['Ruth Banda']);
    await expect(ministries.removeParticipant(ctx.secretary, choirId, amos.id)).rejects.toBeInstanceOf(NotFoundException);
    const rows = await asOperator((transaction) =>
      transaction.ministryParticipant.findMany({ where: { membershipId: member.amos }, select: { endCause: true } }),
    );
    expect(rows).toEqual([{ endCause: 'REMOVED' }]);
  });

  it('ends leadership: the former leader no longer sees the ministry', async () => {
    const detail = await ministries.get(ctx.pastor, choirId);
    const leader = detail.leaders[0];
    const after = await ministries.removeLeader(ctx.pastor, choirId, leader.id);
    expect(after.leaders).toEqual([]);
    await expect(ministries.list(ctx.ministryLeader, {})).resolves.toMatchObject({ items: [] });
  });

  it('renames, then archives; an archived ministry is final', async () => {
    const renamed = await ministries.update(ctx.administrator, choirId, { name: 'Choir and Music' });
    expect(renamed.name).toBe('Choir and Music');
    await expect(ministries.update(ctx.administrator, choirId, { name: 'Choir and Music' })).rejects.toThrow(
      'The change does not alter anything.',
    );
    const archived = await ministries.archive(ctx.pastor, choirId);
    expect(archived.archivedAt).not.toBeNull();
    expect(archived).toMatchObject({ canManage: false, canManageParticipants: false });

    await expect(ministries.update(ctx.pastor, choirId, { name: 'Again' })).rejects.toThrow(
      new ConflictException(MINISTRY_ARCHIVED_MESSAGE),
    );
    await expect(
      ministries.addParticipant(ctx.secretary, choirId, { membershipId: member.amos }),
    ).rejects.toThrow(new ConflictException(MINISTRY_ARCHIVED_MESSAGE));
    await expect(ministries.list(ctx.pastor, {})).resolves.toMatchObject({ items: [] });
    const withArchived = await ministries.list(ctx.pastor, { includeArchived: true });
    expect(withArchived.items.map(({ name }) => name)).toEqual(['Choir and Music']);
    // The name is free again for a new ministry.
    await expect(ministries.create(ctx.pastor, { name: 'Choir and Music' })).resolves.toMatchObject({ name: 'Choir and Music' });
  });

  it('audits every change by row id, never by name', async () => {
    const events = await setup.auditEvent.findMany({
      where: { tenantId, eventType: { startsWith: 'ministry.' } },
      select: { eventType: true, actorAccountId: true, metadata: true },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map(({ eventType }) => eventType)).toEqual([
      'ministry.created',
      'ministry.leader.added',
      'ministry.participant.added',
      'ministry.participant.added',
      'ministry.participant.removed',
      'ministry.leader.removed',
      'ministry.updated',
      'ministry.archived',
      'ministry.created',
    ]);
    expect(JSON.stringify(events)).not.toMatch(/Ruth|Amos|Banda/);
    expect(events[2].actorAccountId).toBe(account.ministryLeader);
  });
});
