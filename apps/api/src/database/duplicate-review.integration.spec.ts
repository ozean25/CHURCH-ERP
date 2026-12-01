import { randomUUID } from 'node:crypto';
import { MembershipStatus, OrganizationRole, Prisma, PrismaClient, UserAccountStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from './prisma.service';

const runtimeDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
const enabled = Boolean(runtimeDatabaseUrl && setupDatabaseUrl);

const R = OrganizationRole;
const S = MembershipStatus;

/**
 * PostgreSQL enforcement of duplicate review (migrations
 * 20261201170000_membership_merged_status and 20261201171000_duplicate_review;
 * DEC-120 to DEC-123), exercised through the restricted runtime role.
 */
describe.skipIf(!enabled)('duplicate review (PostgreSQL)', () => {
  let runtime: PrismaService;
  let setup: PrismaClient;

  const tenantId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const account = {
    secretary: randomUUID(),
    secondSecretary: randomUUID(),
    administrator: randomUUID(),
    auditor: randomUUID(),
    pastor: randomUUID(),
    member: randomUUID(), // linked to the person of grace2
    esther1: randomUUID(),
    esther2: randomUUID(),
    requester: randomUUID(),
    secretaryB: randomUUID(),
  };
  const withMfa = [account.administrator, account.pastor];

  // Memberships, by person name.
  const m = {
    grace1: randomUUID(), // Grace Mwale, ACTIVE, number GM-1: kept in the merge
    grace2: randomUUID(), // Gráce  MWALE, INACTIVE, linked to account.member: merged away
    graceEnded: randomUUID(), // Mwale Grace, TERMINATED: never paired
    graceOtherUnit: randomUUID(), // Grace Mwale in orgB: never paired with orgA
    john1: randomUUID(), // John Banda
    john2: randomUUID(), // John Banda (a different person): not the same
    ruthAnne: randomUUID(), // Ruth Anne Phiri, no number
    ruthA: randomUUID(), // Ruth A. Phiri, number RP-9: merged into ruthAnne
    ruthBeth: randomUUID(), // Ruth Beth Phiri: middle names conflict
    esther1: randomUUID(), // Esther Lungu, linked to account.esther1
    esther2: randomUUID(), // Esther Lungu, linked to account.esther2
    amos1: randomUUID(), // Amos Tembo, ACTIVE
    amos2: randomUUID(), // Amos Tembo, PENDING_APPROVAL request by account.requester
    mary1: randomUUID(), // Mary Zulu, transfer in progress
    mary2: randomUUID(), // Mary Zulu
  };
  const person: Record<string, string> = {};
  const session = { s1: randomUUID(), s2: randomUUID(), s3: randomUUID() };
  const ministry = { choir: randomUUID(), youth: randomUUID() };

  const asRole = <T>(
    actor: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    organizationId = orgA,
  ) => runtime.withTenantOrganizationAndUserAccount(tenantId, organizationId, actor, operation);

  const asOperator = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) =>
    setup.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
      await transaction.$queryRaw`SELECT set_config('app.membership_transfer_admin', 'true', true)`;
      return operation(transaction);
    });

  const call = (actor: string, sql: Prisma.Sql, organizationId = orgA) =>
    asRole(actor, (transaction) => transaction.$queryRaw<Array<Record<string, unknown>>>(sql), organizationId);
  const exec = (actor: string, sql: Prisma.Sql, organizationId = orgA) =>
    asRole(actor, (transaction) => transaction.$executeRaw(sql), organizationId);

  const scan = async (actor: string) => {
    const [row] = await call(actor, Prisma.sql`SELECT "app_duplicate_scan"() AS count`);
    return row.count as number;
  };
  const pairKey = (x: string, y: string) => [x, y].sort().join(':');
  const reviewFor = (x: string, y: string) => {
    const [a, b] = [x, y].sort();
    return asOperator((transaction) =>
      transaction.duplicateReview.findFirst({ where: { membershipAId: a, membershipBId: b }, orderBy: { flaggedAt: 'desc' } }),
    );
  };
  const visibleReviews = async (actor: string, organizationId = orgA) =>
    (
      await asRole(
        actor,
        (transaction) => transaction.duplicateReview.findMany({ select: { membershipAId: true, membershipBId: true } }),
        organizationId,
      )
    ).map(({ membershipAId, membershipBId }) => pairKey(membershipAId, membershipBId));
  const propose = (actor: string, reviewId: string, keep: string, reason = 'Same person, entered twice') =>
    exec(actor, Prisma.sql`SELECT "app_duplicate_propose_merge"(${reviewId}::uuid, ${keep}::uuid, ${reason})`);
  const merge = async (actor: string, reviewId: string) => {
    const [row] = await call(actor, Prisma.sql`SELECT "app_duplicate_merge"(${reviewId}::uuid) AS result`);
    return row.result as Record<string, unknown>;
  };

  beforeAll(async () => {
    const url = new URL(runtimeDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    runtime = new PrismaService({ datasources: { db: { url: url.toString() } } });
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await Promise.all([runtime.$connect(), setup.$connect()]);
    const [database] = await setup.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
    if (!database?.name.toLowerCase().endsWith('_test')) throw new Error('Duplicate review tests require a *_test database.');

    await asOperator(async (transaction) => {
      await transaction.tenant.create({ data: { id: tenantId, name: `Duplicates ${randomUUID()}`, status: 'ACTIVE' } });
      await transaction.organization.createMany({
        data: [
          { id: orgA, tenantId, name: `Duplicates A ${randomUUID()}`, type: 'CHURCH', status: 'ACTIVE' },
          { id: orgB, tenantId, name: `Duplicates B ${randomUUID()}`, type: 'BRANCH', status: 'ACTIVE' },
        ],
      });
      await transaction.userAccount.createMany({
        data: Object.values(account).map((id) => ({
          id,
          email: `duplicates-${id}@example.test`,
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
          assign(account.secretary, R.MEMBERSHIP_SECRETARY),
          assign(account.secondSecretary, R.MEMBERSHIP_SECRETARY),
          assign(account.administrator, R.ORGANIZATION_ADMINISTRATOR),
          assign(account.auditor, R.READ_ONLY_AUDITOR),
          assign(account.pastor, R.PASTOR_CHURCH_LEADER),
          assign(account.secretaryB, R.MEMBERSHIP_SECRETARY, orgB),
        ],
      });

      const seed: Array<[keyof typeof m, string, string | null, string | null, MembershipStatus, string, Partial<Prisma.MembershipCreateManyInput>?]> = [
        ['grace1', 'Grace', null, 'Mwale', S.ACTIVE, orgA, { membershipNumber: 'GM-1' }],
        ['grace2', 'Gráce', null, '  MWALE ', S.INACTIVE, orgA],
        ['graceEnded', 'Mwale', null, 'Grace', S.TERMINATED, orgA, { endedAt: new Date() }],
        ['graceOtherUnit', 'Grace', null, 'Mwale', S.ACTIVE, orgB],
        ['john1', 'John', null, 'Banda', S.ACTIVE, orgA],
        ['john2', 'john', null, 'banda', S.ACTIVE, orgA],
        ['ruthAnne', 'Ruth', 'Anne', 'Phiri', S.ACTIVE, orgA],
        ['ruthA', 'Ruth', 'A.', 'Phiri', S.ACTIVE, orgA, { membershipNumber: 'RP-9' }],
        ['ruthBeth', 'Ruth', 'Beth', 'Phiri', S.ACTIVE, orgA],
        ['esther1', 'Esther', null, 'Lungu', S.ACTIVE, orgA],
        ['esther2', 'Esther', null, 'Lungu', S.ACTIVE, orgA],
        ['amos1', 'Amos', null, 'Tembo', S.ACTIVE, orgA],
        ['amos2', 'Amos', null, 'Tembo', S.PENDING_APPROVAL, orgA, { requestedByAccountId: account.requester }],
        ['mary1', 'Mary', null, 'Zulu', S.ACTIVE, orgA],
        ['mary2', 'Mary', null, 'Zulu', S.ACTIVE, orgA],
      ];
      for (const [key, givenName, middleName, familyName, status, organizationId, extra] of seed) {
        const personId = randomUUID();
        person[key] = personId;
        await transaction.person.create({ data: { id: personId, tenantId, givenName, middleName, familyName } });
        await transaction.membership.createMany({
          data: [{ id: m[key], tenantId, organizationId, personId, status, ...(extra ?? {}) }],
        });
      }
      await transaction.accountPersonLink.createMany({
        data: [
          { userAccountId: account.member, personId: person.grace2, tenantId },
          { userAccountId: account.esther1, personId: person.esther1, tenantId },
          { userAccountId: account.esther2, personId: person.esther2, tenantId },
        ],
      });

      // grace1 attended s1 and s2; grace2 attended s2 and s3.
      await transaction.attendanceSession.createMany({
        data: Object.values(session).map((id, index) => ({
          id,
          tenantId,
          organizationId: orgA,
          gatheringName: `Sunday ${index + 1}`,
          occurredAt: new Date(Date.UTC(2026, 10, index + 1, 8)),
          headcountTotal: 50,
        })),
      });
      await transaction.attendanceRecord.createMany({
        data: [
          [session.s1, m.grace1],
          [session.s2, m.grace1],
          [session.s2, m.grace2],
          [session.s3, m.grace2],
        ].map(([sessionId, membershipId]) => ({ tenantId, organizationId: orgA, sessionId, membershipId })),
      });
      // grace1 sings in the choir; grace2 in the choir and the youth ministry.
      await transaction.ministry.createMany({
        data: [
          { id: ministry.choir, tenantId, organizationId: orgA, name: `Choir ${randomUUID()}` },
          { id: ministry.youth, tenantId, organizationId: orgA, name: `Youth ${randomUUID()}` },
        ],
      });
      await transaction.ministryParticipant.createMany({
        data: [
          [ministry.choir, m.grace1],
          [ministry.choir, m.grace2],
          [ministry.youth, m.grace2],
        ].map(([ministryId, membershipId]) => ({ tenantId, organizationId: orgA, ministryId, membershipId })),
      });
      // Mary's first record is being transferred to the branch.
      await transaction.membershipTransfer.create({
        data: {
          tenantId,
          membershipId: m.mary1,
          sourceOrganizationId: orgA,
          targetOrganizationId: orgB,
          initiatedByAccountId: account.secretary,
          memberAuthorizationConfirmedAt: new Date(),
        },
      });
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await asOperator(async (transaction) => {
        await transaction.duplicateReview.deleteMany({ where: { tenantId } });
        await transaction.membershipTransfer.deleteMany({ where: { tenantId } });
        await transaction.ministryParticipant.deleteMany({ where: { tenantId } });
        await transaction.ministry.deleteMany({ where: { tenantId } });
        await transaction.attendanceRecord.deleteMany({ where: { tenantId } });
        await transaction.attendanceSession.deleteMany({ where: { tenantId } });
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

  it('matches names ignoring case, accents, spacing and order, with compatible middle names (DEC-121)', async () => {
    const cases: Array<[string[], string[], boolean]> = [
      [['Grace', '', 'Mwale'], ['  gráce ', null as unknown as string, 'MWALE'], true],
      [['Grace', '', 'Mwale'], ['Mwale', '', 'Grace'], true],
      [['Mary-Jane', '', "O'Neil"], ['mary jane', '', 'oneil'], false],
      [['Mary-Jane', '', "O'Neil"], ['mary jane', '', 'o neil'], true],
      [['Ruth', 'Anne', 'Phiri'], ['Ruth', 'A.', 'Phiri'], true],
      [['Ruth', 'Anne', 'Phiri'], ['Ruth', 'Beth', 'Phiri'], false],
      [['Ruth', 'Anne', 'Phiri'], ['Ruth', '', 'Phiri'], true],
      [['Ruth', '', 'Phiri'], ['Ruth', '', 'Banda'], false],
      [['Chanda', '', ''], ['chanda', '', ''], true],
      [['Chanda', '', ''], ['', '', 'Chanda'], false],
    ];
    for (const [[g1, m1, f1], [g2, m2, f2], expected] of cases) {
      const [row] = await setup.$queryRaw<Array<{ match: boolean }>>`
        SELECT "app_person_names_match"(${g1}, ${m1 || null}, ${f1 || null}, ${g2}, ${m2 || null}, ${f2 || null}) AS match
      `;
      expect({ pair: `${g1} ${m1} ${f1} / ${g2} ${m2} ${f2}`, match: row.match }).toEqual({
        pair: `${g1} ${m1} ${f1} / ${g2} ${m2} ${f2}`,
        match: expected,
      });
    }
  });

  it('lets only a Secretary scan, flagging each current pair in the unit once (DEC-120)', async () => {
    for (const actor of [account.administrator, account.auditor, account.pastor, account.member]) {
      await expect(scan(actor)).rejects.toThrow(/duplicate_not_authorized|Only a Membership Secretary/);
    }
    await expect(scan(account.secretary)).resolves.toBe(6);
    await expect(scan(account.secondSecretary)).resolves.toBe(0);

    const expected = [
      pairKey(m.grace1, m.grace2),
      pairKey(m.john1, m.john2),
      pairKey(m.ruthAnne, m.ruthA),
      pairKey(m.esther1, m.esther2),
      pairKey(m.amos1, m.amos2),
      pairKey(m.mary1, m.mary2),
    ].sort();
    expect((await visibleReviews(account.secretary)).sort()).toEqual(expected);
    // A terminated record, another unit and a conflicting middle name are never paired.
    const all = (await visibleReviews(account.secretary)).join(' ');
    expect(all).not.toContain(m.graceEnded);
    expect(all).not.toContain(m.graceOtherUnit);
    expect(all).not.toContain(m.ruthBeth);
    await expect(scan(account.secretaryB).catch(() => null)).resolves.toBeNull(); // wrong unit context
  });

  it('shows reviews to Secretaries, Administrators and Auditors of the unit only (DEC-122)', async () => {
    for (const actor of [account.secretary, account.administrator, account.auditor]) {
      await expect(visibleReviews(actor)).resolves.toHaveLength(6);
    }
    for (const actor of [account.pastor, account.member]) {
      await expect(visibleReviews(actor)).resolves.toEqual([]);
    }
    await expect(visibleReviews(account.secretaryB, orgB)).resolves.toEqual([]);
  });

  it('gives the application no direct way to write reviews', async () => {
    const review = (await reviewFor(m.john1, m.john2))!;
    await expect(
      asRole(account.secretary, (transaction) =>
        transaction.duplicateReview.updateMany({ where: { id: review.id }, data: { status: 'NOT_DUPLICATE' } }),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asRole(account.secretary, (transaction) =>
        transaction.duplicateReview.createMany({
          data: { tenantId, organizationId: orgA, membershipAId: [m.john1, m.ruthBeth].sort()[0], membershipBId: [m.john1, m.ruthBeth].sort()[1], source: 'SCAN' },
        }),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('flags a new record at entry, and a request only for its own requester', async () => {
    const newcomer = randomUUID();
    const request = randomUUID();
    await asOperator(async (transaction) => {
      for (const [id, givenName, familyName, extra] of [
        [newcomer, 'JOHN', 'Banda', { createdByAccountId: account.secretary }],
        [request, 'Amos', 'Tembo', { requestedByAccountId: account.requester }],
      ] as const) {
        const personId = randomUUID();
        person[id] = personId;
        await transaction.person.create({ data: { id: personId, tenantId, givenName, familyName } });
        await transaction.membership.createMany({
          data: [{ id, tenantId, organizationId: orgA, personId, status: S.PENDING_APPROVAL, ...extra }],
        });
      }
    });
    const flag = (actor: string, id: string, source: 'ENTRY' | 'REQUEST' | 'SCAN') =>
      call(actor, Prisma.sql`SELECT "app_duplicate_flag"(${id}::uuid, ${source}::"DuplicateReviewSource") AS count`);

    await expect(flag(account.member, newcomer, 'ENTRY')).rejects.toThrow(/duplicate_not_authorized|Only a Membership/);
    await expect(flag(account.secretary, newcomer, 'SCAN')).rejects.toThrow(/Use the scan/);
    await expect(flag(account.secretary, newcomer, 'ENTRY')).resolves.toEqual([{ count: 2 }]); // both Johns
    await expect(flag(account.secretary, newcomer, 'ENTRY')).resolves.toEqual([{ count: 0 }]);
    await expect(flag(account.requester, request, 'REQUEST')).resolves.toEqual([{ count: 2 }]); // both current Amos Tembo records
    await expect(reviewFor(request, m.amos1)).resolves.toMatchObject({ source: 'REQUEST', flaggedByAccountId: account.requester });

    // Clean these up so the counts below stay about the seeded records.
    await asOperator(async (transaction) => {
      await transaction.duplicateReview.deleteMany({
        where: { OR: [{ membershipAId: { in: [newcomer, request] } }, { membershipBId: { in: [newcomer, request] } }] },
      });
      await transaction.membership.updateMany({
        where: { id: { in: [newcomer, request] } },
        data: { status: S.REJECTED },
      });
    });
  });

  it('warns a Secretary of matching current records before adding someone', async () => {
    const rows = await call(account.secretary, Prisma.sql`SELECT * FROM "app_duplicate_matches"('grace', NULL, 'mwale') AS id`);
    expect(rows.map(({ id }) => id).sort()).toEqual([m.grace1, m.grace2].sort());
    await expect(
      call(account.administrator, Prisma.sql`SELECT * FROM "app_duplicate_matches"('grace', NULL, 'mwale') AS id`),
    ).rejects.toThrow(/duplicate_not_authorized|Only a Membership/);
  });

  it('records "not the same person" with a reason, and never flags that pair again', async () => {
    const review = (await reviewFor(m.john1, m.john2))!;
    await expect(
      exec(account.administrator, Prisma.sql`SELECT "app_duplicate_not_same"(${review.id}::uuid, 'Father and son')`),
    ).rejects.toThrow(/Only a Membership/);
    await expect(
      exec(account.secretary, Prisma.sql`SELECT "app_duplicate_not_same"(${review.id}::uuid, 'no')`),
    ).rejects.toThrow(/duplicate_reviews_reason_length/);
    await exec(account.secretary, Prisma.sql`SELECT "app_duplicate_not_same"(${review.id}::uuid, ' Father and son ')`);
    await expect(reviewFor(m.john1, m.john2)).resolves.toMatchObject({
      status: 'NOT_DUPLICATE',
      decidedByAccountId: account.secretary,
      decisionReason: 'Father and son',
    });
    await expect(scan(account.secretary)).resolves.toBe(0);
    await expect(propose(account.secretary, review.id, m.john1)).rejects.toThrow(/duplicate_review_state|NOT_DUPLICATE/);
  });

  it.each([
    ['both people have their own sign-in account', 'esther1', 'esther2', 'esther1', /duplicate_two_accounts/],
    ['the record to keep is pending while the other is approved', 'amos1', 'amos2', 'amos2', /duplicate_keep_approved/],
    ['a transfer is in progress', 'mary1', 'mary2', 'mary2', /duplicate_transfer_in_progress/],
    ['the record to keep is not in the pair', 'mary1', 'mary2', 'grace1', /duplicate_keep_invalid/],
  ] as const)('refuses to propose a merge when %s (DEC-123)', async (_label, x, y, keep, problem) => {
    const review = (await reviewFor(m[x], m[y]))!;
    await expect(propose(account.secretary, review.id, m[keep])).rejects.toThrow(problem);
    await expect(reviewFor(m[x], m[y])).resolves.toMatchObject({ status: 'OPEN' });
  });

  it('needs a second Secretary to approve; a declined proposal reopens the review (DEC-123)', async () => {
    const review = (await reviewFor(m.grace1, m.grace2))!;
    await expect(propose(account.administrator, review.id, m.grace1)).rejects.toThrow(/Only a Membership/);
    await propose(account.secretary, review.id, m.grace1);
    await expect(reviewFor(m.grace1, m.grace2)).resolves.toMatchObject({
      status: 'MERGE_PROPOSED',
      keepMembershipId: m.grace1,
      proposedByAccountId: account.secretary,
    });
    await expect(merge(account.secretary, review.id)).rejects.toThrow(/duplicate_self_approval/);
    await expect(merge(account.administrator, review.id)).rejects.toThrow(/Only a Membership/);

    await exec(account.secondSecretary, Prisma.sql`SELECT "app_duplicate_decline_merge"(${review.id}::uuid)`);
    await expect(reviewFor(m.grace1, m.grace2)).resolves.toMatchObject({ status: 'OPEN', keepMembershipId: null, proposedByAccountId: null });
    await expect(merge(account.secondSecretary, review.id)).rejects.toThrow(/duplicate_review_state/);
  });

  it('merges: marks, ministry places and the sign-in link move; the other record ends as Merged', async () => {
    const review = (await reviewFor(m.grace1, m.grace2))!;
    await propose(account.secretary, review.id, m.grace1, 'Same person, entered twice');
    await expect(merge(account.secondSecretary, review.id)).resolves.toEqual({
      keptMembershipId: m.grace1,
      mergedMembershipId: m.grace2,
      attendanceMarks: 1,
      ministryPlaces: 1,
      membershipNumber: false,
      signInLink: true,
    });

    await asOperator(async (transaction) => {
      await expect(transaction.membership.findUniqueOrThrow({ where: { id: m.grace2 } })).resolves.toMatchObject({
        status: S.MERGED,
        endedAt: expect.any(Date),
      });
      await expect(transaction.membership.findUniqueOrThrow({ where: { id: m.grace1 } })).resolves.toMatchObject({
        status: S.ACTIVE,
        membershipNumber: 'GM-1',
      });
      // s3 moved; s2 stays with the merged record (grace1 was already marked).
      const marks = await transaction.attendanceRecord.findMany({
        where: { membershipId: { in: [m.grace1, m.grace2] } },
        select: { sessionId: true, membershipId: true },
      });
      expect(marks.filter(({ membershipId }) => membershipId === m.grace1).map(({ sessionId }) => sessionId).sort()).toEqual(
        [session.s1, session.s2, session.s3].sort(),
      );
      expect(marks.filter(({ membershipId }) => membershipId === m.grace2).map(({ sessionId }) => sessionId)).toEqual([session.s2]);
      // Youth moved; choir already had grace1; grace2's places ended with the membership.
      const places = await transaction.ministryParticipant.findMany({
        where: { membershipId: { in: [m.grace1, m.grace2] } },
        select: { ministryId: true, membershipId: true, removedAt: true, endCause: true },
      });
      expect(places.filter((p) => p.membershipId === m.grace1 && !p.removedAt).map((p) => p.ministryId).sort()).toEqual(
        [ministry.choir, ministry.youth].sort(),
      );
      expect(places.filter((p) => p.membershipId === m.grace2).every((p) => p.endCause === 'MEMBERSHIP_ENDED')).toBe(true);
      await expect(transaction.accountPersonLink.findUniqueOrThrow({ where: { userAccountId: account.member } })).resolves.toMatchObject({
        personId: person.grace1,
      });
      const history = await transaction.membershipHistory.findMany({
        where: { membershipId: { in: [m.grace1, m.grace2] } },
        select: { membershipId: true, event: true, fromStatus: true, toStatus: true, reason: true, actorAccountId: true, changes: true },
      });
      expect(history).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            membershipId: m.grace2,
            event: 'STATUS_CHANGED',
            fromStatus: S.INACTIVE,
            toStatus: S.MERGED,
            reason: 'Same person, entered twice',
            actorAccountId: account.secondSecretary,
            changes: expect.objectContaining({ mergedInto: m.grace1, reviewId: review.id }),
          }),
          expect.objectContaining({
            membershipId: m.grace1,
            event: 'MERGED',
            changes: expect.objectContaining({ mergedFrom: m.grace2, attendanceMarks: 1, ministryPlaces: 1, signInLink: true }),
          }),
        ]),
      );
    });
    await expect(reviewFor(m.grace1, m.grace2)).resolves.toMatchObject({ status: 'MERGED', decidedByAccountId: account.secondSecretary });
  });

  it('keeps a merged record closed: no status change and no correction', async () => {
    await expect(
      asRole(account.secretary, async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.member_record_action', 'true', true)`;
        return transaction.membership.updateMany({ where: { id: m.grace2 }, data: { membershipNumber: 'X-1' } });
      }),
    ).resolves.toEqual({ count: 0 });
    await expect(
      asRole(account.secretary, async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.member_record_action', 'true', true)`;
        return transaction.person.updateMany({ where: { id: person.grace2 }, data: { givenName: 'Changed' } });
      }),
    ).resolves.toEqual({ count: 0 });
  });

  it('moves the membership number when the kept record has none', async () => {
    const review = (await reviewFor(m.ruthAnne, m.ruthA))!;
    await propose(account.secondSecretary, review.id, m.ruthAnne);
    await expect(merge(account.secretary, review.id)).resolves.toMatchObject({ membershipNumber: true, attendanceMarks: 0 });
    await asOperator(async (transaction) => {
      await expect(transaction.membership.findUniqueOrThrow({ where: { id: m.ruthAnne } })).resolves.toMatchObject({
        membershipNumber: 'RP-9',
      });
      await expect(transaction.membership.findUniqueOrThrow({ where: { id: m.ruthA } })).resolves.toMatchObject({
        membershipNumber: null,
        status: S.MERGED,
      });
    });
  });

  it('closes a review when a record stops being current another way, and it can be flagged afresh', async () => {
    const review = (await reviewFor(m.amos1, m.amos2))!;
    await propose(account.secretary, review.id, m.amos1);
    // The pending request is rejected by a Secretary who did not create it.
    await asRole(account.secondSecretary, async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.member_record_action', 'true', true)`;
      await transaction.membership.updateMany({ where: { id: m.amos2 }, data: { status: S.REJECTED } });
    });
    await expect(reviewFor(m.amos1, m.amos2)).resolves.toMatchObject({
      status: 'CLOSED',
      closedAt: expect.any(Date),
      keepMembershipId: null,
    });
    await expect(merge(account.secondSecretary, review.id)).rejects.toThrow(/duplicate_review_state/);
    await expect(scan(account.secretary)).resolves.toBe(0); // amos2 is no longer current
  });

  it('refuses a merge whose records changed after the proposal', async () => {
    const review = (await reviewFor(m.mary1, m.mary2))!;
    // The transfer is withdrawn, so the merge can be proposed...
    await asOperator((transaction) =>
      transaction.membershipTransfer.updateMany({ where: { membershipId: m.mary1 }, data: { status: 'REJECTED', resolvedAt: new Date() } }),
    );
    await propose(account.secretary, review.id, m.mary1);
    // ...then a new transfer starts before the approval.
    await asOperator((transaction) =>
      transaction.membershipTransfer.create({
        data: {
          tenantId,
          membershipId: m.mary2,
          sourceOrganizationId: orgA,
          targetOrganizationId: orgB,
          initiatedByAccountId: account.secretary,
          memberAuthorizationConfirmedAt: new Date(),
        },
      }),
    );
    await expect(merge(account.secondSecretary, review.id)).rejects.toThrow(/duplicate_transfer_in_progress/);
    await asOperator(async (transaction) => {
      await expect(transaction.membership.findUniqueOrThrow({ where: { id: m.mary2 } })).resolves.toMatchObject({ status: S.ACTIVE });
    });
    await expect(reviewFor(m.mary1, m.mary2)).resolves.toMatchObject({ status: 'MERGE_PROPOSED' });
  });

  it('leaves no purpose flag behind after a call, even a refused one', async () => {
    const flags = await asRole(account.secretary, async (transaction) => {
      await transaction.$queryRaw`SELECT "app_duplicate_scan"()`;
      await transaction.$queryRaw`SELECT "app_duplicate_matches"('x', NULL, 'y')`.catch(() => undefined);
      return transaction.$queryRaw<Array<{ flag: string | null }>>`SELECT current_setting('app.duplicate_action', true) AS flag`;
    });
    expect(flags[0].flag ?? '').toBe('');
  });
});
