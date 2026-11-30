import { ForbiddenException, Injectable } from '@nestjs/common';
import { OrganizationRole, OrganizationStatus, TenantStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export const ORGANIZATION_PERMISSION = {
  READ: 'organization.read',
  ASSIGNMENT_READ: 'organization.assignment.read',
  ASSIGNMENT_CREATE: 'organization.assignment.create',
  ASSIGNMENT_UPDATE: 'organization.assignment.update',
  ASSIGNMENT_REVOKE: 'organization.assignment.revoke',
  ROLE_MANAGE: 'organization.role.manage',
} as const;

export type OrganizationPermission =
  (typeof ORGANIZATION_PERMISSION)[keyof typeof ORGANIZATION_PERMISSION];

export const ORGANIZATION_ROLE_PERMISSIONS: Record<
  OrganizationRole,
  readonly OrganizationPermission[]
> = {
  // Assignment administration permissions are intentionally withheld: the
  // runtime database role has SELECT-only access to organization_assignments
  // and RLS limits rows to the caller's own assignment. Grant them only after
  // the supporting migration, policies and integration tests exist.
  [OrganizationRole.ORGANIZATION_ADMINISTRATOR]: [ORGANIZATION_PERMISSION.READ],
  [OrganizationRole.PASTOR_CHURCH_LEADER]: [ORGANIZATION_PERMISSION.READ],
  [OrganizationRole.MEMBERSHIP_SECRETARY]: [],
  [OrganizationRole.TREASURER]: [],
  [OrganizationRole.FINANCE_APPROVER]: [],
  [OrganizationRole.MINISTRY_LEADER]: [],
  [OrganizationRole.COMMUNICATIONS_OFFICER]: [],
  [OrganizationRole.READ_ONLY_AUDITOR]: [ORGANIZATION_PERMISSION.READ],
  [OrganizationRole.MEMBER]: [],
};

export function roleHasOrganizationPermission(
  role: OrganizationRole,
  permission: OrganizationPermission,
): boolean {
  return ORGANIZATION_ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export const ORGANIZATION_READ_ROLES: OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
  OrganizationRole.READ_ONLY_AUDITOR,
];

export const ORGANIZATION_MFA_REQUIRED_ROLES: OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
];

export function organizationRoleRequiresMfa(
  role: OrganizationRole,
): boolean {
  return ORGANIZATION_MFA_REQUIRED_ROLES.includes(role);
}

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

    if (organizationRoleRequiresMfa(assignment.role)) {
      const mfaCredential = await this.prisma.withUserAccount(
        userAccountId,
        (transaction) =>
          transaction.mfaCredential.findUnique({
            where: { userAccountId },
            select: { enabledAt: true },
          }),
      );

      if (!mfaCredential?.enabledAt) {
        throw new ForbiddenException(
          'Privileged organization access requires MFA enrollment.',
        );
      }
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
      permissions: [...ORGANIZATION_ROLE_PERMISSIONS[authorized.role]],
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
      if (organizationRoleRequiresMfa(assignment.role)) {
        const mfaCredential = await this.prisma.withUserAccount(
          userAccountId,
          (transaction) =>
            transaction.mfaCredential.findUnique({
              where: { userAccountId },
              select: { enabledAt: true },
            }),
        );

        if (!mfaCredential?.enabledAt) {
          continue;
        }
      }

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
