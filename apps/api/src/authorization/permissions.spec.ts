import { OrganizationRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_ROLES,
  MEMBER_SELF_PERMISSIONS,
  Permission,
  PERMISSION,
  PRIVILEGED_MFA_ROLES,
  ROLE_PERMISSIONS,
  roleHasPermission,
  roleRequiresMfa,
  rolesWithAnyPermission,
  rolesWithOrganizationAccess,
} from './permissions';

const R = OrganizationRole;
const P = PERMISSION;

/**
 * Golden authorization matrix. Every (role, permission) pair not listed here
 * must be denied. Changing access requires changing this table, which makes
 * each grant an explicit, reviewable decision (CH-05 §16).
 */
const EXPECTED_GRANTS: Record<OrganizationRole, Permission[]> = {
  [R.ORGANIZATION_ADMINISTRATOR]: [
    P.ORGANIZATION_READ,
    P.MEMBER_READ,
    P.ORGANIZATION_ASSIGNMENT_READ,
    P.ORGANIZATION_ASSIGNMENT_CREATE,
    P.ORGANIZATION_ASSIGNMENT_REVOKE,
    P.ATTENDANCE_SUMMARY_READ,
    P.ATTENDANCE_RECORD,
    P.ATTENDANCE_UPDATE,
  ],
  [R.PASTOR_CHURCH_LEADER]: [
    P.ORGANIZATION_READ,
    P.MEMBER_READ,
    P.ATTENDANCE_SUMMARY_READ,
    P.ATTENDANCE_RECORD,
    P.ATTENDANCE_UPDATE,
    P.ATTENDANCE_READ,
    P.ATTENDANCE_MEMBER_MARK,
  ],
  [R.MEMBERSHIP_SECRETARY]: [
    P.MEMBER_READ,
    P.MEMBER_CREATE,
    P.MEMBER_UPDATE,
    P.MEMBERSHIP_STATUS_MANAGE,
    P.MEMBERSHIP_HISTORY_READ,
    P.ATTENDANCE_SUMMARY_READ,
    P.ATTENDANCE_RECORD,
    P.ATTENDANCE_UPDATE,
    P.ATTENDANCE_READ,
    P.ATTENDANCE_MEMBER_MARK,
    P.MEMBERSHIP_REQUEST_READ,
    P.MEMBERSHIP_REQUEST_VERIFY,
    P.MEMBERSHIP_REQUEST_APPROVE,
    P.MEMBERSHIP_REQUEST_REJECT,
    P.TRANSFER_READ,
    P.TRANSFER_INITIATE_ON_BEHALF,
    P.TRANSFER_SOURCE_RELEASE,
    P.TRANSFER_ACCEPT,
    P.TRANSFER_REJECT,
  ],
  [R.TREASURER]: [],
  [R.FINANCE_APPROVER]: [],
  [R.MINISTRY_LEADER]: [],
  [R.COMMUNICATIONS_OFFICER]: [],
  [R.READ_ONLY_AUDITOR]: [P.ORGANIZATION_READ, P.MEMBER_READ, P.ATTENDANCE_SUMMARY_READ],
  [R.MEMBER]: [],
};

const ALL_PERMISSIONS = Object.values(PERMISSION);
const ALL_ROLES = Object.values(OrganizationRole);

describe('authorization matrix', () => {
  it('covers every organization role', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual([...ALL_ROLES].sort());
  });

  describe.each(ALL_ROLES)('%s', (role) => {
    it.each(ALL_PERMISSIONS)('decides %s exactly as the golden matrix', (permission) => {
      expect(roleHasPermission(role, permission)).toBe(
        EXPECTED_GRANTS[role].includes(permission),
      );
    });
  });

  it('grants member self-service only through the member self context', () => {
    expect([...MEMBER_SELF_PERMISSIONS].sort()).toEqual(
      [P.MEMBER_READ_OWN, P.TRANSFER_INITIATE_OWN, P.TRANSFER_READ_OWN].sort(),
    );
    for (const role of ALL_ROLES) {
      for (const permission of MEMBER_SELF_PERMISSIONS) {
        expect(roleHasPermission(role, permission)).toBe(false);
      }
    }
  });

  it('grants assignment administration to Organization Administrators only', () => {
    expect(
      rolesWithAnyPermission(
        P.ORGANIZATION_ASSIGNMENT_READ,
        P.ORGANIZATION_ASSIGNMENT_CREATE,
        P.ORGANIZATION_ASSIGNMENT_REVOKE,
      ),
    ).toEqual([R.ORGANIZATION_ADMINISTRATOR]);
    // Assignment administration is a privileged capability (DEC-082).
    expect(roleRequiresMfa(R.ORGANIZATION_ADMINISTRATOR)).toBe(true);
  });

  it('never lets an assignment grant membership or reserved finance roles', () => {
    expect(ASSIGNABLE_ROLES).not.toContain(R.MEMBER);
    expect(ASSIGNABLE_ROLES).not.toContain(R.TREASURER);
    expect(ASSIGNABLE_ROLES).not.toContain(R.FINANCE_APPROVER);
  });

  it('does not let read-only auditors change anything', () => {
    const writes = ALL_PERMISSIONS.filter(
      (permission) =>
        !permission.endsWith('.read') && !permission.endsWith('.read.own'),
    );
    for (const permission of writes) {
      expect(roleHasPermission(R.READ_ONLY_AUDITOR, permission)).toBe(false);
    }
  });

  it('requires MFA for administrators and pastors only (DEC-082)', () => {
    expect([...PRIVILEGED_MFA_ROLES].sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER].sort(),
    );
    expect(roleRequiresMfa(R.MEMBERSHIP_SECRETARY)).toBe(false);
    expect(roleRequiresMfa(R.MEMBER)).toBe(false);
  });

  it('limits member record management to Membership Secretaries (DEC-089)', () => {
    expect(
      rolesWithAnyPermission(
        P.MEMBER_CREATE,
        P.MEMBER_UPDATE,
        P.MEMBERSHIP_STATUS_MANAGE,
        P.MEMBERSHIP_HISTORY_READ,
      ),
    ).toEqual([R.MEMBERSHIP_SECRETARY]);
  });

  it('keeps who attended with Pastors and Secretaries (DEC-092, DEC-093)', () => {
    expect(rolesWithAnyPermission(P.ATTENDANCE_READ, P.ATTENDANCE_MEMBER_MARK).sort()).toEqual(
      [R.PASTOR_CHURCH_LEADER, R.MEMBERSHIP_SECRETARY].sort(),
    );
    expect(rolesWithAnyPermission(P.ATTENDANCE_RECORD).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER, R.MEMBERSHIP_SECRETARY].sort(),
    );
    expect(roleHasPermission(R.READ_ONLY_AUDITOR, P.ATTENDANCE_SUMMARY_READ)).toBe(true);
  });

  it('derives role lists from the matrix', () => {
    expect(rolesWithAnyPermission(P.MEMBERSHIP_REQUEST_APPROVE)).toEqual([
      R.MEMBERSHIP_SECRETARY,
    ]);
    expect(rolesWithOrganizationAccess().sort()).toEqual(
      [
        R.ORGANIZATION_ADMINISTRATOR,
        R.PASTOR_CHURCH_LEADER,
        R.MEMBERSHIP_SECRETARY,
        R.READ_ONLY_AUDITOR,
      ].sort(),
    );
  });
});
