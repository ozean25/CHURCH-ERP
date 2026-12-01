import { ForbiddenException } from '@nestjs/common';
import { OrganizationRole, Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import {
  ORGANIZATION_ACCESS_DENIED_MESSAGE,
  OrganizationContextService,
  PRIVILEGED_MFA_REQUIRED_MESSAGE,
} from './organization-context.service';
import {
  MEMBER_SELF_PERMISSIONS,
  permissionsForRole,
} from './permissions';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';
const personId = '44444444-4444-4444-8444-444444444444';

function createHarness() {
  const transaction = {
    organizationAssignment: { findFirst: vi.fn(), findMany: vi.fn() },
    organization: { findFirst: vi.fn(), findMany: vi.fn() },
    mfaCredential: {
      findUnique: vi.fn().mockResolvedValue({ enabledAt: new Date() }),
    },
    accountPersonLink: { findFirst: vi.fn() },
    membership: { findFirst: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const run = async <T>(
    operation: (client: Prisma.TransactionClient) => Promise<T>,
  ) => operation(transaction as unknown as Prisma.TransactionClient);
  const prisma = {
    withUserAccount: vi.fn((_account: string, operation) => run(operation)),
    withTenantAndUserAccount: vi.fn((_tenant: string, _account: string, operation) =>
      run(operation),
    ),
    withTenantOrganizationAndUserAccount: vi.fn(
      (_tenant: string, _organization: string, _account: string, operation) =>
        run(operation),
    ),
  } as unknown as PrismaService;

  return { prisma, transaction, service: new OrganizationContextService(prisma) };
}

type Harness = ReturnType<typeof createHarness>;

function givenAssignment(harness: Harness, role: OrganizationRole) {
  harness.transaction.organizationAssignment.findFirst
    .mockResolvedValueOnce({ tenantId, role })
    .mockResolvedValueOnce({ id: 'assignment-id' });
  harness.transaction.organization.findFirst.mockResolvedValue({
    id: organizationId,
  });
}

function givenMemberLink(harness: Harness, membership: unknown = { id: 'm' }) {
  harness.transaction.accountPersonLink.findFirst
    .mockResolvedValueOnce({ tenantId, personId })
    .mockResolvedValueOnce({ personId });
  harness.transaction.organization.findFirst.mockResolvedValue({
    id: organizationId,
  });
  harness.transaction.membership.findFirst.mockResolvedValue(membership);
}

describe('OrganizationContextService.resolve', () => {
  let harness: Harness;
  beforeEach(() => {
    harness = createHarness();
  });

  it.each([
    OrganizationRole.ORGANIZATION_ADMINISTRATOR,
    OrganizationRole.PASTOR_CHURCH_LEADER,
    OrganizationRole.MEMBERSHIP_SECRETARY,
    OrganizationRole.READ_ONLY_AUDITOR,
  ])('resolves a %s assignment to its matrix permissions', async (role) => {
    givenAssignment(harness, role);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).resolves.toEqual({
      userAccountId,
      tenantId,
      organizationId,
      role,
      personId: null,
      permissions: permissionsForRole(role),
    });
    expect(
      harness.prisma.withTenantOrganizationAndUserAccount,
    ).toHaveBeenCalledWith(tenantId, organizationId, userAccountId, expect.any(Function));
  });

  it.each([
    OrganizationRole.ORGANIZATION_ADMINISTRATOR,
    OrganizationRole.PASTOR_CHURCH_LEADER,
  ])('denies a %s assignment without MFA enrollment', async (role) => {
    givenAssignment(harness, role);
    harness.transaction.mfaCredential.findUnique.mockResolvedValue({
      enabledAt: null,
    });

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(PRIVILEGED_MFA_REQUIRED_MESSAGE);
    // A privileged assignment without MFA must not fall back to self-service.
    expect(harness.transaction.accountPersonLink.findFirst).not.toHaveBeenCalled();
  });

  it('does not require MFA for a Membership Secretary', async () => {
    givenAssignment(harness, OrganizationRole.MEMBERSHIP_SECRETARY);
    harness.transaction.mfaCredential.findUnique.mockResolvedValue(null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).resolves.toMatchObject({ role: OrganizationRole.MEMBERSHIP_SECRETARY });
    expect(harness.transaction.mfaCredential.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an assignment revoked during resolution', async () => {
    harness.transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.PASTOR_CHURCH_LEADER,
      })
      .mockResolvedValueOnce(null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(ORGANIZATION_ACCESS_DENIED_MESSAGE);
    expect(harness.transaction.organization.findFirst).not.toHaveBeenCalled();
  });

  it('rejects an inactive organization or tenant', async () => {
    givenAssignment(harness, OrganizationRole.READ_ONLY_AUDITOR);
    harness.transaction.organization.findFirst.mockResolvedValue(null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
  });

  it('resolves member self-service only through an explicit person link', async () => {
    harness.transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    givenMemberLink(harness);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).resolves.toEqual({
      userAccountId,
      tenantId,
      organizationId,
      role: OrganizationRole.MEMBER,
      personId,
      permissions: [...MEMBER_SELF_PERMISSIONS],
    });
  });

  it.each([
    OrganizationRole.FINANCE_APPROVER,
    OrganizationRole.TREASURER,
    OrganizationRole.MEMBER,
  ])('treats a %s assignment as granting nothing and falls back to self-service', async (role) => {
    harness.transaction.organizationAssignment.findFirst.mockResolvedValueOnce({
      tenantId,
      role,
    });
    givenMemberLink(harness);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).resolves.toMatchObject({
      role: OrganizationRole.MEMBER,
      personId,
      permissions: [...MEMBER_SELF_PERMISSIONS],
    });
  });

  it('denies a MEMBER assignment that has no person link', async () => {
    harness.transaction.organizationAssignment.findFirst.mockResolvedValueOnce({
      tenantId,
      role: OrganizationRole.MEMBER,
    });
    harness.transaction.accountPersonLink.findFirst.mockResolvedValue(null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(ORGANIZATION_ACCESS_DENIED_MESSAGE);
  });

  it('denies self-service without a membership in the selected organization', async () => {
    harness.transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    givenMemberLink(harness, null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(ORGANIZATION_ACCESS_DENIED_MESSAGE);
  });

  it('denies an account with neither an assignment nor a person link', async () => {
    harness.transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    harness.transaction.accountPersonLink.findFirst.mockResolvedValue(null);

    await expect(
      harness.service.resolve(userAccountId, organizationId),
    ).rejects.toThrow(ORGANIZATION_ACCESS_DENIED_MESSAGE);
    expect(harness.transaction.organization.findFirst).not.toHaveBeenCalled();
  });
});

describe('OrganizationContextService.listAvailableOrganizations', () => {
  const organization = (id: string, name: string) => ({
    id,
    tenantId,
    name,
    type: 'CONGREGATION',
    status: 'ACTIVE',
    timezone: 'Africa/Lusaka',
  });

  it('lists permission-granting assignments, including Membership Secretaries', async () => {
    const harness = createHarness();
    harness.transaction.organizationAssignment.findMany.mockResolvedValue([
      { organizationId: 'org-b', tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
      { organizationId: 'org-a', tenantId, role: OrganizationRole.READ_ONLY_AUDITOR },
    ]);
    harness.transaction.organizationAssignment.findFirst.mockResolvedValue({ id: 'a' });
    harness.transaction.organization.findFirst
      .mockResolvedValueOnce(organization('org-b', 'Beta'))
      .mockResolvedValueOnce(organization('org-a', 'Alpha'));

    const available = await harness.service.listAvailableOrganizations(userAccountId);

    expect(available.map(({ id, role }) => [id, role])).toEqual([
      ['org-a', OrganizationRole.READ_ONLY_AUDITOR],
      ['org-b', OrganizationRole.MEMBERSHIP_SECRETARY],
    ]);
    expect(available[1].permissions).toEqual(
      permissionsForRole(OrganizationRole.MEMBERSHIP_SECRETARY),
    );
    const roleFilter =
      harness.transaction.organizationAssignment.findMany.mock.calls[0][0].where.role.in;
    expect(roleFilter).not.toContain(OrganizationRole.TREASURER);
    expect(roleFilter).not.toContain(OrganizationRole.MEMBER);
    // A Ministry Leader assignment now opens the ministries area (DEC-102).
    expect(roleFilter).toContain(OrganizationRole.MINISTRY_LEADER);
  });

  it('omits privileged assignments when MFA is not enrolled', async () => {
    const harness = createHarness();
    harness.transaction.organizationAssignment.findMany.mockResolvedValue([
      { organizationId: 'org-a', tenantId, role: OrganizationRole.ORGANIZATION_ADMINISTRATOR },
      { organizationId: 'org-b', tenantId, role: OrganizationRole.MEMBERSHIP_SECRETARY },
    ]);
    harness.transaction.mfaCredential.findUnique.mockResolvedValue(null);
    harness.transaction.organizationAssignment.findFirst.mockResolvedValue({ id: 'a' });
    harness.transaction.organization.findFirst.mockResolvedValue(
      organization('org-b', 'Beta'),
    );

    const available = await harness.service.listAvailableOrganizations(userAccountId);

    expect(available.map(({ id }) => id)).toEqual(['org-b']);
    expect(harness.transaction.organization.findFirst).toHaveBeenCalledTimes(1);
  });

  it('lists member self-service organizations from the linked person', async () => {
    const harness = createHarness();
    harness.transaction.organizationAssignment.findMany.mockResolvedValue([]);
    harness.transaction.accountPersonLink.findFirst.mockResolvedValue({
      tenantId,
      personId,
    });
    harness.transaction.membership.findMany.mockResolvedValue([
      { organizationId: 'org-m' },
    ]);
    harness.transaction.organization.findMany.mockResolvedValue([
      organization('org-m', 'Member church'),
    ]);

    const available = await harness.service.listAvailableOrganizations(userAccountId);

    expect(available).toEqual([
      {
        ...organization('org-m', 'Member church'),
        role: OrganizationRole.MEMBER,
        permissions: [...MEMBER_SELF_PERMISSIONS],
      },
    ]);
    expect(harness.prisma.withTenantAndUserAccount).toHaveBeenCalledWith(
      tenantId,
      userAccountId,
      expect.any(Function),
    );
    // The listing must be scoped to the linked person and exclude rejections,
    // matching resolve()'s member self-service condition.
    expect(harness.transaction.membership.findMany).toHaveBeenCalledWith({
      where: { tenantId, personId, status: { not: 'REJECTED' } },
      select: { organizationId: true },
    });
    expect(harness.transaction.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('does not offer a member entry where a permission-granting assignment exists', async () => {
    const harness = createHarness();
    // Privileged assignment without MFA: resolve() denies it and never falls
    // back to self-service, so the organization must not be listed at all.
    harness.transaction.organizationAssignment.findMany.mockResolvedValue([
      { organizationId: 'org-a', tenantId, role: OrganizationRole.PASTOR_CHURCH_LEADER },
    ]);
    harness.transaction.mfaCredential.findUnique.mockResolvedValue(null);
    harness.transaction.accountPersonLink.findFirst.mockResolvedValue({
      tenantId,
      personId,
    });
    harness.transaction.membership.findMany.mockResolvedValue([
      { organizationId: 'org-a' },
      { organizationId: 'org-m' },
    ]);
    harness.transaction.organization.findMany.mockResolvedValue([
      organization('org-a', 'Alpha'),
      organization('org-m', 'Member church'),
    ]);

    const available = await harness.service.listAvailableOrganizations(userAccountId);

    expect(available.map(({ id, role }) => [id, role])).toEqual([
      ['org-m', OrganizationRole.MEMBER],
    ]);
  });

  it('skips the membership lookup when the person has no memberships', async () => {
    const harness = createHarness();
    harness.transaction.organizationAssignment.findMany.mockResolvedValue([]);
    harness.transaction.accountPersonLink.findFirst.mockResolvedValue({
      tenantId,
      personId,
    });
    harness.transaction.membership.findMany.mockResolvedValue([]);

    await expect(
      harness.service.listAvailableOrganizations(userAccountId),
    ).resolves.toEqual([]);
    expect(harness.transaction.organization.findMany).not.toHaveBeenCalled();
  });
});
