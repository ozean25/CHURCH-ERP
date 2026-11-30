import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  MembershipStatus,
  OrganizationRole,
  OrganizationStatus,
  Prisma,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { OrganizationContext } from './organization-context';
import {
  MEMBER_SELF_PERMISSIONS,
  Permission,
  permissionsForRole,
  roleRequiresMfa,
  rolesWithOrganizationAccess,
} from './permissions';

export const ORGANIZATION_ACCESS_DENIED_MESSAGE =
  'Organization access is not authorized.';
export const PRIVILEGED_MFA_REQUIRED_MESSAGE =
  'Privileged organization access requires MFA enrollment.';

const AVAILABLE_ORGANIZATION_SELECT = {
  id: true,
  tenantId: true,
  name: true,
  type: true,
  status: true,
  timezone: true,
} satisfies Prisma.OrganizationSelect;

type AvailableOrganization = Prisma.OrganizationGetPayload<{
  select: typeof AVAILABLE_ORGANIZATION_SELECT;
}> & {
  role: OrganizationRole;
  permissions: Permission[];
};

/**
 * Resolves the caller's authority in a selected organization. This is the
 * only place organization assignments and member self-links are turned into
 * permissions; guards and services consume the resulting context.
 */
@Injectable()
export class OrganizationContextService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    userAccountId: string,
    organizationId: string,
  ): Promise<OrganizationContext> {
    const assignment = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.organizationAssignment.findFirst({
          where: { userAccountId, organizationId, revokedAt: null },
          select: { tenantId: true, role: true },
        }),
    );

    // An assignment that grants nothing (for example Ministry Leader before
    // ministry scoping exists) does not block member self-service.
    if (assignment && permissionsForRole(assignment.role).length > 0) {
      return this.resolveStaffContext(
        userAccountId,
        organizationId,
        assignment.tenantId,
        assignment.role,
      );
    }

    return this.resolveMemberSelfContext(userAccountId, organizationId);
  }

  async listAvailableOrganizations(userAccountId: string) {
    const [assignments, mfaCredential, personLink] =
      await this.prisma.withUserAccount(userAccountId, (transaction) =>
        Promise.all([
          transaction.organizationAssignment.findMany({
            where: {
              userAccountId,
              revokedAt: null,
              role: { in: rolesWithOrganizationAccess() },
            },
            select: { organizationId: true, tenantId: true, role: true },
          }),
          transaction.mfaCredential.findUnique({
            where: { userAccountId },
            select: { enabledAt: true },
          }),
          transaction.accountPersonLink.findFirst({
            where: { userAccountId },
            select: { tenantId: true, personId: true },
          }),
        ]),
      );

    const available: AvailableOrganization[] = [];
    for (const assignment of assignments) {
      if (roleRequiresMfa(assignment.role) && !mfaCredential?.enabledAt) {
        continue;
      }

      const organization = await this.prisma.withTenantAndUserAccount(
        assignment.tenantId,
        userAccountId,
        async (transaction) => {
          const current = await transaction.organizationAssignment.findFirst({
            where: {
              userAccountId,
              organizationId: assignment.organizationId,
              tenantId: assignment.tenantId,
              role: assignment.role,
              revokedAt: null,
            },
            select: { id: true },
          });
          if (!current) {
            return null;
          }
          return transaction.organization.findFirst({
            where: {
              id: assignment.organizationId,
              tenantId: assignment.tenantId,
              status: OrganizationStatus.ACTIVE,
              tenant: { status: TenantStatus.ACTIVE },
            },
            select: AVAILABLE_ORGANIZATION_SELECT,
          });
        },
      );

      if (organization) {
        available.push({
          ...organization,
          role: assignment.role,
          permissions: permissionsForRole(assignment.role),
        });
      }
    }

    if (personLink) {
      // resolve() prefers a permission-granting assignment and never falls
      // back to self-service for it (for example a privileged role without
      // MFA), so those organizations are not offered as member contexts.
      const staffOrganizationIds = new Set(
        assignments.map(({ organizationId }) => organizationId),
      );
      const memberOrganizations = await this.listMemberSelfOrganizations(
        userAccountId,
        personLink.tenantId,
        personLink.personId,
      );
      for (const organization of memberOrganizations) {
        if (!staffOrganizationIds.has(organization.id)) {
          available.push({
            ...organization,
            role: OrganizationRole.MEMBER,
            permissions: [...MEMBER_SELF_PERMISSIONS],
          });
        }
      }
    }

    return available.sort((left, right) => left.name.localeCompare(right.name));
  }

  /**
   * Active organizations where the linked person holds a non-rejected
   * membership â€” the same condition resolve() applies to member self-service.
   * Uses the memberships_linked_person_listing RLS policy.
   */
  private listMemberSelfOrganizations(
    userAccountId: string,
    tenantId: string,
    personId: string,
  ) {
    return this.prisma.withTenantAndUserAccount(
      tenantId,
      userAccountId,
      async (transaction) => {
        await transaction.$queryRaw`
          SELECT set_config('app.linked_person_id', ${personId}, true)
        `;
        await transaction.$queryRaw`
          SELECT set_config('app.member_self_listing', 'true', true)
        `;
        const memberships = await transaction.membership.findMany({
          where: {
            tenantId,
            personId,
            status: { not: MembershipStatus.REJECTED },
          },
          select: { organizationId: true },
        });
        if (memberships.length === 0) {
          return [];
        }
        return transaction.organization.findMany({
          where: {
            id: { in: memberships.map(({ organizationId }) => organizationId) },
            tenantId,
            status: OrganizationStatus.ACTIVE,
            tenant: { status: TenantStatus.ACTIVE },
          },
          select: AVAILABLE_ORGANIZATION_SELECT,
        });
      },
    );
  }

  /** Organization identity for an already-resolved context. */
  describe(context: OrganizationContext) {
    return this.prisma.withTenantOrganizationAndUserAccount(
      context.tenantId,
      context.organizationId,
      context.userAccountId,
      async (transaction) => {
        const organization = await this.findActiveOrganization(
          transaction,
          context.tenantId,
          context.organizationId,
          { id: true, name: true, type: true, status: true, timezone: true },
        );
        if (!organization) {
          throw new ForbiddenException(ORGANIZATION_ACCESS_DENIED_MESSAGE);
        }
        return {
          organization,
          role: context.role,
          permissions: [...context.permissions],
        };
      },
    );
  }

  private resolveStaffContext(
    userAccountId: string,
    organizationId: string,
    tenantId: string,
    role: OrganizationRole,
  ): Promise<OrganizationContext> {
    return this.prisma.withTenantOrganizationAndUserAccount(
      tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        // Re-verify inside the tenant-scoped transaction so a concurrent
        // revocation or role change is not honoured.
        const current = await transaction.organizationAssignment.findFirst({
          where: {
            userAccountId,
            organizationId,
            tenantId,
            role,
            revokedAt: null,
          },
          select: { id: true },
        });
        if (!current) {
          throw new ForbiddenException(ORGANIZATION_ACCESS_DENIED_MESSAGE);
        }

        if (roleRequiresMfa(role)) {
          const mfaCredential = await transaction.mfaCredential.findUnique({
            where: { userAccountId },
            select: { enabledAt: true },
          });
          if (!mfaCredential?.enabledAt) {
            throw new ForbiddenException(PRIVILEGED_MFA_REQUIRED_MESSAGE);
          }
        }

        const organization = await this.findActiveOrganization(
          transaction,
          tenantId,
          organizationId,
          { id: true },
        );
        if (!organization) {
          throw new ForbiddenException(ORGANIZATION_ACCESS_DENIED_MESSAGE);
        }

        return {
          userAccountId,
          tenantId,
          organizationId,
          role,
          personId: null,
          permissions: permissionsForRole(role),
        };
      },
    );
  }

  private async resolveMemberSelfContext(
    userAccountId: string,
    organizationId: string,
  ): Promise<OrganizationContext> {
    const personLink = await this.prisma.withUserAccount(
      userAccountId,
      (transaction) =>
        transaction.accountPersonLink.findFirst({
          where: { userAccountId },
          select: { tenantId: true, personId: true },
        }),
    );
    if (!personLink) {
      throw new ForbiddenException(ORGANIZATION_ACCESS_DENIED_MESSAGE);
    }

    return this.prisma.withTenantOrganizationAndUserAccount(
      personLink.tenantId,
      organizationId,
      userAccountId,
      async (transaction) => {
        const [currentLink, organization, membership] = await Promise.all([
          transaction.accountPersonLink.findFirst({
            where: {
              userAccountId,
              tenantId: personLink.tenantId,
              personId: personLink.personId,
            },
            select: { personId: true },
          }),
          this.findActiveOrganization(
            transaction,
            personLink.tenantId,
            organizationId,
            { id: true },
          ),
          transaction.membership.findFirst({
            where: {
              tenantId: personLink.tenantId,
              organizationId,
              personId: personLink.personId,
              status: { not: MembershipStatus.REJECTED },
            },
            select: { id: true },
          }),
        ]);

        if (!currentLink || !organization || !membership) {
          throw new ForbiddenException(ORGANIZATION_ACCESS_DENIED_MESSAGE);
        }

        return {
          userAccountId,
          tenantId: personLink.tenantId,
          organizationId,
          role: OrganizationRole.MEMBER,
          personId: personLink.personId,
          permissions: [...MEMBER_SELF_PERMISSIONS],
        };
      },
    );
  }

  private findActiveOrganization<S extends Prisma.OrganizationSelect>(
    transaction: Prisma.TransactionClient,
    tenantId: string,
    organizationId: string,
    select: S,
  ) {
    return transaction.organization.findFirst({
      where: {
        id: organizationId,
        tenantId,
        status: OrganizationStatus.ACTIVE,
        tenant: { status: TenantStatus.ACTIVE },
      },
      select,
    });
  }
}
