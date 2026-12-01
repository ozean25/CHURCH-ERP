import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";
import { E2E_ADMIN_TOTP_SECRET, E2E_PASSWORD } from "./constants";

/**
 * Seeded data for one real-API run. Everything is created through the
 * migration role on the *_test database and removed in global teardown.
 */
export type E2EFixture = {
  runId: string;
  /** Accounts created through sign-up in this run start with this prefix. */
  signUpEmailPrefix: string;
  tenantId: string;
  otherTenantId: string;
  organizationId: string;
  organizationName: string;
  otherOrganizationId: string;
  accounts: {
    admin: { id: string; email: string };
    secretary: { id: string; email: string };
    newcomer: { id: string; email: string };
    /** Two secretaries for the member-records journey (one adds, one approves). */
    recordsSecretary: { id: string; email: string };
    recordsApprover: { id: string; email: string };
    /** Attendance journey (DEC-091 to DEC-094). */
    attendanceAdmin: { id: string; email: string };
    attendanceSecretary: { id: string; email: string };
    auditor: { id: string; email: string };
    /** Ministries journey (DEC-102 to DEC-104). */
    ministryPastor: { id: string; email: string };
    ministryAdmin: { id: string; email: string };
    ministrySecretary: { id: string; email: string };
    ministryLeader: { id: string; email: string };
    /** A member signing in through their person link (no assignment). */
    ministryMember: { id: string; email: string };
    /** Events journey (DEC-108 to DEC-111): leads the seeded Youth ministry. */
    eventsLeader: { id: string; email: string };
    /** A member taking part in Youth (Esther). */
    eventsMember: { id: string; email: string };
  };
  /** Seeded for the events journey: led by eventsLeader, Esther takes part. */
  youthMinistry: { id: string; name: string };
  /** Seeded memberships: one that can be marked present, one that cannot. */
  members: {
    active: { id: string; displayName: string };
    terminated: { id: string; displayName: string };
    /** Ministries journey: Ruth is the signed-in member; Amos is inactive. */
    ruth: { id: string; displayName: string };
    amos: { id: string; displayName: string };
    esther: { id: string; displayName: string };
  };
};

export const FIXTURE_ENV = "E2E_REAL_API_FIXTURE";

export function readFixture(): E2EFixture {
  const value = process.env[FIXTURE_ENV];
  if (!value) throw new Error("The real-API fixture was not seeded.");
  return JSON.parse(value) as E2EFixture;
}

export async function connectSetupClient(): Promise<PrismaClient> {
  const url = process.env.TENANT_ISOLATION_SETUP_DATABASE_URL;
  if (!url) throw new Error("TENANT_ISOLATION_SETUP_DATABASE_URL is required.");
  const client = new PrismaClient({ datasources: { db: { url } } });
  await client.$connect();
  const [database] = await client.$queryRaw<Array<{ name: string }>>`
    SELECT current_database() AS name
  `;
  if (!database?.name.toLowerCase().endsWith("_test")) {
    await client.$disconnect();
    throw new Error("Real-API browser tests may only seed a *_test database.");
  }
  return client;
}

/** Same format and associated data as MfaService.encryptSecret (v1, AES-256-GCM). */
function encryptTotpSecret(secret: string, userAccountId: string, encodedKey: string): string {
  const key = Buffer.from(encodedKey, "base64url");
  if (key.length !== 32) throw new Error("E2E MFA key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`church-erp:mfa:v1:${userAccountId}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

async function asOperator<T>(
  client: PrismaClient,
  operation: (transaction: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  return client.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT set_config('app.assignment_admin', 'true', true)`;
    // Operator access to people, memberships and history (for cleanup).
    await transaction.$queryRaw`SELECT set_config('app.member_data_admin', 'true', true)`;
    return operation(transaction);
  });
}

export async function seed(client: PrismaClient): Promise<E2EFixture> {
  const runId = randomUUID().slice(0, 8);
  const account = (label: string) => ({
    id: randomUUID(),
    email: `e2e-${label}-${runId}@example.test`,
  });
  const fixture: E2EFixture = {
    runId,
    signUpEmailPrefix: `e2e-signup-${runId}`,
    tenantId: randomUUID(),
    otherTenantId: randomUUID(),
    organizationId: randomUUID(),
    organizationName: `E2E Grace Chapel ${runId}`,
    otherOrganizationId: randomUUID(),
    accounts: {
      admin: account("admin"),
      secretary: account("secretary"),
      newcomer: account("newcomer"),
      recordsSecretary: account("records-secretary"),
      recordsApprover: account("records-approver"),
      attendanceAdmin: account("attendance-admin"),
      attendanceSecretary: account("attendance-secretary"),
      auditor: account("auditor"),
      ministryPastor: account("ministry-pastor"),
      ministryAdmin: account("ministry-admin"),
      ministrySecretary: account("ministry-secretary"),
      ministryLeader: account("ministry-leader"),
      ministryMember: account("ministry-member"),
      eventsLeader: account("events-leader"),
      eventsMember: account("events-member"),
    },
    youthMinistry: { id: randomUUID(), name: `Youth ${runId}` },
    members: {
      active: { id: randomUUID(), displayName: "Grace Mwale" },
      terminated: { id: randomUUID(), displayName: "Grace Phiri" },
      ruth: { id: randomUUID(), displayName: "Ruth Tembo" },
      amos: { id: randomUUID(), displayName: "Amos Tembo" },
      esther: { id: randomUUID(), displayName: "Esther Lungu" },
    },
  };
  const mfaKey = process.env.E2E_MFA_ENCRYPTION_KEY;
  if (!mfaKey) throw new Error("E2E_MFA_ENCRYPTION_KEY is required.");

  const passwordHash = await argon2.hash(E2E_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 65_536,
    timeCost: 3,
    parallelism: 1,
    hashLength: 32,
  });

  await asOperator(client, async (transaction) => {
    await transaction.tenant.createMany({
      data: [
        { id: fixture.tenantId, name: `E2E Fellowship ${runId}`, status: "ACTIVE" },
        { id: fixture.otherTenantId, name: `E2E Other ${runId}`, status: "ACTIVE" },
      ],
    });
    await transaction.organization.createMany({
      data: [
        {
          id: fixture.organizationId,
          tenantId: fixture.tenantId,
          name: fixture.organizationName,
          type: "CHURCH",
          status: "ACTIVE",
          timezone: "Africa/Lusaka",
        },
        {
          id: fixture.otherOrganizationId,
          tenantId: fixture.otherTenantId,
          name: `E2E Other Church ${runId}`,
          type: "CHURCH",
          status: "ACTIVE",
        },
      ],
    });
    await transaction.userAccount.createMany({
      data: Object.values(fixture.accounts).map(({ id, email }) => ({
        id,
        email,
        passwordHash,
        status: "ACTIVE" as const,
        emailVerifiedAt: new Date(),
      })),
    });
    await transaction.mfaCredential.createMany({
      data: [
        fixture.accounts.admin.id,
        fixture.accounts.attendanceAdmin.id,
        fixture.accounts.ministryPastor.id,
        fixture.accounts.ministryAdmin.id,
      ].map((userAccountId) => ({
        userAccountId,
        encryptedSecret: encryptTotpSecret(E2E_ADMIN_TOTP_SECRET, userAccountId, mfaKey),
        enabledAt: new Date(),
      })),
    });
    await transaction.organizationAssignment.createMany({
      data: [
        {
          userAccountId: fixture.accounts.admin.id,
          organizationId: fixture.organizationId,
          tenantId: fixture.tenantId,
          role: "ORGANIZATION_ADMINISTRATOR",
        },
        {
          userAccountId: fixture.accounts.secretary.id,
          organizationId: fixture.organizationId,
          tenantId: fixture.tenantId,
          role: "MEMBERSHIP_SECRETARY",
        },
        ...[fixture.accounts.recordsSecretary.id, fixture.accounts.recordsApprover.id].map(
          (userAccountId) => ({
            userAccountId,
            organizationId: fixture.organizationId,
            tenantId: fixture.tenantId,
            role: "MEMBERSHIP_SECRETARY" as const,
          }),
        ),
        ...([
          [fixture.accounts.attendanceAdmin.id, "ORGANIZATION_ADMINISTRATOR"],
          [fixture.accounts.attendanceSecretary.id, "MEMBERSHIP_SECRETARY"],
          [fixture.accounts.auditor.id, "READ_ONLY_AUDITOR"],
          [fixture.accounts.ministryPastor.id, "PASTOR_CHURCH_LEADER"],
          [fixture.accounts.ministryAdmin.id, "ORGANIZATION_ADMINISTRATOR"],
          [fixture.accounts.ministrySecretary.id, "MEMBERSHIP_SECRETARY"],
          [fixture.accounts.ministryLeader.id, "MINISTRY_LEADER"],
          [fixture.accounts.eventsLeader.id, "MINISTRY_LEADER"],
        ] as const).map(([userAccountId, role]) => ({
          userAccountId,
          organizationId: fixture.organizationId,
          tenantId: fixture.tenantId,
          role,
        })),
      ],
    });
    for (const [key, status] of [
      ["active", "ACTIVE"],
      ["terminated", "TERMINATED"],
      ["ruth", "ACTIVE"],
      ["amos", "INACTIVE"],
      ["esther", "ACTIVE"],
    ] as const) {
      const member = fixture.members[key];
      const personId = randomUUID();
      const [givenName, familyName] = member.displayName.split(" ");
      await transaction.person.createMany({
        data: [{ id: personId, tenantId: fixture.tenantId, givenName, familyName }],
      });
      await transaction.membership.createMany({
        data: [
          {
            id: member.id,
            tenantId: fixture.tenantId,
            organizationId: fixture.organizationId,
            personId,
            status,
            joinedAt: new Date("2020-01-01T00:00:00.000Z"),
            ...(status === "TERMINATED" ? { endedAt: new Date("2025-01-01T00:00:00.000Z") } : {}),
          },
        ],
      });
      if (key === "ruth" || key === "esther") {
        const userAccountId = key === "ruth" ? fixture.accounts.ministryMember.id : fixture.accounts.eventsMember.id;
        await transaction.accountPersonLink.createMany({
          data: [{ userAccountId, personId, tenantId: fixture.tenantId }],
        });
      }
    }
    await transaction.ministry.createMany({
      data: [{ id: fixture.youthMinistry.id, tenantId: fixture.tenantId, organizationId: fixture.organizationId, name: fixture.youthMinistry.name }],
    });
    await transaction.ministryLeader.createMany({
      data: [{ tenantId: fixture.tenantId, organizationId: fixture.organizationId, ministryId: fixture.youthMinistry.id, userAccountId: fixture.accounts.eventsLeader.id }],
    });
    await transaction.ministryParticipant.createMany({
      data: [{ tenantId: fixture.tenantId, organizationId: fixture.organizationId, ministryId: fixture.youthMinistry.id, membershipId: fixture.members.esther.id }],
    });
  });
  return fixture;
}

export async function cleanup(client: PrismaClient, fixture: E2EFixture): Promise<void> {
  // Accounts the sign-up journey created through the real API.
  const signedUp = await client.userAccount.findMany({
    where: { email: { startsWith: fixture.signUpEmailPrefix } },
    select: { id: true },
  });
  await client.emailVerificationChallenge.deleteMany({
    where: { email: { startsWith: fixture.signUpEmailPrefix } },
  });
  const accountIds = [...Object.values(fixture.accounts).map(({ id }) => id), ...signedUp.map(({ id }) => id)];
  const organizationIds = [fixture.organizationId, fixture.otherOrganizationId];
  await asOperator(client, async (transaction) => {
    await transaction.auditEvent.deleteMany({
      where: {
        OR: [
          { organizationId: { in: organizationIds } },
          { tenantId: { in: [fixture.tenantId, fixture.otherTenantId] } },
          { actorAccountId: { in: accountIds } },
          { targetId: { in: accountIds } },
        ],
      },
    });
    const tenantIds = [fixture.tenantId, fixture.otherTenantId];
    // Ministries and attendance reference memberships; history references
    // memberships, which reference people.
    // Duplicate reviews reference memberships (DEC-120).
    await transaction.duplicateReview.deleteMany({ where: { tenantId: { in: tenantIds } } });
    // Communications rows created by every journey (DEC-116 to DEC-119).
    await transaction.emailOutbox.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.notification.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.emailPreference.deleteMany({ where: { userAccountId: { in: accountIds } } });
    await transaction.announcement.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.event.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.ministryParticipant.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.ministryLeader.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.ministry.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.attendanceHistory.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.attendanceRecord.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.attendanceSession.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.membershipHistory.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.accountPersonLink.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.membership.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.person.deleteMany({ where: { tenantId: { in: tenantIds } } });
    // Units created during the run (branches, congregations) belong to the
    // same tenants, so relationships, assignments and organizations are
    // removed by tenant.
    await transaction.organizationRelationship.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.organizationAssignment.deleteMany({ where: { tenantId: { in: tenantIds } } });
    // Sessions, MFA credentials and challenges cascade with the account.
    await transaction.userAccount.deleteMany({ where: { id: { in: accountIds } } });
    await transaction.organization.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.tenant.deleteMany({
      where: { id: { in: [fixture.tenantId, fixture.otherTenantId] } },
    });
  });
}
