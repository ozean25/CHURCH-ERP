import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  MembershipStatus,
  MembershipTransferStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TransferApprovalDecision,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AuditService } from '../auth/audit.service';
import { PrismaService } from '../database/prisma.service';
import { OrganizationContext } from '../authorization/organization-context';
import {
  MEMBER_SELF_PERMISSIONS,
  permissionsForRole,
} from '../authorization/permissions';
import { MembershipTransfersService } from './membership-transfers.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const tenantId = '22222222-2222-4222-8222-222222222222';
const sourceOrganizationId = '33333333-3333-4333-8333-333333333333';
const targetOrganizationId = '44444444-4444-4444-8444-444444444444';
const membershipId = '55555555-5555-4555-8555-555555555555';
const transferId = '66666666-6666-4666-8666-666666666666';
const personId = '77777777-7777-4777-8777-777777777777';

const secretaryContext: OrganizationContext = {
  userAccountId,
  tenantId,
  organizationId: sourceOrganizationId,
  role: OrganizationRole.MEMBERSHIP_SECRETARY,
  personId: null,
  permissions: permissionsForRole(OrganizationRole.MEMBERSHIP_SECRETARY),
};

function createHarness() {
  const transaction = {
    $queryRaw: vi.fn(),
    organization: { findFirst: vi.fn(), findMany: vi.fn() },
    organizationAssignment: { findFirst: vi.fn() },
    accountPersonLink: { findFirst: vi.fn() },
    membership: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    membershipTransfer: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    transferApproval: { create: vi.fn(), findMany: vi.fn() },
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
  const audit = { record: vi.fn() } as unknown as AuditService;

  return {
    service: new MembershipTransfersService(prisma, audit),
    transaction,
    audit,
  };
}

describe('MembershipTransfersService', () => {
  it('rejects non-positive transfer pagination values', async () => {
    const { service } = createHarness();

    await expect(
      service.listTransfers(secretaryContext, { page: 0, pageSize: 10 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.listTransfers(secretaryContext, { page: 1, pageSize: 0 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('requires recorded member authorization for secretary-initiated transfers', async () => {
    const { service, transaction } = createHarness();
    transaction.organization.findFirst
      .mockResolvedValueOnce({
        id: sourceOrganizationId,
        status: OrganizationStatus.ACTIVE,
      })
      .mockResolvedValueOnce({ id: targetOrganizationId });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '88888888-8888-4888-8888-888888888888',
    });
    transaction.membership.findFirst.mockResolvedValue({
      id: membershipId,
      personId,
      status: MembershipStatus.ACTIVE,
      person: {
        givenName: 'Amina',
        middleName: null,
        familyName: 'Banda',
      },
    });

    await expect(
      service.createTransfer(secretaryContext, {
        membershipId,
        targetOrganizationId,
        memberAuthorized: false,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(transaction.membershipTransfer.create).not.toHaveBeenCalled();
  });

  it('prevents a member from reviewing a transfer', async () => {
    const { service, transaction } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({
      id: sourceOrganizationId,
      status: OrganizationStatus.ACTIVE,
    });
    transaction.membership.findFirst.mockResolvedValue({ id: membershipId });
    const memberContext = {
      ...secretaryContext,
      role: OrganizationRole.MEMBER,
      personId,
      permissions: [...MEMBER_SELF_PERMISSIONS],
    };

    await expect(
      service.reviewTransfer(
        memberContext,
        transferId,
        TransferApprovalDecision.APPROVED,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(transaction.membershipTransfer.findFirst).not.toHaveBeenCalled();
    expect(transaction.transferApproval.create).not.toHaveBeenCalled();
  });

  it('blocks the transfer initiator from approving their own request', async () => {
    const { service, transaction, audit } = createHarness();
    transaction.organization.findFirst.mockResolvedValue({
      id: sourceOrganizationId,
      status: OrganizationStatus.ACTIVE,
    });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '88888888-8888-4888-8888-888888888888',
    });
    transaction.membershipTransfer.findFirst.mockResolvedValue({
      id: transferId,
      tenantId,
      membershipId,
      sourceOrganizationId,
      targetOrganizationId,
      initiatedByAccountId: userAccountId,
      memberAccountId: null,
      status: MembershipTransferStatus.PENDING_SOURCE_APPROVAL,
      initiatedAt: new Date('2026-11-14T12:00:00.000Z'),
      resolvedAt: null,
    });

    await expect(
      service.reviewTransfer(
        secretaryContext,
        transferId,
        TransferApprovalDecision.APPROVED,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(transaction.transferApproval.create).not.toHaveBeenCalled();
    expect(transaction.membershipTransfer.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('completes source and receiving membership changes in one decision flow', async () => {
    const { service, transaction, audit } = createHarness();
    const receivingContext = {
      ...secretaryContext,
      organizationId: targetOrganizationId,
    };
    transaction.organization.findFirst.mockResolvedValue({
      id: targetOrganizationId,
      status: OrganizationStatus.ACTIVE,
    });
    transaction.organizationAssignment.findFirst.mockResolvedValue({
      id: '88888888-8888-4888-8888-888888888888',
    });
    transaction.membershipTransfer.findFirst.mockResolvedValue({
      id: transferId,
      tenantId,
      membershipId,
      sourceOrganizationId,
      targetOrganizationId,
      initiatedByAccountId: '99999999-9999-4999-8999-999999999999',
      memberAccountId: null,
      status: MembershipTransferStatus.PENDING_RECEIVING_APPROVAL,
      initiatedAt: new Date('2026-11-14T12:00:00.000Z'),
      resolvedAt: null,
    });
    transaction.transferApproval.create.mockResolvedValue({ id: transferId });
    transaction.transferApproval.findMany.mockResolvedValue([]);
    transaction.membership.findFirst
      .mockResolvedValueOnce({ id: membershipId, personId })
      .mockResolvedValueOnce({ id: membershipId, personId })
      .mockResolvedValueOnce({
        status: MembershipStatus.TRANSFERRED,
        person: {
          givenName: 'Amina',
          middleName: null,
          familyName: 'Banda',
        },
      });
    transaction.membership.updateMany.mockResolvedValue({ count: 1 });
    transaction.membership.create.mockResolvedValue({ id: membershipId });
    transaction.membershipTransfer.updateMany.mockResolvedValue({ count: 1 });
    transaction.organization.findMany.mockResolvedValue([
      { id: sourceOrganizationId, name: 'Source', type: 'CHURCH' },
      { id: targetOrganizationId, name: 'Receiving', type: 'CHURCH' },
    ]);

    await expect(
      service.reviewTransfer(
        receivingContext,
        transferId,
        TransferApprovalDecision.APPROVED,
      ),
    ).resolves.toMatchObject({
      status: MembershipTransferStatus.COMPLETED,
      member: {
        name: 'Amina Banda',
        sourceMembershipStatus: MembershipStatus.TRANSFERRED,
      },
    });

    expect(transaction.membership.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: MembershipStatus.TRANSFERRED,
        }),
      }),
    );
    expect(transaction.membership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: targetOrganizationId,
          personId,
          status: MembershipStatus.ACTIVE,
        }),
      }),
    );
    expect(
      transaction.membership.updateMany.mock.invocationCallOrder[0],
    ).toBeLessThan(
      transaction.membership.create.mock.invocationCallOrder[0],
    );
    expect(
      transaction.membership.create.mock.invocationCallOrder[0],
    ).toBeLessThan(
      transaction.membershipTransfer.updateMany.mock.invocationCallOrder[0],
    );
    expect(audit.record).toHaveBeenCalledTimes(2);
  });
});
