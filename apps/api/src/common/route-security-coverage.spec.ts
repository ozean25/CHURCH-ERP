import 'reflect-metadata';
import { RequestMethod, Type } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { AttendanceController } from '../attendance/attendance.controller';
import { CsrfGuard } from '../auth/csrf.guard';
import { AnnouncementsController, InboxController } from '../communications/communications.controller';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { REQUIRED_PERMISSIONS_KEY } from '../authorization/require-permissions.decorator';
import { DashboardController } from '../dashboard/dashboard.controller';
import { DuplicateReviewsController } from '../duplicates/duplicates.controller';
import { EventsController } from '../events/events.controller';
import { MembersController } from '../members/members.controller';
import { MembershipRequestsController } from '../membership-requests/membership-requests.controller';
import { MembershipTransfersController } from '../membership-transfers/membership-transfers.controller';
import { MinistriesController } from '../ministries/ministries.controller';
import { OrganizationController } from '../organization/organization.controller';
import { TenantController } from '../tenant/tenant.controller';

// Session-authenticated business controllers. Unauthenticated auth endpoints
// (login, registration, recovery) are protected by origin checks instead and
// are intentionally excluded.
const SESSION_CONTROLLERS: Type[] = [
  AttendanceController,
  TenantController,
  MembersController,
  MembershipRequestsController,
  MembershipTransfersController,
  DashboardController,
  MinistriesController,
  EventsController,
  OrganizationController,
  AnnouncementsController,
  InboxController,
  DuplicateReviewsController,
];

const SAFE_METHODS = new Set<RequestMethod>([
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
]);

function routes(controller: Type) {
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
        declaresPermissions:
          Reflect.hasMetadata(REQUIRED_PERMISSIONS_KEY, handler) ||
          Reflect.hasMetadata(REQUIRED_PERMISSIONS_KEY, controller),
        isRoute: Reflect.hasMetadata(PATH_METADATA, handler),
        guards: [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ??
            []),
        ],
      };
    })
    .filter((route) => route.isRoute && route.method !== undefined);
}

function stateChangingRoutes(controller: Type) {
  return routes(controller).filter(
    (route) => !SAFE_METHODS.has(route.method!),
  );
}

describe('route security coverage', () => {
  it('protects every state-changing session route with the CSRF guard', () => {
    const routes = SESSION_CONTROLLERS.flatMap(stateChangingRoutes);
    expect(routes.length).toBeGreaterThan(0);

    const unprotected = routes
      .filter((route) => !route.guards.includes(CsrfGuard))
      .map((route) => route.name);
    expect(unprotected).toEqual([]);
  });

  it('declares permissions on every route behind the organization context guard', () => {
    const contextRoutes = SESSION_CONTROLLERS.flatMap(routes).filter((route) =>
      route.guards.includes(OrganizationContextGuard),
    );
    expect(contextRoutes.length).toBeGreaterThan(0);

    const undeclared = contextRoutes
      .filter((route) => !route.declaresPermissions)
      .map((route) => route.name);
    expect(undeclared).toEqual([]);
  });
});
