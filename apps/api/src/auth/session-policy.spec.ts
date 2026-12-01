import { OrganizationRole as R } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { SESSION_POLICIES, sessionPolicyFor } from './session-policy';

describe('sessionPolicyFor (DEC-105)', () => {
  it.each([
    [[], SESSION_POLICIES.member],
    [[R.MEMBER], SESSION_POLICIES.member],
    [[R.MEMBERSHIP_SECRETARY], SESSION_POLICIES.staff],
    [[R.MINISTRY_LEADER, R.MEMBER], SESSION_POLICIES.staff],
    [[R.READ_ONLY_AUDITOR], SESSION_POLICIES.staff],
    [[R.TREASURER], SESSION_POLICIES.staff],
    [[R.ORGANIZATION_ADMINISTRATOR], SESSION_POLICIES.privileged],
    [[R.PASTOR_CHURCH_LEADER], SESSION_POLICIES.privileged],
    [[R.FINANCE_APPROVER], SESSION_POLICIES.privileged],
    // The strictest role in any organization decides.
    [[R.MEMBER, R.MEMBERSHIP_SECRETARY, R.PASTOR_CHURCH_LEADER], SESSION_POLICIES.privileged],
  ])('%j', (roles, expected) => {
    expect(sessionPolicyFor(roles)).toEqual(expected);
  });

  it('matches the CH-00 starting points', () => {
    expect(SESSION_POLICIES).toEqual({
      member: { idleTimeoutSeconds: 1800, absoluteLifetimeSeconds: 604800 },
      staff: { idleTimeoutSeconds: 1800, absoluteLifetimeSeconds: 43200 },
      privileged: { idleTimeoutSeconds: 900, absoluteLifetimeSeconds: 28800 },
    });
  });
});
