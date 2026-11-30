import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OrganizationRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationContext } from './organization-context';
import { OrganizationContextGuard } from './organization-context.guard';
import { OrganizationContextService } from './organization-context.service';
import { Permission, PERMISSION } from './permissions';
import {
  OrganizationContextOnly,
  RequirePermissions,
} from './require-permissions.decorator';

const userAccountId = '11111111-1111-4111-8111-111111111111';
const organizationId = '22222222-2222-4222-8222-222222222222';

const resolvedContext: OrganizationContext = {
  userAccountId,
  tenantId: '33333333-3333-4333-8333-333333333333',
  organizationId,
  role: OrganizationRole.READ_ONLY_AUDITOR,
  personId: null,
  permissions: [PERMISSION.ORGANIZATION_READ, PERMISSION.MEMBER_READ],
};

class Routes {
  @RequirePermissions(PERMISSION.MEMBER_READ, PERMISSION.MEMBER_READ_OWN)
  readMembers() {}

  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_APPROVE)
  approve() {}

  @OrganizationContextOnly()
  describeContext() {}

  undeclared() {}
}

function run(
  handler: keyof Routes,
  request: Record<string, unknown>,
  resolve: () => Promise<OrganizationContext> = () =>
    Promise.resolve(resolvedContext),
) {
  const contexts = {
    resolve: vi.fn(resolve),
  } as unknown as OrganizationContextService;
  const guard = new OrganizationContextGuard(contexts, new Reflector());
  const executionContext = {
    getHandler: () => Routes.prototype[handler],
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { contexts, result: guard.canActivate(executionContext) };
}

const signedIn = (headers: Record<string, string> = { 'x-organization-id': organizationId }) => ({
  headers,
  authenticatedSession: { userAccountId },
});

describe('OrganizationContextGuard', () => {
  it('denies a route without a permission declaration before touching the database', async () => {
    const { contexts, result } = run('undeclared', signedIn());
    await expect(result).rejects.toThrow(ForbiddenException);
    expect(contexts.resolve).not.toHaveBeenCalled();
  });

  it('requires an authenticated session and a valid organization selector', async () => {
    await expect(
      run('readMembers', { headers: { 'x-organization-id': organizationId } }).result,
    ).rejects.toThrow(UnauthorizedException);

    const missing = run('readMembers', signedIn({}));
    await expect(missing.result).rejects.toThrow(UnauthorizedException);

    const malformed = run('readMembers', signedIn({ 'x-organization-id': 'not-a-uuid' }));
    await expect(malformed.result).rejects.toThrow(UnauthorizedException);
    expect(malformed.contexts.resolve).not.toHaveBeenCalled();
  });

  it('derives tenant context from the verified assignment, never client input', async () => {
    const request = {
      ...signedIn({
        'x-organization-id': ` ${organizationId} `,
        'x-tenant-id': '99999999-9999-4999-8999-999999999999',
      }),
      tenantId: 'client-controlled',
    };
    const { contexts, result } = run('readMembers', request);

    await expect(result).resolves.toBe(true);
    expect(contexts.resolve).toHaveBeenCalledWith(userAccountId, organizationId);
    expect(request).toMatchObject({ organizationContext: resolvedContext });
  });

  it('denies a resolved context lacking every declared permission', async () => {
    const request = signedIn();
    const { result } = run('approve', request);

    await expect(result).rejects.toThrow(ForbiddenException);
    expect(request).not.toHaveProperty('organizationContext');
  });

  it('accepts any one of several declared permissions', async () => {
    const memberContext: OrganizationContext = {
      ...resolvedContext,
      role: OrganizationRole.MEMBER,
      personId: '44444444-4444-4444-8444-444444444444',
      permissions: [PERMISSION.MEMBER_READ_OWN] as Permission[],
    };
    const { result } = run('readMembers', signedIn(), () =>
      Promise.resolve(memberContext),
    );
    await expect(result).resolves.toBe(true);
  });

  it('allows context-only routes for any resolved context', async () => {
    await expect(run('describeContext', signedIn()).result).resolves.toBe(true);
  });

  it('propagates resolver denials such as missing privileged MFA', async () => {
    const { result } = run('readMembers', signedIn(), () =>
      Promise.reject(new ForbiddenException('MFA required')),
    );
    await expect(result).rejects.toThrow('MFA required');
  });
});
