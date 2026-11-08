import { ForbiddenException, Injectable } from '@nestjs/common';
import { OrganizationRole, OrganizationStatus, TenantStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export const ORGANIZATION_PERMISSION = {
  READ: 'organization.read',
} as const;

export type OrganizationPermission =
  (typeof ORGANIZATION_PERMISSION)[keyof typeof ORGANIZATION_PERMISSION];

const ROLE_PERMISSIONS: Partial<
  Record<OrganizationRole, readonly OrganizationPermission[]>
> = {
  [OrganizationRole.ORGANIZATION_ADMINISTRATOR]: [
    ORGANIZATION_PERMISSION.READ,
  ],
  [OrganizationRole.PASTOR_CHURCH_LEADER]: [ORGANIZATION_PERMISSION.READ],
  [OrganizationRole.READ_ONLY_AUDITOR]: [ORGANIZATION_PERMISSION.READ],
};

export const ORGANIZATION_READ_ROLES: OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
  OrganizationRole.READ_ONLY_AUDITOR,
];

export type OrganizationAuthorizationContext = {
  tenantId: string;
  organizationId: string;
  role: OrganizationRole;
  permissions: OrganizationPermission[];
};

@Injectable()
export class OrganizationAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveContext(
    userAccountId: string,
    organizationId: string,
  ): Promise<OrganizationAuthorizationContext> {
    const assignment = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            organizationId,
            revokedAt: null,
            role: { in: ORGANIZATION_READ_ROLES },
          },
          select: { tenantId: true, role: true },
        }),
    );

    if (!assignment) {
      throw new ForbiddenException('Organization access is not authorized.');
    }

    const authorized = await this.prisma.withTenantAndUserAccount(
      assignment.tenantId,
      userAccountId,
      async (transaction) => {
        const currentAssignment =
          await transaction.organizationAssignment.findFirst({
            where: {
              userAccountId,
              organizationId,
              tenantId: assignment.tenantId,
              revokedAt: null,
              role: { in: ORGANIZATION_READ_ROLES },
            },
            select: { role: true },
          });
        if (!currentAssignment) {
          return null;
        }

        const organization = await transaction.organization.findFirst({
          where: {
            id: organizationId,
            tenantId: assignment.tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: { id: true, tenantId: true },
        });

        if (!organization) {
          return null;
        }

        return {
          tenantId: organization.tenantId,
          organizationId: organization.id,
          role: currentAssignment.role,
        };
      },
    );

    if (!authorized) {
      throw new ForbiddenException('Organization access is not authorized.');
    }

    return {
      ...authorized,
      permissions: [...ROLE_PERMISSIONS[authorized.role]!],
    };
  }

  async listAvailableOrganizations(userAccountId: string) {
    const assignments = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.organizationAssignment.findMany({
          where: {
            userAccountId,
            revokedAt: null,
            role: { in: ORGANIZATION_READ_ROLES },
          },
          select: {
            organizationId: true,
            tenantId: true,
            role: true,
          },
        }),
    );

    const availableOrganizations = [];
    for (const assignment of assignments) {
      const organization = await this.prisma.withTenantAndUserAccount(
        assignment.tenantId,
        userAccountId,
        async (transaction) => {
          const currentAssignment =
            await transaction.organizationAssignment.findFirst({
              where: {
                userAccountId,
                organizationId: assignment.organizationId,
                tenantId: assignment.tenantId,
                revokedAt: null,
                role: { in: ORGANIZATION_READ_ROLES },
              },
              select: { id: true },
            });
          if (!currentAssignment) {
            return null;
          }

          return transaction.organization.findFirst({
            where: {
              id: assignment.organizationId,
              tenantId: assignment.tenantId,
              status: OrganizationStatus.ACTIVE,
              tenant: { status: TenantStatus.ACTIVE },
            },
            select: {
              id: true,
              tenantId: true,
              name: true,
              type: true,
              status: true,
              timezone: true,
            },
          });
        },
      );

      if (organization) {
        availableOrganizations.push({
          ...organization,
          role: assignment.role,
        });
      }
    }

    return availableOrganizations.sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }
}
