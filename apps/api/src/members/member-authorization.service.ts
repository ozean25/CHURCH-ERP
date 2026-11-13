import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  MembershipStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export const MEMBER_READ_ROLES: OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
  OrganizationRole.MEMBERSHIP_SECRETARY,
  OrganizationRole.READ_ONLY_AUDITOR,
];

export type MemberReadContext = {
  userAccountId: string;
  tenantId: string;
  organizationId: string;
  role: OrganizationRole;
  personId: string | null;
};

const ACCESS_DENIED_MESSAGE = 'Membership access is not authorized.';

@Injectable()
export class MemberAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveReadContext(
    userAccountId: string,
    organizationId: string,
  ): Promise<MemberReadContext> {
    const assignment = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            organizationId,
            revokedAt: null,
            role: { in: MEMBER_READ_ROLES },
          },
          select: { tenantId: true, role: true },
        }),
    );

    if (assignment) {
      return this.resolveAssignedStaffContext(
        userAccountId,
        organizationId,
        assignment.tenantId,
      );
    }

    const personLink = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.accountPersonLink.findFirst({
          where: { userAccountId },
          select: { tenantId: true, personId: true },
        }),
    );

    if (!personLink) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    return this.prisma.withTenantOrganizationAndUserAccount(
      personLink.tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const currentLink = await transaction.accountPersonLink.findFirst({
          where: {
            userAccountId,
            tenantId: personLink.tenantId,
            personId: personLink.personId,
          },
          select: { personId: true },
        });
        const organization = await this.findActiveOrganization(
          transaction,
          personLink.tenantId,
          organizationId,
        );
        const membership = await transaction.membership.findFirst({
          where: {
            tenantId: personLink.tenantId,
            organizationId,
            personId: personLink.personId,
            status: { not: MembershipStatus.REJECTED },
          },
          select: { id: true },
        });

        if (!currentLink || !organization || !membership) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }

        return {
          userAccountId,
          tenantId: personLink.tenantId,
          organizationId,
          role: OrganizationRole.MEMBER,
          personId: personLink.personId,
        };
      },
    );
  }

  private async resolveAssignedStaffContext(
    userAccountId: string,
    organizationId: string,
    tenantId: string,
  ): Promise<MemberReadContext> {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const assignment =
          await transaction.organizationAssignment.findFirst({
            where: {
              userAccountId,
              tenantId,
              organizationId,
              revokedAt: null,
              role: { in: MEMBER_READ_ROLES },
            },
            select: { role: true },
          });
        const organization = await this.findActiveOrganization(
          transaction,
          tenantId,
          organizationId,
        );

        if (!assignment || !organization) {
          throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
        }

        return {
          userAccountId,
          tenantId,
          organizationId,
          role: assignment.role,
          personId: null,
        };
      },
    );
  }

  private findActiveOrganization(
    transaction: Prisma.TransactionClient,
    tenantId: string,
    organizationId: string,
  ) {
    return transaction.organization.findFirst({
      where: {
        id: organizationId,
        tenantId,
        status: OrganizationStatus.ACTIVE,
        tenant: { status: TenantStatus.ACTIVE },
      },
      select: { id: true },
    });
  }
}
