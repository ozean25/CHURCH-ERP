import { describe, expect, it, vi } from 'vitest';
import { MembershipStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { DashboardService } from './dashboard.service';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';

describe('DashboardService', () => {
  it('returns approved organization-scoped summary counts', async () => {
    const transaction = {
      membership: { count: vi.fn() },
      organizationAssignment: { count: vi.fn() },
    };

    transaction.membership.count
      .mockResolvedValueOnce(284)
      .mockResolvedValueOnce(12);
    transaction.organizationAssignment.count.mockResolvedValueOnce(9);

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

    const service = new DashboardService(prisma);

    await expect(
      service.getSummary(tenantId, organizationId, userAccountId),
    ).resolves.toEqual({
      totalMembers: 284,
      pendingRequests: 12,
      activeAssignments: 9,
      attentionItems: [
        {
          label: 'Membership requests',
          count: 12,
          description: 'Awaiting review',
          tone: 'amber',
        },
        {
          label: 'Access assignments',
          count: 9,
          description: 'Active authorized scope',
          tone: 'blue',
        },
      ],
    });

    expect(transaction.membership.count).toHaveBeenNthCalledWith(1, {
      where: {
        tenantId,
        organizationId,
        status: {
          in: [
            MembershipStatus.ACTIVE,
            MembershipStatus.INACTIVE,
            MembershipStatus.TRANSFER_PENDING,
            MembershipStatus.TRANSFERRED,
          ],
        },
      },
    });
    expect(transaction.membership.count).toHaveBeenNthCalledWith(2, {
      where: {
        tenantId,
        organizationId,
        status: {
          in: [
            MembershipStatus.PENDING_VERIFICATION,
            MembershipStatus.PENDING_APPROVAL,
          ],
        },
      },
    });
    expect(transaction.organizationAssignment.count).toHaveBeenCalledWith({
      where: {
        tenantId,
        organizationId,
        revokedAt: null,
      },
    });
  });
});
