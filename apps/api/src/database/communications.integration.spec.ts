import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { EmailOutboxWorker } from '../communications/email-outbox.worker';
import { startSmtpSink } from '../test-support/smtp-sink';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const RLS_VIOLATION = /row-level security/;
const R = OrganizationRole;

/**
 * PostgreSQL enforcement of communications (migration
 * 20261201150000_communications; DEC-116 to DEC-119).
 */
describe.skipIf(!enabled)('communications (PostgreSQL)', () => {
  let runtime: PrismaService;
  let secondRuntime: PrismaService;
  let setup: PrismaClient;

  const runId = randomUUID().slice(0, 8);
  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    administrator: randomUUID(),
    pastor: randomUUID(),
    communications: randomUUID(),
    secretary: randomUUID(),
    auditor: randomUUID(),
    leader: randomUUID(),
    treasurer: randomUUID(),
    member: randomUUID(), // takes part in ministry A
    otherMember: randomUUID(),
    stranger: randomUUID(), // no connection to org A
    unverified: randomUUID(),
  };
  const ministry = { a: randomUUID(), b: randomUUID() };

  const inOrg = <T>(
    actor: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { flag?: string | null; organizationId?: string; client?: PrismaService } = {},
  ) =>
    (options.client ?? runtime).withTenantOrganizationAndUserAccount(tenantId, options.organizationId ?? orgA, actor, async (transaction) => {
      const flag = options.flag === undefined ? 'app.announcement_action' : options.flag;
      if (flag) await transaction.$queryRawUnsafe(`SELECT set_config('${flag}', 'true', true)`);
      return operation(transaction);
    });

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });

  const createAnnouncement = (actor: string, data: Partial<Prisma.AnnouncementUncheckedCreateInput> = {}) => {
    const id = randomUUID();
    return inOrg(actor, async (transaction) => {
      await transaction.announcement.createMany({
        data: { id, tenantId, organizationId: orgA, title: 'Sunday notice', body: 'Service starts at nine.', createdByAccountId: actor, ...data },
      });
      return id;
    });
  };
  const updateAnnouncement = (actor: string, id: string, data: Prisma.AnnouncementUpdateManyMutationInput) =>
    inOrg(actor, (transaction) => transaction.announcement.updateMany({ where: { id }, data }));
  const visible = (actor: string) =>
    inOrg(actor, async (transaction) => (await transaction.announcement.findMany({ select: { id: true } })).map(({ id }) => id), {
      flag: null,
    });

  const notify = (recipient: string, key: string, options: { flag?: string | null; link?: string } = {}) =>
    inOrg(
      account.pastor,
      (transaction) =>
        transaction.notification.createMany({
          data: {
            tenantId,
            organizationId: orgA,
            recipientAccountId: recipient,
            category: 'ANNOUNCEMENT',
            title: 'New announcement',
            dedupeKey: key,
            link: options.link ?? '/app/announcements',
          },
          skipDuplicates: true,
        }),
      { flag: options.flag === undefined ? 'app.notification_action' : options.flag },
    );
  const inbox = (actor: string) =>
    runtime.withUserAccount(actor, (transaction) => transaction.notification.findMany({ select: { id: true, dedupeKey: true, readAt: true } }));

  const enqueue = (recipient: string, key: string, category: 'ANNOUNCEMENT' | 'EVENT' = 'ANNOUNCEMENT') =>
    inOrg(
      account.pastor,
      (transaction) =>
        transaction.emailOutbox.createMany({
          data: { tenantId, organizationId: orgA, recipientAccountId: recipient, category, subject: 'Notice', bodyText: 'Hello', idempotencyKey: key },
          skipDuplicates: true,
        }),
      { flag: 'app.notification_action' },
    );
  const claim = (client: PrismaService = runtime, limit = 50) =>
    client.$queryRaw<Array<{ id: string; email: string; attempts: number }>>`SELECT * FROM "email_outbox_claim"(${limit}::integer)`;
  const complete = (id: string, sent: boolean, error: string | null = null) =>
    runtime.$executeRaw`SELECT "email_outbox_complete"(${id}::uuid, ${sent}, ${error}::text)`;
  const outboxRow = (key: string) => asOperator((transaction) => transaction.emailOutbox.findUniqueOrThrow({ where: { idempotencyKey: key } }));
  const key = (label: string) => `test:${runId}:${label}`;

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    secondRuntime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), secondRuntime.$connect(), setup.$connect()]);

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Communications ${runId}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Comms A ${runId}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Comms B ${runId}`, type: 'CHURCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `comms-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: id === account.unverified ? null : new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: [account.administrator, account.pastor].map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      const assign = (userAccountId: string, role: OrganizationRole, organizationId = orgA) => ({ userAccountId, organizationId, tenantId, role });
      await transaction.organizationAssignment.createMany({
        data: [
          assign(account.administrator, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.pastor, R.PASTOR_CHURCH_LEADER),
          assign(account.communications, R.COMMUNICATIONS_OFFICER),
          assign(account.secretary, R.MEMBERSHIP_SECRETARY),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.leader, R.MINISTRY_LEADER),
          assign(account.treasurer, R.TREASURER),
          assign(account.unverified, R.MEMBERSHIP_SECRETARY),
          assign(account.stranger, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });
      const memberships: Record<string, string> = {};
      for (const accountId of [account.member, account.otherMember]) {
        const personId = randomUUID();
        memberships[accountId] = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName: 'Comms member' } });
        await transaction.membership.create({
          data: { id: memberships[accountId], tenantId, organizationId: orgA, personId, status: MembershipStatus.ACTIVE },
        });
        await transaction.accountPersonLink.create({ data: { userAccountId: accountId, personId, tenantId } });
      }
      await transaction.ministry.createMany({
        data: [
          { id: ministry.a, tenantId, organizationId: orgA, name: 'Choir' },
          { id: ministry.b, tenantId, organizationId: orgA, name: 'Ushers' },
        ],
      });
      await transaction.ministryLeader.create({ data: { tenantId, organizationId: orgA, ministryId: ministry.a, userAccountId: account.leader } });
      await transaction.ministryParticipant.create({
        data: { tenantId, organizationId: orgA, ministryId: ministry.a, membershipId: memberships[account.member] },
      });
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.emailOutbox.deleteMany({ where: { tenantId } });
        await transaction.notification.deleteMany({ where: { tenantId } });
        await transaction.emailPreference.deleteMany({ where: { userAccountId: { in: Object.values(account) } } });
        await transaction.announcement.deleteMany({ where: { tenantId } });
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
      await Promise.all([runtime?.$disconnect(), secondRuntime?.$disconnect(), setup?.$disconnect()]);
    }
  }, 60_000);

  describe('announcements (DEC-116)', () => {
    it.each([
      ['an Administrator', account.administrator],
      ['a Pastor', account.pastor],
      ['a Communications Officer', account.communications],
    ])('%s may draft for the church or for staff', async (_label, actor) => {
      await expect(createAnnouncement(actor)).resolves.toEqual(expect.any(String));
      await expect(createAnnouncement(actor, { audience: 'STAFF' })).resolves.toEqual(expect.any(String));
    });

    it.each([
      ['a Membership Secretary', account.secretary],
      ['an Auditor', account.auditor],
      ['a Ministry Leader (church-wide)', account.leader],
      ['a member', account.member],
    ])('%s may not draft a church announcement', async (_label, actor) => {
      await expect(createAnnouncement(actor)).rejects.toThrow(RLS_VIOLATION);
    });

    it("lets a ministry's leader write to that ministry only", async () => {
      await expect(createAnnouncement(account.leader, { audience: 'MINISTRY', ministryId: ministry.a })).resolves.toEqual(expect.any(String));
      await expect(createAnnouncement(account.leader, { audience: 'MINISTRY', ministryId: ministry.b })).rejects.toThrow(RLS_VIOLATION);
    });

    it('records publication from the transaction, freezes the content, and makes withdrawal final', async () => {
      const id = await createAnnouncement(account.communications, { emailRequested: true });
      await updateAnnouncement(account.communications, id, { status: 'PUBLISHED', publishedByAccountId: account.administrator });
      const published = await asOperator((transaction) => transaction.announcement.findUniqueOrThrow({ where: { id } }));
      expect(published).toMatchObject({ status: 'PUBLISHED', publishedByAccountId: account.communications, emailRequested: true });

      await expect(updateAnnouncement(account.pastor, id, { title: 'Edited after delivery' })).rejects.toThrow(/cannot be edited/);
      await expect(updateAnnouncement(account.pastor, id, { emailRequested: false })).rejects.toThrow(/cannot be edited/);
      await expect(updateAnnouncement(account.pastor, id, { status: 'DRAFT' })).rejects.toThrow(/cannot return to draft/);
      await expect(updateAnnouncement(account.pastor, id, { status: 'WITHDRAWN' })).rejects.toThrow(/announcements_status_shape_check/);
      await updateAnnouncement(account.pastor, id, { status: 'WITHDRAWN', withdrawReason: 'Wrong date given' });
      await expect(updateAnnouncement(account.pastor, id, { withdrawReason: 'Again' })).rejects.toThrow(/withdrawn announcement cannot be changed/);
    });

    it('shows drafts to organization-wide readers and leaders, and each audience only what was published for it', async () => {
      const draft = await createAnnouncement(account.pastor);
      const church = await createAnnouncement(account.pastor);
      const staff = await createAnnouncement(account.pastor, { audience: 'STAFF' });
      const choir = await createAnnouncement(account.leader, { audience: 'MINISTRY', ministryId: ministry.a });
      const withdrawn = await createAnnouncement(account.pastor);
      for (const id of [church, staff, withdrawn]) await updateAnnouncement(account.pastor, id, { status: 'PUBLISHED' });
      await updateAnnouncement(account.leader, choir, { status: 'PUBLISHED' });
      await updateAnnouncement(account.pastor, withdrawn, { status: 'WITHDRAWN', withdrawReason: 'Posted by mistake' });
      const all = [draft, church, staff, choir, withdrawn];

      for (const actor of [account.administrator, account.pastor, account.secretary, account.communications, account.auditor]) {
        await expect(visible(actor)).resolves.toEqual(expect.arrayContaining(all));
      }
      const member = await visible(account.member);
      expect(member).toEqual(expect.arrayContaining([church, choir]));
      for (const hidden of [draft, staff, withdrawn]) expect(member).not.toContain(hidden);
      const other = await visible(account.otherMember);
      expect(other).toContain(church);
      expect(other).not.toContain(choir);
      const treasurer = await visible(account.treasurer);
      expect(treasurer).toEqual(expect.arrayContaining([church, staff]));
      expect(treasurer).not.toContain(draft);
      const leader = await visible(account.leader);
      expect(leader).toEqual(expect.arrayContaining([church, staff, choir]));
      expect(leader).not.toContain(draft);
    });

    it('never lets the application delete an announcement', async () => {
      const id = await createAnnouncement(account.pastor);
      await expect(
        inOrg(account.pastor, (transaction) => transaction.$executeRaw`DELETE FROM "announcements" WHERE "id" = ${id}::uuid`),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('notifications (DEC-118)', () => {
    it('are created once per cause, only for people connected to the organization, with the purpose flag', async () => {
      await expect(notify(account.member, key('n1'))).resolves.toEqual({ count: 1 });
      await expect(notify(account.member, key('n1'))).resolves.toEqual({ count: 0 });
      await expect(notify(account.stranger, key('n2'))).rejects.toThrow(RLS_VIOLATION);
      await expect(notify(account.member, key('n3'), { flag: null })).rejects.toThrow(RLS_VIOLATION);
      await expect(notify(account.member, key('n4'), { link: 'https://evil.example' })).rejects.toThrow(/notifications_link_check/);
    });

    it('are read only by their recipient, without an organization context, and only the read mark changes', async () => {
      await notify(account.otherMember, key('n5'));
      const own = await inbox(account.otherMember);
      expect(own.map(({ dedupeKey }) => dedupeKey)).toEqual([key('n5')]);
      await expect(inbox(account.member)).resolves.not.toEqual(expect.arrayContaining([expect.objectContaining({ dedupeKey: key('n5') })]));

      await expect(
        runtime.withUserAccount(account.otherMember, (transaction) =>
          transaction.notification.updateMany({ where: { id: own[0].id }, data: { readAt: new Date() } }),
        ),
      ).resolves.toEqual({ count: 1 });
      await expect(
        runtime.withUserAccount(account.member, (transaction) =>
          transaction.notification.updateMany({ where: { id: own[0].id }, data: { readAt: null } }),
        ),
      ).resolves.toEqual({ count: 0 });
      await expect(
        runtime.withUserAccount(account.otherMember, (transaction) =>
          transaction.notification.updateMany({ where: { id: own[0].id }, data: { title: 'Changed' } }),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        runtime.withUserAccount(account.otherMember, (transaction) =>
          transaction.$executeRaw`DELETE FROM "notifications" WHERE "id" = ${own[0].id}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('email preferences (DEC-119)', () => {
    it('are each account’s own', async () => {
      await runtime.withUserAccount(account.member, (transaction) =>
        transaction.emailPreference.create({ data: { userAccountId: account.member, announcementEmails: false } }),
      );
      await expect(
        runtime.withUserAccount(account.otherMember, (transaction) => transaction.emailPreference.findMany()),
      ).resolves.toEqual([]);
      await expect(
        runtime.withUserAccount(account.otherMember, (transaction) =>
          transaction.emailPreference.create({ data: { userAccountId: account.member, announcementEmails: true } }),
        ),
      ).rejects.toThrow(/row-level security|Unique constraint/);
    });
  });

  describe('email outbox (DEC-117)', () => {
    it('lets the application queue, once per key, but never read the queue', async () => {
      await expect(enqueue(account.otherMember, key('e1'))).resolves.toEqual({ count: 1 });
      await expect(enqueue(account.otherMember, key('e1'))).resolves.toEqual({ count: 0 });
      await expect(enqueue(account.stranger, key('e2'))).rejects.toThrow(RLS_VIOLATION);
      await expect(
        inOrg(account.pastor, (transaction) => transaction.emailOutbox.findMany(), { flag: 'app.notification_action' }),
      ).rejects.toThrow(/permission denied/);
    });

    it('gives each due message to one worker, skips opted-out and unverified recipients, and records the outcome', async () => {
      await enqueue(account.secretary, key('e3'));
      await enqueue(account.member, key('e4')); // turned announcement emails off above
      await enqueue(account.unverified, key('e5'));
      await enqueue(account.member, key('e6'), 'EVENT'); // event emails still on

      const [first, second] = await Promise.all([claim(runtime), claim(secondRuntime)]);
      const firstIds = new Set(first.map(({ id }) => id));
      expect(second.filter(({ id }) => firstIds.has(id))).toEqual([]);
      const claimed = [...first, ...second];
      const ours = await Promise.all([key('e1'), key('e3'), key('e6')].map(outboxRow));
      expect(claimed.map(({ id }) => id)).toEqual(expect.arrayContaining(ours.map(({ id }) => id)));
      expect(claimed.find(({ id }) => id === ours[1].id)).toMatchObject({ email: `comms-${account.secretary}@example.test`, attempts: 1 });

      await expect(outboxRow(key('e4'))).resolves.toMatchObject({ status: 'SKIPPED' });
      // Unverified recipients are never handed to the worker.
      const unverified = await outboxRow(key('e5'));
      expect(claimed.map(({ id }) => id)).not.toContain(unverified.id);

      await complete(ours[1].id, true);
      await expect(outboxRow(key('e3'))).resolves.toMatchObject({ status: 'SENT' });
      await complete(ours[0].id, false, 'SMTP 421 try later');
      const retried = await outboxRow(key('e1'));
      expect(retried).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'SMTP 421 try later' });
      expect(retried.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
      // Not due yet: a new pass does not take it.
      const again = await claim();
      expect(again.map(({ id }) => id)).not.toContain(retried.id);
    });

    it('gives up after five attempts, even if a worker stopped mid-way', async () => {
      await enqueue(account.otherMember, key('e7'));
      const row = await outboxRow(key('e7'));
      for (let attempt = 1; attempt <= 5; attempt++) {
        await asOperator((transaction) =>
          transaction.emailOutbox.update({ where: { id: row.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } }),
        );
        const claimed = await claim();
        expect(claimed.map(({ id }) => id)).toContain(row.id);
        await complete(row.id, false, `failure ${attempt}`);
      }
      await expect(outboxRow(key('e7'))).resolves.toMatchObject({ status: 'FAILED', attempts: 5, lastError: 'failure 5' });

      // A worker that claimed the fifth attempt and then stopped.
      await enqueue(account.otherMember, key('e8'));
      const stuck = await outboxRow(key('e8'));
      await asOperator((transaction) =>
        transaction.emailOutbox.update({ where: { id: stuck.id }, data: { attempts: 5, nextAttemptAt: new Date(Date.now() - 1000) } }),
      );
      await expect(claim()).resolves.toEqual(expect.not.arrayContaining([expect.objectContaining({ id: stuck.id })]));
      await expect(outboxRow(key('e8'))).resolves.toMatchObject({ status: 'FAILED', lastError: 'Gave up after 5 attempts' });
    });
  });

  // In this file, after the outbox tests above: the worker claims every due
  // message in the database, so it must not run in parallel with them.
  describe('email worker (DEC-117, DEC-119)', () => {
    const worker = (settings: Record<string, string | undefined>) =>
      new EmailOutboxWorker(runtime, { get: (name: string) => settings[name] } as unknown as ConfigService);

    it('sends each due message once to its recipient, honouring preferences', async () => {
      const sink = await startSmtpSink();
      try {
        await enqueue(account.secretary, key('w1'));
        await enqueue(account.member, key('w2')); // announcement emails turned off above
        await enqueue(account.member, key('w3'), 'EVENT');
        await asOperator((transaction) =>
          transaction.emailOutbox.updateMany({ where: { idempotencyKey: { in: [key('w1'), key('w2'), key('w3')] } }, data: { nextAttemptAt: new Date(Date.now() - 1000) } }),
        );
        const sender = worker({ SMTP_URL: `smtp://127.0.0.1:${sink.port}`, EMAIL_FROM: 'Church ERP <noreply@example.test>' });
        const [first, concurrent] = await Promise.all([sender.runOnce(), sender.runOnce()]);
        expect(concurrent).toBe(first); // one pass, shared
        expect(first.failed).toBe(0);

        const delivered = sink.messages.filter(({ to }) => to.some((address) => address.startsWith('comms-')));
        expect(delivered.map(({ to }) => to)).toEqual(
          expect.arrayContaining([[`comms-${account.secretary}@example.test`], [`comms-${account.member}@example.test`]]),
        );
        // One recipient per message, never a shared list.
        expect(sink.messages.every(({ to }) => to.length === 1)).toBe(true);
        await expect(outboxRow(key('w1'))).resolves.toMatchObject({ status: 'SENT' });
        await expect(outboxRow(key('w2'))).resolves.toMatchObject({ status: 'SKIPPED' });
        await expect(outboxRow(key('w3'))).resolves.toMatchObject({ status: 'SENT' });

        const count = sink.messages.length;
        await sender.runOnce();
        expect(sink.messages.filter(({ to }) => to[0] === `comms-${account.secretary}@example.test`)).toHaveLength(1);
        expect(sink.messages.length).toBeGreaterThanOrEqual(count);
      } finally {
        await sink.close();
      }
    }, 60_000);

    it('records a failed delivery without addresses, and retries later', async () => {
      const sink = await startSmtpSink();
      const closedPort = sink.port;
      await sink.close();
      await enqueue(account.secretary, key('w4'));
      await asOperator((transaction) =>
        transaction.emailOutbox.update({ where: { idempotencyKey: key('w4') }, data: { nextAttemptAt: new Date(Date.now() - 1000) } }),
      );
      const result = await worker({ SMTP_URL: `smtp://127.0.0.1:${closedPort}`, EMAIL_FROM: 'noreply@example.test' }).runOnce();
      expect(result.failed).toBeGreaterThanOrEqual(1);
      const row = await outboxRow(key('w4'));
      expect(row).toMatchObject({ status: 'PENDING', attempts: 1 });
      // nodemailer reports a refused connection as ESOCKET during CONN.
      expect(row.lastError).toMatch(/^ESOCKET CONN$|^ECONNREFUSED/);
      expect(row.lastError).not.toMatch(/@/);
      expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    }, 60_000);

    it('uses up no attempts while the mail server is not configured', async () => {
      await enqueue(account.secretary, key('w5'));
      await expect(worker({}).runOnce()).resolves.toMatchObject({ skippedForConfiguration: true, claimed: 0 });
      await expect(outboxRow(key('w5'))).resolves.toMatchObject({ status: 'PENDING', attempts: 0 });
    });
  });
});