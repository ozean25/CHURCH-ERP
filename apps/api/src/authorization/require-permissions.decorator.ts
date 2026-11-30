import { SetMetadata } from '@nestjs/common';
import { Permission } from './permissions';

export const REQUIRED_PERMISSIONS_KEY = 'church-erp:required-permissions';

/**
 * Declares the permissions that authorize a route guarded by
 * OrganizationContextGuard. The caller needs at least one of them; services
 * still apply record- and state-level checks.
 */
export const RequirePermissions = (
  first: Permission,
  ...rest: Permission[]
) => SetMetadata(REQUIRED_PERMISSIONS_KEY, [first, ...rest]);

/**
 * Declares a route that needs only a verified organization context (any
 * role that grants at least one permission), such as describing the caller's
 * own context. Routes without either declaration are denied.
 */
export const OrganizationContextOnly = () =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, []);
