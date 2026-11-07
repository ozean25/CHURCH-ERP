import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { TenantGuard } from './tenant.guard';

describe('TenantGuard', () => {
  const guard = new TenantGuard();

  const buildContext = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    }) as unknown as ExecutionContext;

  it('rejects requests without a tenant context', () => {
    expect(() => guard.canActivate(buildContext({ headers: {} }))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects malformed tenant IDs', () => {
    expect(() =>
      guard.canActivate(buildContext({ headers: { 'x-tenant-id': 'not-a-uuid' } })),
    ).toThrow(UnauthorizedException);
  });

  it('accepts a valid tenant UUID', () => {
    const request: Record<string, unknown> = {
      headers: { 'x-tenant-id': '11111111-1111-4111-8111-111111111111' },
    };

    expect(guard.canActivate(buildContext(request))).toBe(true);
    expect(request.tenantId).toBe('11111111-1111-4111-8111-111111111111');
  });
});
