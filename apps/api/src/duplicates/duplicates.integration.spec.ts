import { ConflictException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { OrganizationContext } from '../authorization/organization-context';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { NotificationService } from '../communications/notification.service';
import { PrismaService } from '../database/prisma.service';
import { MemberRecordsService } from '../members/member-records.service';
import { MembersService } from '../members/members.service';
import { MembershipRequestsService } from '../membership-requests/membership-requests.service';
import { DuplicateReviewsService, MERGE_PROBLEM_MESSAGES } from './duplicates.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);
const R = OrganizationRole;
const S = MembershipStatus;

/**
 * Duplicate review end to end against PostgreSQL through the real context
 * resolver and services (DEC-120 to DEC-123): flagging when a Secretary adds
 * someone and when a member requests, the warning, the scan, decisions, the
 * two-Secretary merge, audit and Secretaries' notifications. Steps run in
 * order.
 */
describe.skipIf(!enabled)('duplicate review API service (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;
  let duplicates: DuplicateReviewsService;
  let records: MemberRecordsService;
  let requests: MembershipRequestsService;
  let members: MembersService;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const account = {
    secretary: randomUUID(),
    secondSecretary: randomUUID(),
    administrator: randomUUID(),
    auditor: randomUUID(),
    pastor: randomUUID(),
    requester: randomUUID(),
    ruthAccount: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor];
  const existing = { grace: randomUUID(), john: randomUUID(), ruth: randomUUID(), ruthAgain: randomUUID() };
  const ctx = {} as Record<'secretary' | 'secondSecretary' | 'administrator' | 'auditor' | 'pastor', OrganizationContext>;
  let addedGrace = '';
  let requestedJohn = '';

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return operation(transaction);
    });
  const reviewOf = (x: string, y: string) => {
    const [a, b] = [x, y].sort();
    return asOperator((transaction) => transaction.duplicateReview.findFirstOrThrow({ where: { membershipAId: a, membershipBId: b } }));
  };
  const audit = (eventType: string) =>
    asOperator((transaction) =>
      transaction.auditEvent.findMany({
        where: { tenantId, eventType },
        select: { actorAccountId: true, targetId: true, metadata: true },
        orderBy: { occurredAt: 'asc' },
      }),
    );
  const inbox = (accountId: string) =>
    asOperator(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      return transaction.notification.findMany({ where: { recipientAccountId: accountId }, select: { title: true, link: true } });
    });

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) throw new Error('Duplicate review tests require a *_test database.');

    const auditService = new AuditService(runtime);
    const notifications = new NotificationService(runtime, { get: () => undefined } as never);
    duplicates = new DuplicateReviewsService(runtime, auditService, notifications);
    records = new MemberRecordsService(runtime, auditService, duplicates);
    requests = new MembershipRequestsService(runtime, auditService, notifications, duplicates);
    members = new MembersService(runtime);

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Duplicates API ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.create({
        data: { id: orgA, tenantId, name: `Duplicates API ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `duplicates-api-${id}@example.test`,
          passwordHash: 'integration-test-hash',
          status: UserAccountStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        })),
      });
      await transaction.mfaCredential.createMany({
        data: withMfa.map((userAccountId) => ({ userAccountId, encryptedSecret: 'test', enabledAt: new Date() })),
      });
      await transaction.organizationAssignment.createMany({
        data: (
          [
            [account.secretary, R.MEMBERSHIP_SECRETARY],
            [account.secondSecretary, R.MEMBERSHIP_SECRETARY],
            [account.administrator, R.ORGANIZATION_ADMINISTRATOR],
            [account.auditor, R.READ_ONLY_AUDITOR],
            [account.pastor, R.PASTOR_CHURCH_LEADER],
          ] as const
        ).map(([userAccountId, role]) => ({ userAccountId, organizationId: orgA, tenantId, role })),
      });
      for (const [id, givenName, familyName, number] of [
        [existing.grace, 'Grace', 'Mwale', 'GM-1'],
        [existing.john, 'John', 'Banda', null],
        [existing.ruth, 'Ruth', 'Phiri', null],
        [existing.ruthAgain, 'Ruth', 'Phiri', 'RP-2'],
      ] as const) {
        const personId = randomUUID();
        await transaction.person.create({ data: { id: personId, tenantId, givenName, familyName } });
        await transaction.membership.createMany({
          data: [{ id, tenantId, organizationId: orgA, personId, status: S.ACTIVE, membershipNumber: number }],
        });
        if (id === existing.ruthAgain) {
          await transaction.accountPersonLink.create({ data: { userAccountId: account.ruthAccount, personId, tenantId } });
        }
      }
    });

    const contexts = new OrganizationContextService(runtime);
    for (const key of ['secretary', 'secondSecretary', 'administrator', 'auditor', 'pastor'] as const) {
      ctx[key] = await contexts.resolve(account[key], orgA);
    }
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.notification.deleteMany({ where: { tenantId } });
        await transaction.auditEvent.deleteMany({ where: { tenantId } });
        await transaction.duplicateReview.deleteMany({ where: { tenantId } });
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

  it('warns a Secretary before adding someone who matches; other roles cannot ask', async () => {
    const { matches } = await duplicates.nameCheck(ctx.secretary, { givenName: 'grace', familyName: 'MWALE' });
    expect(matches).toEqual([expect.objectContaining({ membershipId: existing.grace, displayName: 'Grace Mwale', status: S.ACTIVE })]);
    await expect(duplicates.nameCheck(ctx.administrator, { givenName: 'Grace', familyName: 'Mwale' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('flags a record a Secretary adds anyway, and tells the other Secretaries', async () => {
    const created = await records.create(ctx.secretary, { givenName: 'Gráce', familyName: 'Mwale' });
    addedGrace = created.id;
    expect(created.possibleDuplicates).toBe(1);
    await expect(reviewOf(addedGrace, existing.grace)).resolves.toMatchObject({
      status: 'OPEN',
      source: 'ENTRY',
      flaggedByAccountId: account.secretary,
    });
    await expect(audit('duplicate.flagged')).resolves.toEqual([
      { actorAccountId: account.secretary, targetId: addedGrace, metadata: { source: 'ENTRY', flagged: 1 } },
    ]);
    await expect(inbox(account.secondSecretary)).resolves.toContainEqual({
      title: 'Possible duplicate records are waiting for review',
      link: '/app/duplicates',
    });
    // Never the actor.
    expect((await inbox(account.secretary)).some(({ link }) => link === '/app/duplicates')).toBe(false);
  });

  it('flags a self-service request without telling the requester anything', async () => {
    const created = await requests.createRequest(account.requester, { organizationId: orgA, givenName: 'John', familyName: 'Banda' });
    requestedJohn = created.id;
    expect(JSON.stringify(created)).not.toMatch(/duplicate/i);
    await expect(reviewOf(requestedJohn, existing.john)).resolves.toMatchObject({
      source: 'REQUEST',
      flaggedByAccountId: account.requester,
    });
  });

  it('scans existing records, for Secretaries only', async () => {
    await expect(duplicates.scan(ctx.administrator)).rejects.toThrow(ForbiddenException);
    await expect(duplicates.scan(ctx.secretary)).resolves.toEqual({ flagged: 1 }); // the two Ruths
    await expect(duplicates.scan(ctx.secretary)).resolves.toEqual({ flagged: 0 });
  });

  it('lists open reviews to Secretaries, Administrators and Auditors, with both records', async () => {
    for (const context of [ctx.secretary, ctx.administrator, ctx.auditor]) {
      const list = await duplicates.list(context, {});
      expect(list.open).toBe(3);
      expect(list.canResolve).toBe(context === ctx.secretary);
      const grace = list.items.find(({ records: pair }) => pair.some((record) => record?.membershipId === addedGrace))!;
      expect(grace.records.map((record) => record!.displayName).sort()).toEqual(['Grace Mwale', 'Gráce Mwale']);
    }
    await expect(duplicates.list(ctx.pastor, {})).rejects.toThrow(ForbiddenException);
  });

  it('shows the facts a reviewer needs, with attendance and ministry counts for Secretaries only', async () => {
    const review = await reviewOf(existing.ruth, existing.ruthAgain);
    const forSecretary = await duplicates.get(ctx.secretary, review.id);
    const linked = forSecretary.records.find(({ membershipId }) => membershipId === existing.ruthAgain)!;
    expect(linked).toMatchObject({ hasSignInAccount: true, transferInProgress: false, attendanceMarks: 0, ministryPlaces: 0, keepProblem: null });
    expect(forSecretary.can).toEqual({ decide: true, approve: false, decline: false });

    const forAdministrator = await duplicates.get(ctx.administrator, review.id);
    expect(forAdministrator.records.every(({ attendanceMarks, ministryPlaces }) => attendanceMarks === null && ministryPlaces === null)).toBe(true);
    expect(forAdministrator.can).toEqual({ decide: false, approve: false, decline: false });
    await expect(duplicates.get(ctx.secretary, randomUUID())).rejects.toThrow(NotFoundException);
  });

  it('explains why a pending record cannot be kept over an approved one', async () => {
    const review = await reviewOf(addedGrace, existing.grace);
    const detail = await duplicates.get(ctx.secretary, review.id);
    expect(detail.records.find(({ membershipId }) => membershipId === addedGrace)!.keepProblem).toBe(
      MERGE_PROBLEM_MESSAGES.duplicate_keep_approved,
    );
    await expect(
      duplicates.propose(ctx.secretary, review.id, { keepMembershipId: addedGrace, reason: 'Entered twice' }),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('records "not the same person" once', async () => {
    const review = await reviewOf(requestedJohn, existing.john);
    await expect(duplicates.notSame(ctx.secretary, review.id, 'Father and son')).resolves.toMatchObject({
      status: 'NOT_DUPLICATE',
      decisionReason: 'Father and son',
      decidedByYou: true,
    });
    await expect(duplicates.notSame(ctx.secondSecretary, review.id, 'Again')).rejects.toThrow(ConflictException);
  });

  it('merges only with a second Secretary, and the merged record leaves the member list', async () => {
    const review = await reviewOf(addedGrace, existing.grace);
    const proposed = await duplicates.propose(ctx.secretary, review.id, { keepMembershipId: existing.grace, reason: 'Entered twice' });
    expect(proposed).toMatchObject({ status: 'MERGE_PROPOSED', proposedByYou: true, can: { decide: false, approve: false, decline: true } });
    await expect(inbox(account.secondSecretary)).resolves.toContainEqual({
      title: 'A merge of duplicate records is waiting for approval',
      link: `/app/duplicates/${review.id}`,
    });
    await expect(duplicates.approve(ctx.secretary, review.id)).rejects.toThrow(ConflictException);
    await expect((await duplicates.get(ctx.secondSecretary, review.id)).can).toEqual({ decide: false, approve: true, decline: true });

    const { review: merged, moved } = await duplicates.approve(ctx.secondSecretary, review.id);
    expect(merged).toMatchObject({ status: 'MERGED', decidedByYou: true });
    expect(moved).toMatchObject({ keptMembershipId: existing.grace, mergedMembershipId: addedGrace });

    const listed = await members.listMembers(ctx.secretary, {});
    const ids = (listed as { items: Array<{ id: string }> }).items.map(({ id }) => id);
    expect(ids).toContain(existing.grace);
    expect(ids).not.toContain(addedGrace);
    const onlyMerged = (await members.listMembers(ctx.secretary, { status: S.MERGED })) as { items: Array<{ id: string }> };
    expect(onlyMerged.items.map(({ id }) => id)).toEqual([addedGrace]);
    await expect(records.correct(ctx.secretary, addedGrace, { givenName: 'Changed', reason: 'Spelling fixed' })).rejects.toThrow(ConflictException);

    const decided = await duplicates.list(ctx.auditor, { state: 'decided' });
    expect(decided.items.map(({ status }) => status).sort()).toEqual(['MERGED', 'NOT_DUPLICATE']);
  });

  it('lets the proposer withdraw a proposal, reopening the review', async () => {
    const review = await reviewOf(existing.ruth, existing.ruthAgain);
    await duplicates.propose(ctx.secondSecretary, review.id, { keepMembershipId: existing.ruth, reason: 'Entered twice' });
    const declined = await duplicates.decline(ctx.secondSecretary, review.id); // the proposer withdraws
    expect(declined).toMatchObject({ status: 'OPEN', keepMembershipId: null });
  });

  it('audits every decision by review id as the person who made it, without names', async () => {
    const events = await asOperator((transaction) =>
      transaction.auditEvent.findMany({
        where: { tenantId, eventType: { startsWith: 'duplicate.' } },
        select: { eventType: true, actorAccountId: true, metadata: true },
        orderBy: { occurredAt: 'asc' },
      }),
    );
    expect(events.map(({ eventType, actorAccountId }) => [eventType, actorAccountId])).toEqual([
      ['duplicate.flagged', account.secretary],
      ['duplicate.flagged', account.requester],
      ['duplicate.scanned', account.secretary],
      ['duplicate.scanned', account.secretary],
      ['duplicate.not_same', account.secretary],
      ['duplicate.merge_proposed', account.secretary],
      ['duplicate.merged', account.secondSecretary],
      ['duplicate.merge_proposed', account.secondSecretary],
      ['duplicate.merge_declined', account.secondSecretary],
    ]);
    expect(JSON.stringify(events)).not.toMatch(/Grace|John|Ruth|Father/);
  });
});
