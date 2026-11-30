import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { MembershipStatus, OrganizationRole, Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service';
import { OrganizationContext } from '../authorization/organization-context';
import {
  MEMBER_SELF_PERMISSIONS,
  permissionsForRole,
} from '../authorization/permissions';
import { MembersService } from './members.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';
const personId = '44444444-4444-4444-8444-444444444444';
const memberId = '55555555-5555-4555-8555-555555555555';

const staffContext: OrganizationContext = {
  userAccountId,
  tenantId,
  organizationId,
  role: OrganizationRole.MEMBERSHIP_SECRETARY,
  personId: null,
  permissions: permissionsForRole(OrganizationRole.MEMBERSHIP_SECRETARY),
};

function createHarness() {
  const transaction = {
    organizationAssignment: { findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    accountPersonLink: { findFirst: vi.fn() },
    membership: {
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
    },
  };
  const prisma = {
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
    service: new MembersService(prisma),
    transaction,
  };
}

function authorizeStaff(
  transaction: ReturnType<typeof createHarness>['transaction'],
) {
  transaction.organizationAssignment.findFirst.mockResolvedValue({
    role: OrganizationRole.MEMBERSHIP_SECRETARY,
  });
  transaction.organization.findFirst.mockResolvedValue({
    id: organizationId,
    tenantId,
  });
}

describe('MembersService', () => {
  it('rejects non-positive directory pagination values', async () => {
    const { service } = createHarness();

    await expect(
      service.listMembers(staffContext, { page: 0, pageSize: 10 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.listMembers(staffContext, { page: 1, pageSize: 0 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns a bounded, organization-scoped directory without private fields', async () => {
    const { service, transaction } = createHarness();
    authorizeStaff(transaction);
    transaction.membership.findMany.mockResolvedValue([]);
    transaction.membership.count.mockResolvedValue(0);

    await expect(
      service.listMembers(staffContext, {
        q: 'Amina Banda',
        status: MembershipStatus.ACTIVE,
        page: 2,
        pageSize: 10,
      }),
    ).resolves.toEqual({
      items: [],
      page: 2,
      pageSize: 10,
      total: 0,
    });

    expect(transaction.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId,
          organizationId,
          status: MembershipStatus.ACTIVE,
          AND: expect.arrayContaining([
            expect.objectContaining({ OR: expect.any(Array) }),
            expect.objectContaining({ OR: expect.any(Array) }),
          ]),
        }),
        skip: 10,
        take: 10,
        orderBy: expect.any(Array),
        select: {
          id: true,
          membershipNumber: true,
          status: true,
          joinedAt: true,
          person: {
            select: {
              id: true,
              givenName: true,
              middleName: true,
              familyName: true,
            },
          },
        },
      }),
    );
    expect(transaction.membership.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId, organizationId }),
    });
  });

  it('formats a member name when no family name is available', async () => {
    const { service, transaction } = createHarness();
    authorizeStaff(transaction);
    transaction.membership.findMany.mockResolvedValue([
      {
        id: memberId,
        membershipNumber: null,
        status: MembershipStatus.ACTIVE,
        joinedAt: null,
        person: {
          id: personId,
          givenName: 'Amina',
          middleName: null,
          familyName: null,
        },
      },
    ]);
    transaction.membership.count.mockResolvedValue(1);

    await expect(service.listMembers(staffContext, {})).resolves.toMatchObject({
      items: [
        {
          person: {
            familyName: null,
            displayName: 'Amina',
          },
        },
      ],
    });
  });

  it('restricts a member list to the linked person only', async () => {
    const { service, transaction } = createHarness();
    const selfContext: OrganizationContext = {
      ...staffContext,
      role: OrganizationRole.MEMBER,
      personId,
      permissions: [...MEMBER_SELF_PERMISSIONS],
    };
    transaction.accountPersonLink.findFirst.mockResolvedValue({ personId });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });
    transaction.membership.findFirst.mockResolvedValue({ id: memberId });
    transaction.membership.findMany.mockResolvedValue([]);
    transaction.membership.count.mockResolvedValue(0);

    await service.listMembers(selfContext, {});

    expect(transaction.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ personId }),
      }),
    );
    expect(transaction.membership.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ personId }),
    });
  });

  it('returns not found rather than exposing another member record', async () => {
    const { service, transaction } = createHarness();
    transaction.accountPersonLink.findFirst.mockResolvedValue({ personId });
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });
    transaction.membership.findFirst
      .mockResolvedValueOnce({ id: memberId })
      .mockResolvedValueOnce(null);

    await expect(
      service.getMember(
        {
          ...staffContext,
          role: OrganizationRole.MEMBER,
          personId,
          permissions: [...MEMBER_SELF_PERMISSIONS],
        },
        memberId,
      ),
    ).rejects.toThrow(NotFoundException);
    expect(transaction.membership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: memberId,
          personId,
          tenantId,
          organizationId,
        }),
      }),
    );
  });

  it('rejects a stale staff context after its assignment is revoked', async () => {
    const { service, transaction } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({
      id: organizationId,
      tenantId,
    });
    transaction.organizationAssignment.findFirst.mockResolvedValue(null);

    await expect(
      service.listMembers(staffContext, {}),
    ).rejects.toThrow(ForbiddenException);
    expect(transaction.membership.findMany).not.toHaveBeenCalled();
  });
});
