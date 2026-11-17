import { ForbiddenException } from '@nestjs/common';
import { OrganizationRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { TenantService } from './tenant.service';

const tenantId = '33333333-3333-4333-8333-333333333333';
const organizationId = '22222222-2222-4222-8222-222222222222';
const actorAccountId = '11111111-1111-4111-8111-111111111111';

describe('TenantService', () => {
  it('lists active organization assignments for a verified org administrator', async () => {
    const transaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValue({ id: 'actor-assignment' }),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'assignment-1',
            userAccountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            role: OrganizationRole.MEMBERSHIP_SECRETARY,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            userAccount: { email: 'secretary@example.com' },
          },
        ]),
      },
    };
    const prisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof transaction) => Promise<unknown>) =>
          operation(transaction),
      ),
    } as unknown as PrismaService;
    const service = new TenantService(prisma);

    await expect(
      service.listAssignments(tenantId, organizationId, actorAccountId),
    ).resolves.toEqual([
      {
        id: 'assignment-1',
        userAccountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        email: 'secretary@example.com',
        role: OrganizationRole.MEMBERSHIP_SECRETARY,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ]);
    expect(prisma.withTenantOrganizationAndUserAccount).toHaveBeenCalled();
  });

  it('creates a verified assignment for a valid target account', async () => {
    const transaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'actor-assignment' }).mockResolvedValueOnce(null),
        create: vi.fn().mockResolvedValue({
          id: 'assignment-2',
          userAccountId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          role: OrganizationRole.MEMBERSHIP_SECRETARY,
          createdAt: new Date('2026-02-02T00:00:00Z'),
          userAccount: { email: 'secretary-new@example.com' },
        }),
      },
      mfaCredential: {
        findUnique: vi.fn().mockResolvedValue({ enabledAt: new Date('2026-01-01T00:00:00Z') }),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          status: 'ACTIVE',
          emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
          mfaCredential: { enabledAt: new Date('2026-01-01T00:00:00Z') },
        }),
      },
      auditEvent: {
        create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
      },
    };
    const prisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof transaction) => Promise<unknown>) =>
          operation(transaction),
      ),
    } as unknown as PrismaService;
    const service = new TenantService(prisma);

    await expect(
      service.createAssignment(
        tenantId,
        organizationId,
        actorAccountId,
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        OrganizationRole.MEMBERSHIP_SECRETARY,
      ),
    ).resolves.toEqual({
      id: 'assignment-2',
      userAccountId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      email: 'secretary-new@example.com',
      role: OrganizationRole.MEMBERSHIP_SECRETARY,
      createdAt: new Date('2026-02-02T00:00:00Z'),
    });
  });

  it('rejects privileged assignment creation without MFA on the actor or target', async () => {
    const noActorMfaTransaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'actor-assignment' }).mockResolvedValueOnce(null),
      },
      mfaCredential: {
        findUnique: vi.fn().mockResolvedValue({ enabledAt: null }),
      },
      userAccount: {
        findUnique: vi.fn(),
      },
      auditEvent: { create: vi.fn() },
    };
    const noActorMfaPrisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof noActorMfaTransaction) => Promise<unknown>) =>
          operation(noActorMfaTransaction),
      ),
    } as unknown as PrismaService;

    await expect(
      new TenantService(noActorMfaPrisma).createAssignment(
        tenantId,
        organizationId,
        actorAccountId,
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      ),
    ).rejects.toThrow('Privileged organization assignments require the acting administrator to have MFA enabled.');

    const noTargetMfaTransaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'actor-assignment' }).mockResolvedValueOnce(null),
      },
      mfaCredential: {
        findUnique: vi.fn().mockResolvedValue({ enabledAt: new Date('2026-01-01T00:00:00Z') }),
      },
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          status: 'ACTIVE',
          emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
          mfaCredential: { enabledAt: null },
        }),
      },
      auditEvent: { create: vi.fn() },
    };
    const noTargetMfaPrisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof noTargetMfaTransaction) => Promise<unknown>) =>
          operation(noTargetMfaTransaction),
      ),
    } as unknown as PrismaService;

    await expect(
      new TenantService(noTargetMfaPrisma).createAssignment(
        tenantId,
        organizationId,
        actorAccountId,
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        OrganizationRole.ORGANIZATION_ADMINISTRATOR,
      ),
    ).rejects.toThrow('Privileged organization assignments require the target account to have MFA enabled.');
  });

  it('prevents self-revocation and rejects non-admin actors', async () => {
    const adminTransaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn(),
        update: vi.fn(),
      },
    };
    const adminPrisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof adminTransaction) => Promise<unknown>) =>
          operation(adminTransaction),
      ),
    } as unknown as PrismaService;
    const adminService = new TenantService(adminPrisma);

    const selfRevocationTransaction = {
      organizationAssignment: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'actor-assignment' }).mockResolvedValueOnce({
          id: 'assignment-1',
          userAccountId: actorAccountId,
          role: OrganizationRole.MEMBERSHIP_SECRETARY,
        }),
        update: vi.fn(),
      },
    };
    const selfPrisma = {
      withTenantOrganizationAndUserAccount: vi.fn(
        async (_tenantId: string, _organizationId: string, _userAccountId: string, operation: (client: typeof selfRevocationTransaction) => Promise<unknown>) =>
          operation(selfRevocationTransaction),
      ),
    } as unknown as PrismaService;
    const selfService = new TenantService(selfPrisma);

    await expect(
      adminService.revokeAssignment(
        tenantId,
        organizationId,
        actorAccountId,
        'assignment-2',
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      selfService.revokeAssignment(
        tenantId,
        organizationId,
        actorAccountId,
        'assignment-1',
      ),
    ).rejects.toThrow('cannot revoke their own active assignment');
  });
});
