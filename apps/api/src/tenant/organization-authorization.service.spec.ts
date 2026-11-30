import { ForbiddenException } from '@nestjs/common';
import { OrganizationRole, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import {
  ORGANIZATION_PERMISSION,
  ORGANIZATION_READ_ROLES,
  ORGANIZATION_ROLE_PERMISSIONS,
  OrganizationAuthorizationService,
  roleHasOrganizationPermission,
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
    mfaCredential: {
      findUnique: vi.fn().mockResolvedValue({ enabledAt: new Date() }),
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
  it('grants only conservative organization-read roles and codifies the role matrix', () => {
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
    expect(ORGANIZATION_PERMISSION.ASSIGNMENT_CREATE).toBe(
      'organization.assignment.create',
    );
    // Assignment administration stays fail-closed until its database support
    // and integration tests exist.
    for (const role of Object.values(OrganizationRole)) {
      for (const permission of [
        ORGANIZATION_PERMISSION.ASSIGNMENT_READ,
        ORGANIZATION_PERMISSION.ASSIGNMENT_CREATE,
        ORGANIZATION_PERMISSION.ASSIGNMENT_UPDATE,
        ORGANIZATION_PERMISSION.ASSIGNMENT_REVOKE,
        ORGANIZATION_PERMISSION.ROLE_MANAGE,
      ]) {
        expect(roleHasOrganizationPermission(role, permission)).toBe(false);
      }
    }
    expect(ORGANIZATION_ROLE_PERMISSIONS[OrganizationRole.ORGANIZATION_ADMINISTRATOR]).toEqual(
      [ORGANIZATION_PERMISSION.READ],
    );
    expect(
      roleHasOrganizationPermission(
        OrganizationRole.MEMBERSHIP_SECRETARY,
        ORGANIZATION_PERMISSION.READ,
      ),
    ).toBe(false);
    expect(
      roleHasOrganizationPermission(
        OrganizationRole.READ_ONLY_AUDITOR,
        ORGANIZATION_PERMISSION.READ,
      ),
    ).toBe(true);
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
    transaction.mfaCredential.findUnique.mockResolvedValue({
      enabledAt: new Date('2026-01-01T00:00:00Z'),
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

  it('denies privileged assignments without active MFA enrollment', async () => {
    const { service, transaction } = createHarness();
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      tenantId,
      role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
    });
    transaction.mfaCredential.findUnique.mockResolvedValue({ enabledAt: null });

    await expect(
      service.resolveContext(accountId, organizationId),
    ).rejects.toThrow('Privileged organization access requires MFA enrollment.');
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
