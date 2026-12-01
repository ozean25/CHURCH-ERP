import { OrganizationRole } from '@prisma/client';
import type { SessionLifetimePolicy } from './session.service';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * Session lengths by role (DEC-105, from CH-00 section 8.5). The strictest
 * role a person holds in any organization decides; the policy is fixed when
 * the session is created, so a role change applies from the next sign-in.
 */
export const SESSION_POLICIES = {
  member: { idleTimeoutSeconds: 30 * MINUTE, absoluteLifetimeSeconds: 7 * 24 * HOUR },
  staff: { idleTimeoutSeconds: 30 * MINUTE, absoluteLifetimeSeconds: 12 * HOUR },
  privileged: { idleTimeoutSeconds: 15 * MINUTE, absoluteLifetimeSeconds: 8 * HOUR },
} as const satisfies Record<string, SessionLifetimePolicy>;

/** Administrators, Pastors/Church Leaders and finance approvers. */
const PRIVILEGED_ROLES: readonly OrganizationRole[] = [
  OrganizationRole.ORGANIZATION_ADMINISTRATOR,
  OrganizationRole.PASTOR_CHURCH_LEADER,
  OrganizationRole.FINANCE_APPROVER,
];

export function sessionPolicyFor(roles: readonly OrganizationRole[]): SessionLifetimePolicy {
  if (roles.some((role) => PRIVILEGED_ROLES.includes(role))) return SESSION_POLICIES.privileged;
  if (roles.some((role) => role !== OrganizationRole.MEMBER)) return SESSION_POLICIES.staff;
  return SESSION_POLICIES.member;
}
