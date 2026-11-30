import 'reflect-metadata';
import { RequestMethod, Type } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { CsrfGuard } from '../auth/csrf.guard';
import { DashboardController } from '../dashboard/dashboard.controller';
import { MembersController } from '../members/members.controller';
import { MembershipRequestsController } from '../membership-requests/membership-requests.controller';
import { MembershipTransfersController } from '../membership-transfers/membership-transfers.controller';
import { TenantController } from '../tenant/tenant.controller';

// Session-authenticated business controllers. Unauthenticated auth endpoints
// (login, registration, recovery) are protected by origin checks instead and
// are intentionally excluded.
const SESSION_CONTROLLERS: Type[] = [
  TenantController,
  MembersController,
  MembershipRequestsController,
  MembershipTransfersController,
  DashboardController,
];

const SAFE_METHODS = new Set<RequestMethod>([
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
]);

function stateChangingRoutes(controller: Type) {
  const prototype = controller.prototype as Record<string, unknown>;
  const classGuards: unknown[] =
    Reflect.getMetadata(GUARDS_METADATA, controller) ?? [];

  return Object.getOwnPropertyNames(prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => {
      const handler = prototype[name] as object;
      return {
        name: `${controller.name}.${name}`,
        method: Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined,
        isRoute: Reflect.hasMetadata(PATH_METADATA, handler),
        guards: [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ??
            []),
        ],
      };
    })
    .filter(
      (route) =>
        route.isRoute &&
        route.method !== undefined &&
        !SAFE_METHODS.has(route.method),
    );
}

describe('CSRF route coverage', () => {
  it('protects every state-changing session route with the CSRF guard', () => {
    const routes = SESSION_CONTROLLERS.flatMap(stateChangingRoutes);
    expect(routes.length).toBeGreaterThan(0);

    const unprotected = routes
      .filter((route) => !route.guards.includes(CsrfGuard))
      .map((route) => route.name);
    expect(unprotected).toEqual([]);
  });
});
