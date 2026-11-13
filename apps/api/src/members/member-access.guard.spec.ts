import {
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { MemberAuthorizationService } from './member-authorization.service';
import { MemberAccessGuard } from './member-access.guard';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';
const tenantId = '33333333-3333-4333-8333-333333333333';
const memberContext = {
  userAccountId,
  tenantId,
  organizationId,
  role: 'MEMBERSHIP_SECRETARY',
  personId: null,
};

function createHarness(request: Record<string, unknown>) {
  const authorization = {
    resolveReadContext: vi.fn().mockResolvedValue(memberContext),
  } as unknown as MemberAuthorizationService;
  const guard = new MemberAccessGuard(authorization);
  const executionContext = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  return { authorization, executionContext, guard };
}

describe('MemberAccessGuard', () => {
  it('requires an authenticated account and an explicit organization selector', async () => {
    const unauthenticated = createHarness({ headers: {} });
    await expect(
      unauthenticated.guard.canActivate(unauthenticated.executionContext),
    ).rejects.toThrow(UnauthorizedException);

    const noOrganization = createHarness({
      headers: {},
      authenticatedSession: { userAccountId },
    });
    await expect(
      noOrganization.guard.canActivate(noOrganization.executionContext),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('ignores client tenant context and resolves access from the selected organization', async () => {
    const request = {
      headers: {
        'x-tenant-id': 'client-controlled-value',
        'x-organization-id': organizationId,
      },
      authenticatedSession: { userAccountId },
    };
    const { authorization, executionContext, guard } = createHarness(request);

    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(authorization.resolveReadContext).toHaveBeenCalledWith(
      userAccountId,
      organizationId,
    );
    expect(request).toHaveProperty('memberReadContext', memberContext);
  });

  it('rejects malformed organization selectors before authorization lookup', async () => {
    const request = {
      headers: { 'x-organization-id': 'not-a-uuid' },
      authenticatedSession: { userAccountId },
    };
    const { authorization, executionContext, guard } = createHarness(request);

    await expect(
      guard.canActivate(executionContext),
    ).rejects.toThrow(UnauthorizedException);
    expect(authorization.resolveReadContext).not.toHaveBeenCalled();
  });
});
