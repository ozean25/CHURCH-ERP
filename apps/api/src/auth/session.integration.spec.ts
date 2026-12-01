import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient, UserAccountStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from './audit.service';
import { SessionService } from './session.service';

const testDatabaseUrl = process.env.TENANT_ISOLATION_TEST_DATABASE_URL;
// The application may not delete accounts; cleanup uses the migration role.
const setupDatabaseUrl = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;

describe.skipIf(!testDatabaseUrl || !setupDatabaseUrl)('PostgreSQL-backed sessions', () => {
  let prisma: PrismaService | undefined;
  let setup: PrismaClient | undefined;
  let sessionService: SessionService | undefined;
  const accountId = randomUUID();

  beforeAll(async () => {
    if (!testDatabaseUrl) {
      throw new Error('Session integration test database URL is required.');
    }

    prisma = new PrismaService({
      datasources: { db: { url: testDatabaseUrl } },
    });
    sessionService = new SessionService(prisma);
    await prisma.$connect();
    setup = new PrismaClient({ datasources: { db: { url: setupDatabaseUrl! } } });
    await setup.$connect();

    const [identity] = await prisma.$queryRaw<
      Array<{ role: string; database_name: string; bypass_rls: boolean }>
    >`
      SELECT current_user AS role,
             current_database() AS database_name,
             r.rolbypassrls AS bypass_rls
      FROM pg_roles AS r
      WHERE r.rolname = current_user
    `;

    if (
      !identity?.database_name.toLowerCase().endsWith('_test') ||
      identity.role !== 'church_erp_runtime' ||
      identity.bypass_rls
    ) {
      throw new Error(
        'Session integration tests require the restricted runtime role on a *_test database.',
      );
    }

    await prisma.userAccount.create({
      data: {
        id: accountId,
        email: `${randomUUID()}@session-test.invalid`,
        passwordHash: 'synthetic-integration-fixture',
        status: UserAccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    try {
      await setup?.userAccount.deleteMany({
        where: { id: accountId },
      });
    } finally {
      await Promise.all([prisma?.$disconnect(), setup?.$disconnect()]);
    }
  });

  it('persists only a token digest and supports renewal and server-side revocation', async () => {
    const created = await sessionService!.createSession(accountId, {
      idleTimeoutSeconds: 1800,
      absoluteLifetimeSeconds: 604800,
    });
    const digest = createHash('sha256')
      .update(created.token, 'utf8')
      .digest('hex');
    const stored = await prisma!.userSession.findUnique({
      where: { tokenHash: digest },
    });

    expect(created.token).not.toBe(digest);
    expect(stored?.tokenHash).toBe(digest);
    await expect(
      sessionService!.getActiveSession(created.token),
    ).resolves.toMatchObject({
      id: created.id,
      userAccountId: accountId,
    });
    await expect(
      sessionService!.revokeSession(created.token),
    ).resolves.toBe(true);
    await expect(
      sessionService!.getActiveSession(created.token),
    ).resolves.toBeNull();
  });

  it('keeps the application from deleting accounts or sessions and from reading the audit log', async () => {
    const unknown = randomUUID();
    await expect(
      prisma!.$executeRaw`DELETE FROM "user_accounts" WHERE "id" = ${unknown}::uuid`,
    ).rejects.toThrow(/permission denied/);
    await expect(
      prisma!.$executeRaw`DELETE FROM "user_sessions" WHERE "id" = ${unknown}::uuid`,
    ).rejects.toThrow(/permission denied/);

    // Append-only: recording works, reading back does not.
    await new AuditService(prisma!).record({
      eventType: 'authentication.logout.succeeded',
      actorAccountId: accountId,
      targetType: 'user_account',
      targetId: accountId,
    });
    await expect(prisma!.auditEvent.findFirst({ where: { actorAccountId: accountId } })).rejects.toThrow(
      /permission denied/,
    );
    await expect(setup!.auditEvent.count({ where: { actorAccountId: accountId } })).resolves.toBe(1);
    await setup!.auditEvent.deleteMany({ where: { actorAccountId: accountId } });
  });
});
