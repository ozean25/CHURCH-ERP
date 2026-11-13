import { ForbiddenException } from '@nestjs/common';
import { OrganizationRole, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import {
  MEMBER_READ_ROLES,
  MemberAuthorizationService,
} from './member-authorization.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';
const personId = '44444444-4444-4444-8444-444444444444';

function createHarness() {
  const transaction = {
    organizationAssignment: { findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    accountPersonLink: { findFirst: vi.fn() },
    membership: { findFirst: vi.fn() },
  };
  const prisma = {
    withUserAccount: vi.fn(
      async <T>(
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
    withTenantOrganizationAndUserAccount: vi.fn(
      async <T>(
        _tenantId: string,
        _organizationId: string,
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;

  return {
    prisma,
    service: new MemberAuthorizationService(prisma),
    transaction,
  };
}

describe('MemberAuthorizationService', () => {
  it('allows only organization-scoped staff roles for directory access', async () => {
    expect(MEMBER_READ_ROLES).toEqual([
      OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      OrganizationRole.PASTOR_CHURCH_LEADER,
      OrganizationRole.MEMBERSHIP_SECRETARY,
      OrganizationRole.READ_ONLY_AUDITOR,
    ]);

    const { prisma, service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.MEMBERSHIP_SECRETARY,
      })
      .mockResolvedValueOnce({
        role: OrganizationRole.MEMBERSHIP_SECRETARY,
      });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });

    await expect(
      service.resolveReadContext(userAccountId, organizationId),
    ).resolves.toEqual({
      userAccountId,
      tenantId,
      organizationId,
      role: OrganizationRole.MEMBERSHIP_SECRETARY,
      personId: null,
    });
    expect(prisma.withTenantOrganizationAndUserAccount).toHaveBeenCalledWith(
      tenantId,
      organizationId,
      userAccountId,
      expect.any(Function),
    );
  });

  it('denies an organization role without membership-directory scope', async () => {
    const { service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    transaction.accountPersonLink.findFirst.mockResolvedValue(null);

    await expect(
      service.resolveReadContext(userAccountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows a member to read only through an explicit person link', async () => {
    const { prisma, service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    transaction.accountPersonLink.findFirst
      .mockResolvedValueOnce({ tenantId, personId })
      .mockResolvedValueOnce({ personId });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });
    transaction.membership.findFirst.mockResolvedValue({ id: 'membership-id' });

    await expect(
      service.resolveReadContext(userAccountId, organizationId),
    ).resolves.toEqual({
      userAccountId,
      tenantId,
      organizationId,
      role: OrganizationRole.MEMBER,
      personId,
    });
    expect(prisma.withUserAccount).toHaveBeenCalledTimes(2);
  });

  it('denies self-access when the link has no membership in the selected organization', async () => {
    const { service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst.mockResolvedValue(null);
    transaction.accountPersonLink
      .findFirst.mockResolvedValueOnce({ tenantId, personId })
      .mockResolvedValueOnce({ personId });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });
    transaction.membership.findFirst.mockResolvedValue(null);

    await expect(
      service.resolveReadContext(userAccountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects staff access if the assignment is revoked during resolution', async () => {
    const { service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.PASTOR_CHURCH_LEADER,
      })
      .mockResolvedValueOnce(null);

    await expect(
      service.resolveReadContext(userAccountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
  });
});
