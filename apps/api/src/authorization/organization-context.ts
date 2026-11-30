import { OrganizationRole } from '@prisma/client';
import { AuthenticatedRequest } from '../auth/session-auth.guard';
import { Permission } from './permissions';

/**
 * Server-established authority for one request in one organization.
 *
 * `role` is MEMBER (and `personId` is set) only for a member acting on their
 * own linked membership; staff contexts always have `personId: null`.
 */
export type OrganizationContext = {
  userAccountId: string;
  tenantId: string;
  organizationId: string;
  role: OrganizationRole;
  personId: string | null;
  permissions: Permission[];
};

export type OrganizationContextRequest = AuthenticatedRequest & {
  organizationContext?: OrganizationContext;
};

export function hasPermission(
  context: OrganizationContext,
  permission: Permission,
): boolean {
  return context.permissions.includes(permission);
}

export function hasAnyPermission(
  context: OrganizationContext,
  permissions: readonly Permission[],
): boolean {
  return permissions.some((permission) => hasPermission(context, permission));
}
