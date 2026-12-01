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
  ORGANIZATION_PROFILE_READ: 'organization.profile.read',
  ORGANIZATION_UPDATE: 'organization.update',
  ORGANIZATION_UNIT_CREATE: 'organization.unit.create',
  ORGANIZATION_ASSIGNMENT_READ: 'organization.assignment.read',
  ORGANIZATION_ASSIGNMENT_CREATE: 'organization.assignment.create',
  ORGANIZATION_ASSIGNMENT_REVOKE: 'organization.assignment.revoke',

  MEMBER_READ: 'member.read',
  MEMBER_READ_OWN: 'member.read.own',
  MEMBER_CREATE: 'member.create',
  MEMBER_UPDATE: 'member.update',
  MEMBERSHIP_STATUS_MANAGE: 'membership.status.manage',
  MEMBERSHIP_HISTORY_READ: 'membership.history.read',

  ATTENDANCE_SUMMARY_READ: 'attendance.summary.read',
  ATTENDANCE_READ: 'attendance.read',
  ATTENDANCE_RECORD: 'attendance.record',
  ATTENDANCE_UPDATE: 'attendance.update',
  ATTENDANCE_MEMBER_MARK: 'attendance.member.mark',

  MINISTRY_READ: 'ministry.read',
  MINISTRY_READ_OWN: 'ministry.read.own',
  MINISTRY_MANAGE: 'ministry.manage',
  MINISTRY_PARTICIPANT_READ: 'ministry.participant.read',
  MINISTRY_PARTICIPANT_MANAGE: 'ministry.participant.manage',

  EVENT_READ: 'event.read',
  EVENT_READ_OWN: 'event.read.own',
  EVENT_MANAGE: 'event.manage',

  ANNOUNCEMENT_READ: 'announcement.read',
  ANNOUNCEMENT_READ_OWN: 'announcement.read.own',
  ANNOUNCEMENT_MANAGE: 'announcement.manage',

  // Duplicate review (DEC-122).
  DUPLICATE_READ: 'duplicate.read',
  DUPLICATE_RESOLVE: 'duplicate.resolve',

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

/** DEC-092/DEC-093: who attended stays with Pastors and Secretaries. */
const ATTENDANCE_TOTALS_RECORDER: readonly Permission[] = [
  PERMISSION.ATTENDANCE_SUMMARY_READ,
  PERMISSION.ATTENDANCE_RECORD,
  PERMISSION.ATTENDANCE_UPDATE,
];
const ATTENDANCE_FULL_RECORDER: readonly Permission[] = [
  ...ATTENDANCE_TOTALS_RECORDER,
  PERMISSION.ATTENDANCE_READ,
  PERMISSION.ATTENDANCE_MEMBER_MARK,
];

/**
 * Ministries (DEC-102 to DEC-104). `ministry.read` opens the ministries area;
 * the database decides which ministries a caller sees (all of them for
 * Administrators, Pastors, Secretaries and Auditors; otherwise those they
 * lead or take part in). Any assignable staff role may be named a ministry
 * leader (DEC-102), so each holds `ministry.read`. A ministry's own leaders
 * may also read and manage its participants: that is checked per ministry in
 * MinistriesService, not granted here.
 */
const MINISTRY_PARTICIPANTS: readonly Permission[] = [
  PERMISSION.MINISTRY_PARTICIPANT_READ,
  PERMISSION.MINISTRY_PARTICIPANT_MANAGE,
];

/**
 * Events (DEC-108 to DEC-111). `event.read` opens the events area; the
 * database decides which events a caller sees (every event for the
 * organization-wide readers; otherwise what was published for the church or
 * their ministries, plus their own ministries' events for leaders).
 * `event.manage` covers every event; a ministry's own leaders manage that
 * ministry's events through a per-event check in EventsService.
 */

/**
 * Role-to-permission matrix for organization assignments (CH-05 §5).
 *
 * This is the single source of truth for what an assignment grants. Database
 * RLS policies that name a role (for example `MEMBERSHIP_SECRETARY` in the
 * membership-request and transfer policies) are defence in depth and must be
 * updated by migration whenever this matrix changes.
 *
 * Organization assignment administration is granted to Organization
 * Administrators only; the database independently requires the actor to be an
 * active, MFA-enrolled administrator of the selected organization (migration
 * 20261130140000_assignment_administration).
 *
 * Deliberately withheld until their workflows are implemented and verified:
 * - Request and transfer review for Organization Administrators and Pastors
 *   (DEC-073, CH-05 §4.3).
 * - Ministry Leader member-directory access: ministry leaders see their
 *   ministries' participants only (DEC-103), never the member directory.
 *
 * An assignment with the MEMBER role grants nothing: member self-service is
 * derived only from an explicit account/person link plus a membership in the
 * selected organization (see MEMBER_SELF_PERMISSIONS).
 */
export const ROLE_PERMISSIONS: Readonly<
  Record<OrganizationRole, readonly Permission[]>
> = {
  [OrganizationRole.ORGANIZATION_ADMINISTRATOR]: [
    ...STAFF_MEMBER_READ,
    // Organization management (DEC-112, DEC-113).
    PERMISSION.ORGANIZATION_PROFILE_READ,
    PERMISSION.ORGANIZATION_UPDATE,
    PERMISSION.ORGANIZATION_UNIT_CREATE,
    PERMISSION.ORGANIZATION_ASSIGNMENT_READ,
    PERMISSION.ORGANIZATION_ASSIGNMENT_CREATE,
    PERMISSION.ORGANIZATION_ASSIGNMENT_REVOKE,
    ...ATTENDANCE_TOTALS_RECORDER,
    PERMISSION.MINISTRY_READ,
    PERMISSION.MINISTRY_MANAGE,
    PERMISSION.EVENT_READ,
    PERMISSION.EVENT_MANAGE,
    PERMISSION.ANNOUNCEMENT_READ,
    PERMISSION.ANNOUNCEMENT_MANAGE,
    PERMISSION.DUPLICATE_READ,
  ],
  [OrganizationRole.PASTOR_CHURCH_LEADER]: [
    ...STAFF_MEMBER_READ,
    PERMISSION.ORGANIZATION_PROFILE_READ,
    ...ATTENDANCE_FULL_RECORDER,
    PERMISSION.MINISTRY_READ,
    PERMISSION.MINISTRY_MANAGE,
    ...MINISTRY_PARTICIPANTS,
    PERMISSION.EVENT_READ,
    PERMISSION.EVENT_MANAGE,
    PERMISSION.ANNOUNCEMENT_READ,
    PERMISSION.ANNOUNCEMENT_MANAGE,
  ],
  [OrganizationRole.MEMBERSHIP_SECRETARY]: [
    PERMISSION.MEMBER_READ,
    PERMISSION.ORGANIZATION_PROFILE_READ,
    // Member record management (DEC-087 to DEC-090).
    PERMISSION.MEMBER_CREATE,
    PERMISSION.MEMBER_UPDATE,
    PERMISSION.MEMBERSHIP_STATUS_MANAGE,
    PERMISSION.MEMBERSHIP_HISTORY_READ,
    ...ATTENDANCE_FULL_RECORDER,
    PERMISSION.MEMBERSHIP_REQUEST_READ,
    PERMISSION.MEMBERSHIP_REQUEST_VERIFY,
    PERMISSION.MEMBERSHIP_REQUEST_APPROVE,
    PERMISSION.MEMBERSHIP_REQUEST_REJECT,
    PERMISSION.TRANSFER_READ,
    PERMISSION.TRANSFER_INITIATE_ON_BEHALF,
    PERMISSION.TRANSFER_SOURCE_RELEASE,
    PERMISSION.TRANSFER_ACCEPT,
    PERMISSION.TRANSFER_REJECT,
    PERMISSION.MINISTRY_READ,
    ...MINISTRY_PARTICIPANTS,
    PERMISSION.EVENT_READ,
    PERMISSION.ANNOUNCEMENT_READ,
    PERMISSION.DUPLICATE_READ,
    PERMISSION.DUPLICATE_RESOLVE,
  ],
  [OrganizationRole.TREASURER]: [],
  [OrganizationRole.FINANCE_APPROVER]: [],
  [OrganizationRole.MINISTRY_LEADER]: [PERMISSION.MINISTRY_READ, PERMISSION.EVENT_READ, PERMISSION.ANNOUNCEMENT_READ],
  // DEC-116: Communications Officers publish announcements to any audience.
  [OrganizationRole.COMMUNICATIONS_OFFICER]: [
    PERMISSION.MINISTRY_READ,
    PERMISSION.EVENT_READ,
    PERMISSION.ANNOUNCEMENT_READ,
    PERMISSION.ANNOUNCEMENT_MANAGE,
  ],
  [OrganizationRole.READ_ONLY_AUDITOR]: [
    ...STAFF_MEMBER_READ,
    PERMISSION.ORGANIZATION_PROFILE_READ,
    PERMISSION.ATTENDANCE_SUMMARY_READ,
    PERMISSION.MINISTRY_READ,
    PERMISSION.EVENT_READ,
    PERMISSION.ANNOUNCEMENT_READ,
    PERMISSION.DUPLICATE_READ,
  ],
  [OrganizationRole.MEMBER]: [],
};

/**
 * Roles an Organization Administrator may grant (DEC-083). Excluded:
 * - MEMBER: membership comes from the membership workflow and an account/person
 *   link, never from an assignment.
 * - TREASURER and FINANCE_APPROVER: reserved for church finance, which is
 *   outside the MVP (DEC-005); assigning them would create meaningless grants.
 */
export const ASSIGNABLE_ROLES: readonly OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
  OrganizationRole.MEMBERSHIP_SECRETARY,
  OrganizationRole.MINISTRY_LEADER,
  OrganizationRole.COMMUNICATIONS_OFFICER,
  OrganizationRole.READ_ONLY_AUDITOR,
];

/** Permissions of a member acting on their own linked membership. */
export const MEMBER_SELF_PERMISSIONS: readonly Permission[] = [
  PERMISSION.MEMBER_READ_OWN,
  PERMISSION.TRANSFER_READ_OWN,
  PERMISSION.TRANSFER_INITIATE_OWN,
  PERMISSION.MINISTRY_READ_OWN,
  PERMISSION.EVENT_READ_OWN,
  PERMISSION.ANNOUNCEMENT_READ_OWN,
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
