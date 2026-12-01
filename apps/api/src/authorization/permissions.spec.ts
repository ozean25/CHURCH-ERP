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
    P.ORGANIZATION_PROFILE_READ,
    P.ORGANIZATION_UPDATE,
    P.ORGANIZATION_UNIT_CREATE,
    P.MEMBER_READ,
    P.ORGANIZATION_ASSIGNMENT_READ,
    P.ORGANIZATION_ASSIGNMENT_CREATE,
    P.ORGANIZATION_ASSIGNMENT_REVOKE,
    P.ATTENDANCE_SUMMARY_READ,
    P.ATTENDANCE_RECORD,
    P.ATTENDANCE_UPDATE,
    P.MINISTRY_READ,
    P.MINISTRY_MANAGE,
    P.EVENT_READ,
    P.EVENT_MANAGE,
    P.ANNOUNCEMENT_READ,
    P.ANNOUNCEMENT_MANAGE,
    P.DUPLICATE_READ,
  ],
  [R.PASTOR_CHURCH_LEADER]: [
    P.ORGANIZATION_READ,
    P.ORGANIZATION_PROFILE_READ,
    P.MEMBER_READ,
    P.ATTENDANCE_SUMMARY_READ,
    P.ATTENDANCE_RECORD,
    P.ATTENDANCE_UPDATE,
    P.ATTENDANCE_READ,
    P.ATTENDANCE_MEMBER_MARK,
    P.MINISTRY_READ,
    P.MINISTRY_MANAGE,
    P.MINISTRY_PARTICIPANT_READ,
    P.MINISTRY_PARTICIPANT_MANAGE,
    P.EVENT_READ,
    P.EVENT_MANAGE,
    P.ANNOUNCEMENT_READ,
    P.ANNOUNCEMENT_MANAGE,
  ],
  [R.MEMBERSHIP_SECRETARY]: [
    P.MEMBER_READ,
    P.ORGANIZATION_PROFILE_READ,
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
    P.MINISTRY_READ,
    P.MINISTRY_PARTICIPANT_READ,
    P.MINISTRY_PARTICIPANT_MANAGE,
    P.EVENT_READ,
    P.ANNOUNCEMENT_READ,
    P.DUPLICATE_READ,
    P.DUPLICATE_RESOLVE,
  ],
  [R.TREASURER]: [],
  [R.FINANCE_APPROVER]: [],
  [R.MINISTRY_LEADER]: [P.MINISTRY_READ, P.EVENT_READ, P.ANNOUNCEMENT_READ],
  [R.COMMUNICATIONS_OFFICER]: [P.MINISTRY_READ, P.EVENT_READ, P.ANNOUNCEMENT_READ, P.ANNOUNCEMENT_MANAGE],
  [R.READ_ONLY_AUDITOR]: [P.ORGANIZATION_READ, P.ORGANIZATION_PROFILE_READ, P.MEMBER_READ, P.ATTENDANCE_SUMMARY_READ, P.MINISTRY_READ, P.EVENT_READ, P.ANNOUNCEMENT_READ, P.DUPLICATE_READ],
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
      [P.MEMBER_READ_OWN, P.TRANSFER_INITIATE_OWN, P.TRANSFER_READ_OWN, P.MINISTRY_READ_OWN, P.EVENT_READ_OWN, P.ANNOUNCEMENT_READ_OWN].sort(),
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
        R.MINISTRY_LEADER,
        R.COMMUNICATIONS_OFFICER,
        R.READ_ONLY_AUDITOR,
      ].sort(),
    );
  });

  it('lets Administrators and Pastors manage ministries, and keeps participant names from Administrators and Auditors (DEC-103, DEC-104)', () => {
    expect(rolesWithAnyPermission(P.MINISTRY_MANAGE).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER].sort(),
    );
    expect(rolesWithAnyPermission(P.MINISTRY_PARTICIPANT_READ, P.MINISTRY_PARTICIPANT_MANAGE).sort()).toEqual(
      [R.PASTOR_CHURCH_LEADER, R.MEMBERSHIP_SECRETARY].sort(),
    );
    // Every assignable role may be named a leader (DEC-102), so each can open
    // the ministries area.
    for (const role of ASSIGNABLE_ROLES) {
      expect(roleHasPermission(role, P.MINISTRY_READ)).toBe(true);
    }
  });

  it('lets only Organization Administrators edit the organization and create units (DEC-112, DEC-113)', () => {
    expect(rolesWithAnyPermission(P.ORGANIZATION_UPDATE, P.ORGANIZATION_UNIT_CREATE)).toEqual([R.ORGANIZATION_ADMINISTRATOR]);
    expect(rolesWithAnyPermission(P.ORGANIZATION_PROFILE_READ).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER, R.MEMBERSHIP_SECRETARY, R.READ_ONLY_AUDITOR].sort(),
    );
  });

  it('lets Administrators, Pastors and Communications Officers publish announcements (DEC-116)', () => {
    expect(rolesWithAnyPermission(P.ANNOUNCEMENT_MANAGE).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER, R.COMMUNICATIONS_OFFICER].sort(),
    );
    for (const role of ASSIGNABLE_ROLES) expect(roleHasPermission(role, P.ANNOUNCEMENT_READ)).toBe(true);
  });

  it('lets only Membership Secretaries resolve duplicates; Administrators and Auditors read reviews (DEC-122)', () => {
    expect(rolesWithAnyPermission(P.DUPLICATE_RESOLVE)).toEqual([R.MEMBERSHIP_SECRETARY]);
    expect(rolesWithAnyPermission(P.DUPLICATE_READ).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.MEMBERSHIP_SECRETARY, R.READ_ONLY_AUDITOR].sort(),
    );
    expect(MEMBER_SELF_PERMISSIONS).not.toContain(P.DUPLICATE_READ);
  });

  it('lets Administrators and Pastors manage every event, and every assignable role read events (DEC-108)', () => {
    expect(rolesWithAnyPermission(P.EVENT_MANAGE).sort()).toEqual(
      [R.ORGANIZATION_ADMINISTRATOR, R.PASTOR_CHURCH_LEADER].sort(),
    );
    for (const role of ASSIGNABLE_ROLES) {
      expect(roleHasPermission(role, P.EVENT_READ)).toBe(true);
    }
  });
});
