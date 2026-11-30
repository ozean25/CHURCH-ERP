import { Injectable } from '@nestjs/common';
import {
  OrganizationStatus,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  PERMISSION,
  rolesWithAnyPermission,
} from '../authorization/permissions';

const ORGANIZATION_READ_ROLES = rolesWithAnyPermission(
  PERMISSION.ORGANIZATION_READ,
);

@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService) {}

  getTenant(
    tenantId: string,
    userAccountId: string,
    organizationId: string,
  ) {
    return this.prisma.withTenantAndUserAccount(
      tenantId,
      userAccountId,
      async (transaction) => {
        const assignment =
          await transaction.organizationAssignment.findFirst({
            where: {
              userAccountId,
              tenantId,
              organizationId,
              revokedAt: null,
              role: { in: ORGANIZATION_READ_ROLES },
              organization: {
                status: OrganizationStatus.ACTIVE,
                tenant: { status: TenantStatus.ACTIVE },
              },
            },
            select: { id: true },
          });

        if (!assignment) {
          return null;
        }

        return transaction.tenant.findUnique({
          where: { id: tenantId, status: TenantStatus.ACTIVE },
          select: {
            id: true,
            name: true,
            status: true,
          },
        });
      },
    );
  }

  listOrganizations(tenantId: string, userAccountId: string) {
    return this.prisma.withTenantAndUserAccount(
      tenantId,
      userAccountId,
      (transaction) =>
        transaction.organization.findMany({
          where: {
            tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
            assignments: {
              some: {
                userAccountId,
                revokedAt: null,
                role: { in: ORGANIZATION_READ_ROLES },
              },
            },
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            type: true,
            status: true,
            timezone: true,
          },
          orderBy: { name: 'asc' },
        }),
    );
  }
}
