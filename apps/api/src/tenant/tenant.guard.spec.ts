import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationAuthorizationService } from './organization-authorization.service';
import { TenantGuard } from './tenant.guard';

describe('TenantGuard', () => {
  const context = {
    tenantId: '33333333-3333-4333-8333-333333333333',
    organizationId: '22222222-2222-4222-8222-222222222222',
    role: 'ORGANIZATION_ADMINISTRATOR',
    permissions: ['organization.read'],
  };

  function buildGuard(
    request: Record<string, unknown>,
    resolvedContext = context,
  ) {
    const authorization = {
      resolveContext: vi.fn().mockResolvedValue(resolvedContext),
    } as unknown as OrganizationAuthorizationService;
    const guard = new TenantGuard(authorization);
    const executionContext = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { authorization, executionContext, guard };
  }

  it('requires an authenticated account and an explicit organization selector', async () => {
    const unauthenticated = buildGuard({ headers: {} });
    await expect(
      unauthenticated.guard.canActivate(unauthenticated.executionContext),
    ).rejects.toThrow(UnauthorizedException);

    const noOrganization = buildGuard({
      headers: {},
      authenticatedSession: { userAccountId: '11111111-1111-4111-8111-111111111111' },
    });
    await expect(
      noOrganization.guard.canActivate(noOrganization.executionContext),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('does not treat client tenant identifiers as authorization context', async () => {
    const request = {
      headers: {
        'x-tenant-id': context.tenantId,
        'x-organization-id': 'not-a-uuid',
      },
      authenticatedSession: { userAccountId: '11111111-1111-4111-8111-111111111111' },
    };
    const { authorization, executionContext, guard } = buildGuard(request);

    await expect(guard.canActivate(executionContext)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(authorization.resolveContext).not.toHaveBeenCalled();
    expect(request).not.toHaveProperty('tenantId');
  });

  it('establishes tenant context only after confirming the organization assignment', async () => {
    const accountId = '11111111-1111-4111-8111-111111111111';
    const request = {
      headers: { 'x-organization-id': context.organizationId },
      authenticatedSession: { userAccountId: accountId },
      tenantId: 'client-controlled-value',
    };
    const { authorization, executionContext, guard } = buildGuard(request);

    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(authorization.resolveContext).toHaveBeenCalledWith(
      accountId,
      context.organizationId,
    );
    expect(request).toMatchObject({
      tenantId: context.tenantId,
      organizationId: context.organizationId,
      role: context.role,
      permissions: context.permissions,
    });
  });

  it('rejects organizations without an active authorized assignment', async () => {
    const authorization = {
      resolveContext: vi
        .fn()
        .mockRejectedValue(
          new ForbiddenException('Organization access is not authorized.'),
        ),
    } as unknown as OrganizationAuthorizationService;
    const guard = new TenantGuard(authorization);
    const executionContext = {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-organization-id': context.organizationId },
          authenticatedSession: {
            userAccountId: '11111111-1111-4111-8111-111111111111',
          },
        }),
      }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(executionContext)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
