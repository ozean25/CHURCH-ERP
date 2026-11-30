import { OrganizationRole } from '@prisma/client';

/**
 * Executable permission catalogue (CH-05 §4).
 *
 * Only permissions that guard an implemented operation are listed. Add a
 * permission here when the operation it protects is implemented, never in
 * anticipation of one.
 */
export const PERMISSION = {
  ORGANIZATION_READ: 'organization.read',
  ORGANIZATION_ASSIGNMENT_READ: 'organization.assignment.read',
  ORGANIZATION_ASSIGNMENT_CREATE: 'organization.assignment.create',
  ORGANIZATION_ASSIGNMENT_REVOKE: 'organization.assignment.revoke',

  MEMBER_READ: 'member.read',
  MEMBER_READ_OWN: 'member.read.own',

  MEMBERSHIP_REQUEST_READ: 'membership.request.read',
  MEMBERSHIP_REQUEST_VERIFY: 'membership.request.verify',
  MEMBERSHIP_REQUEST_APPROVE: 'membership.request.approve',
  MEMBERSHIP_REQUEST_REJECT: 'membership.request.reject',

  TRANSFER_READ: 'transfer.read',
  TRANSFER_READ_OWN: 'transfer.read.own',
  TRANSFER_INITIATE_OWN: 'transfer.initiate.own',
  TRANSFER_INITIATE_ON_BEHALF: 'transfer.initiate.on_behalf',
  TRANSFER_SOURCE_RELEASE: 'transfer.source.release',
  TRANSFER_ACCEPT: 'transfer.accept',
  TRANSFER_REJECT: 'transfer.reject',
} as const;

export type Permission = (typeof PERMISSION)[keyof typeof PERMISSION];

const STAFF_MEMBER_READ: readonly Permission[] = [
  PERMISSION.ORGANIZATION_READ,
  PERMISSION.MEMBER_READ,
];

/**
 * Role-to-permission matrix for organization assignments (CH-05 §5).
 *
 * This is the single source of truth for what an assignment grants. Database
 * RLS policies that name a role (for example `MEMBERSHIP_SECRETARY` in the
 * membership-request and transfer policies) are defence in depth and must be
 * updated by migration whenever this matrix changes.
 *
 * Deliberately withheld until their workflows are implemented and verified:
 * - Organization assignment administration (all roles), pending its database
 *   support (plan increments 2–3).
 * - Request and transfer review for Organization Administrators and Pastors
 *   (DEC-073, CH-05 §4.3).
 * - Ministry Leader member access, pending ministry-scoped authorization.
 *
 * An assignment with the MEMBER role grants nothing: member self-service is
 * derived only from an explicit account/person link plus a membership in the
 * selected organization (see MEMBER_SELF_PERMISSIONS).
 */
export const ROLE_PERMISSIONS: Readonly<
  Record<OrganizationRole, readonly Permission[]>
> = {
  [OrganizationRole.ORGANIZATION_ADMINISTRATOR]: STAFF_MEMBER_READ,
  [OrganizationRole.PASTOR_CHURCH_LEADER]: STAFF_MEMBER_READ,
  [OrganizationRole.MEMBERSHIP_SECRETARY]: [
    PERMISSION.MEMBER_READ,
    PERMISSION.MEMBERSHIP_REQUEST_READ,
    PERMISSION.MEMBERSHIP_REQUEST_VERIFY,
    PERMISSION.MEMBERSHIP_REQUEST_APPROVE,
    PERMISSION.MEMBERSHIP_REQUEST_REJECT,
    PERMISSION.TRANSFER_READ,
    PERMISSION.TRANSFER_INITIATE_ON_BEHALF,
    PERMISSION.TRANSFER_SOURCE_RELEASE,
    PERMISSION.TRANSFER_ACCEPT,
    PERMISSION.TRANSFER_REJECT,
  ],
  [OrganizationRole.TREASURER]: [],
  [OrganizationRole.FINANCE_APPROVER]: [],
  [OrganizationRole.MINISTRY_LEADER]: [],
  [OrganizationRole.COMMUNICATIONS_OFFICER]: [],
  [OrganizationRole.READ_ONLY_AUDITOR]: STAFF_MEMBER_READ,
  [OrganizationRole.MEMBER]: [],
};

/** Permissions of a member acting on their own linked membership. */
export const MEMBER_SELF_PERMISSIONS: readonly Permission[] = [
  PERMISSION.MEMBER_READ_OWN,
  PERMISSION.TRANSFER_READ_OWN,
  PERMISSION.TRANSFER_INITIATE_OWN,
];

/**
 * Roles whose assignments are usable only with an enrolled authenticator
 * (DEC-082). Enforced for every organization-scoped request.
 */
export const PRIVILEGED_MFA_ROLES: readonly OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
];

export function permissionsForRole(role: OrganizationRole): Permission[] {
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

export function roleHasPermission(
  role: OrganizationRole,
  permission: Permission,
): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Roles whose assignment grants at least one of the given permissions. */
export function rolesWithAnyPermission(
  ...permissions: Permission[]
): OrganizationRole[] {
  return Object.values(OrganizationRole).filter((role) =>
    permissions.some((permission) => roleHasPermission(role, permission)),
  );
}

/** Roles whose assignment grants any permission at all. */
export function rolesWithOrganizationAccess(): OrganizationRole[] {
  return Object.values(OrganizationRole).filter(
    (role) => (ROLE_PERMISSIONS[role] ?? []).length > 0,
  );
}

export function roleRequiresMfa(role: OrganizationRole): boolean {
  return PRIVILEGED_MFA_ROLES.includes(role);
}
