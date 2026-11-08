import { ForbiddenException } from '@nestjs/common';
import { OrganizationRole, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import {
  ORGANIZATION_PERMISSION,
  ORGANIZATION_READ_ROLES,
  OrganizationAuthorizationService,
} from './organization-authorization.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';

function createHarness() {
  const transaction = {
    organizationAssignment: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    organization: {
      findFirst: vi.fn(),
    },
  };
  const prisma = {
    withUserAccount: vi.fn(
      async <T>(
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
    withTenantAndUserAccount: vi.fn(
      async <T>(
        _tenantId: string,
        _userAccountId: string,
        operation: (client: Prisma.TransactionClient) => Promise<T>,
      ) => operation(transaction as unknown as Prisma.TransactionClient),
    ),
  } as unknown as PrismaService;

  return {
    prisma,
    service: new OrganizationAuthorizationService(prisma),
    transaction,
  };
}

describe('OrganizationAuthorizationService', () => {
  it('grants only conservative organization-read roles', () => {
    expect(ORGANIZATION_READ_ROLES).toEqual([
      OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      OrganizationRole.PASTOR_CHURCH_LEADER,
      OrganizationRole.READ_ONLY_AUDITOR,
    ]);
    expect(ORGANIZATION_READ_ROLES).not.toContain(OrganizationRole.MEMBER);
    expect(ORGANIZATION_READ_ROLES).not.toContain(
      OrganizationRole.MEMBERSHIP_SECRETARY,
    );
    expect(ORGANIZATION_PERMISSION.READ).toBe('organization.read');
  });

  it('resolves context only from an active assigned organization and tenant', async () => {
    const { prisma, service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      })
      .mockResolvedValueOnce({
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });

    await expect(
      service.resolveContext(accountId, organizationId),
    ).resolves.toEqual({
      tenantId,
      organizationId,
      role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      permissions: [ORGANIZATION_PERMISSION.READ],
    });
    expect(prisma.withUserAccount).toHaveBeenCalledWith(
      accountId,
      expect.any(Function),
    );
    expect(prisma.withTenantAndUserAccount).toHaveBeenCalledWith(
      tenantId,
      accountId,
      expect.any(Function),
    );
  });

  it('denies users without a matching active read assignment', async () => {
    const { prisma, service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst.mockResolvedValue(null);

    await expect(
      service.resolveContext(accountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.withTenantAndUserAccount).not.toHaveBeenCalled();
    expect(transaction.organization.findFirst).not.toHaveBeenCalled();
  });

  it('rechecks the assignment and active organization in the tenant transaction', async () => {
    const revokedDuringResolution = createHarness();
    revokedDuringResolution.transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      })
      .mockResolvedValueOnce(null);

    await expect(
      revokedDuringResolution.service.resolveContext(
        accountId,
        organizationId,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(
      revokedDuringResolution.transaction.organization.findFirst,
    ).not.toHaveBeenCalled();

    const inactiveOrganization = createHarness();
    inactiveOrganization.transaction.organizationAssignment.findFirst
      .mockResolvedValueOnce({
        tenantId,
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      })
      .mockResolvedValueOnce({
        role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      });
    inactiveOrganization.transaction.organization.findFirst.mockResolvedValue(
      null,
    );

    await expect(
      inactiveOrganization.service.resolveContext(accountId, organizationId),
    ).rejects.toThrow(ForbiddenException);
  });
});
