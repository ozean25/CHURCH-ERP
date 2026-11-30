import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  OrganizationRole,
  OrganizationStatus,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import {
  PERMISSION,
  roleRequiresMfa,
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

  async listAssignments(
    tenantId: string,
    organizationId: string,
    userAccountId: string,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const actor = await transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            tenantId,
            organizationId,
            revokedAt: null,
            role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
          },
          select: { id: true },
        });

        if (!actor) {
          throw new ForbiddenException(
            'Organization assignment access is not authorized.',
          );
        }

        const assignments = await transaction.organizationAssignment.findMany({
          where: {
            tenantId,
            organizationId,
            revokedAt: null,
          },
          select: {
            id: true,
            userAccountId: true,
            role: true,
            createdAt: true,
            userAccount: {
              select: { email: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        return assignments.map((assignment) => ({
          id: assignment.id,
          userAccountId: assignment.userAccountId,
          email: assignment.userAccount.email,
          role: assignment.role,
          createdAt: assignment.createdAt,
        }));
      },
    );
  }

  async createAssignment(
    tenantId: string,
    organizationId: string,
    userAccountId: string,
    targetAccountId: string,
    role: OrganizationRole,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const actor = await transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            tenantId,
            organizationId,
            revokedAt: null,
            role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
          },
          select: { id: true },
        });

        if (!actor) {
          throw new ForbiddenException(
            'Organization assignment access is not authorized.',
          );
        }

        if (targetAccountId === userAccountId) {
          throw new ForbiddenException(
            'An administrator cannot assign a role to their own account through this workflow.',
          );
        }

        const actorMfa = await transaction.mfaCredential.findUnique({
          where: { userAccountId },
          select: { enabledAt: true },
        });
        if (roleRequiresMfa(role) && !actorMfa?.enabledAt) {
          throw new ForbiddenException(
            'Privileged organization assignments require the acting administrator to have MFA enabled.',
          );
        }

        const targetAccount = await transaction.userAccount.findUnique({
          where: { id: targetAccountId },
          select: {
            id: true,
            status: true,
            emailVerifiedAt: true,
            mfaCredential: { select: { enabledAt: true } },
          },
        });

        if (
          !targetAccount ||
          targetAccount.status !== 'ACTIVE' ||
          !targetAccount.emailVerifiedAt
        ) {
          throw new ForbiddenException(
            'Only active, email-verified accounts may receive organization assignments.',
          );
        }

        if (
          roleRequiresMfa(role) &&
          !targetAccount.mfaCredential?.enabledAt
        ) {
          throw new ForbiddenException(
            'Privileged organization assignments require the target account to have MFA enabled.',
          );
        }

        const existingAssignment = await transaction.organizationAssignment.findFirst({
          where: {
            userAccountId: targetAccountId,
            tenantId,
            organizationId,
            revokedAt: null,
          },
          select: { id: true },
        });

        if (existingAssignment) {
          throw new ForbiddenException(
            'The target account already has an active assignment for this organization.',
          );
        }

        const assignment = await transaction.organizationAssignment.create({
          data: {
            userAccountId: targetAccountId,
            organizationId,
            tenantId,
            role,
          },
          select: {
            id: true,
            userAccountId: true,
            role: true,
            createdAt: true,
            userAccount: {
              select: { email: true },
            },
          },
        });

        await transaction.auditEvent.create({
          data: {
            tenantId,
            organizationId,
            actorAccountId: userAccountId,
            eventType: 'organization.assignment.created',
            targetType: 'organization_assignment',
            targetId: assignment.id,
            metadata: {
              targetAccountId: targetAccountId,
              role,
            },
          },
        });

        return {
          id: assignment.id,
          userAccountId: assignment.userAccountId,
          email: assignment.userAccount.email,
          role: assignment.role,
          createdAt: assignment.createdAt,
        };
      },
    );
  }

  async revokeAssignment(
    tenantId: string,
    organizationId: string,
    userAccountId: string,
    assignmentId: string,
  ) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const actor = await transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            tenantId,
            organizationId,
            revokedAt: null,
            role: OrganizationRole.ORGANIZATION_ADMINISTRATOR,
          },
          select: { id: true },
        });

        if (!actor) {
          throw new ForbiddenException(
            'Organization assignment access is not authorized.',
          );
        }

        const target = await transaction.organizationAssignment.findFirst({
          where: {
            id: assignmentId,
            tenantId,
            organizationId,
            revokedAt: null,
          },
          select: {
            id: true,
            userAccountId: true,
            role: true,
          },
        });

        if (!target) {
          throw new ForbiddenException('Organization assignment was not found.');
        }

        if (target.userAccountId === userAccountId) {
          throw new ForbiddenException(
            'An organization administrator cannot revoke their own active assignment.',
          );
        }

        const updated = await transaction.organizationAssignment.update({
          where: {
            id: assignmentId,
          },
          data: { revokedAt: new Date() },
          select: {
            id: true,
            userAccountId: true,
            role: true,
            revokedAt: true,
          },
        });

        return {
          id: updated.id,
          userAccountId: updated.userAccountId,
          role: updated.role,
          revokedAt: updated.revokedAt,
        };
      },
    );
  }

}
