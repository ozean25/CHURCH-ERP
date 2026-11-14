import { Injectable } from '@nestjs/common';
import { MembershipStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export type DashboardAttentionItem = {
  label: string;
  count: number;
  description: string;
  tone: 'amber' | 'blue';
};

export type DashboardSummary = {
  totalMembers: number;
  pendingRequests: number;
  activeAssignments: number;
  attentionItems: DashboardAttentionItem[];
};

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(
    tenantId: string,
    organizationId: string,
    userAccountId: string,
  ): Promise<DashboardSummary> {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const [totalMembers, pendingRequests, activeAssignments] =
          await Promise.all([
            transaction.membership.count({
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
            }),
            transaction.membership.count({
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
            }),
            transaction.organizationAssignment.count({
              where: {
                tenantId,
                organizationId,
                revokedAt: null,
              },
            }),
          ]);

        const attentionItems: DashboardAttentionItem[] = [
          {
            label: 'Membership requests',
            count: pendingRequests,
            description: 'Awaiting review',
            tone: 'amber',
          },
          {
            label: 'Access assignments',
            count: activeAssignments,
            description: 'Active authorized scope',
            tone: 'blue',
          },
        ];

        return {
          totalMembers,
          pendingRequests,
          activeAssignments,
          attentionItems,
        };
      },
    );
  }
}
