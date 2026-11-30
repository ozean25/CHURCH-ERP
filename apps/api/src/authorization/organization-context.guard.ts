import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TENANT_UUID_PATTERN } from '../tenant/tenant-context';
import {
  hasAnyPermission,
  OrganizationContextRequest,
} from './organization-context';
import { OrganizationContextService } from './organization-context.service';
import { Permission } from './permissions';
import { REQUIRED_PERMISSIONS_KEY } from './require-permissions.decorator';

export const ACTION_NOT_AUTHORIZED_MESSAGE = 'This action is not authorized.';

/**
 * Establishes the organization context from the `x-organization-id` selector
 * and the caller's verified assignment or member link, then enforces the
 * route's declared permissions. Must run after SessionAuthGuard.
 *
 * A route without a @RequirePermissions or @OrganizationContextOnly
 * declaration is denied, so a missing declaration cannot grant access.
 */
@Injectable()
export class OrganizationContextGuard implements CanActivate {
  private readonly logger = new Logger(OrganizationContextGuard.name);

  constructor(
    private readonly contexts: OrganizationContextService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(executionContext: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<
      Permission[] | undefined
    >(REQUIRED_PERMISSIONS_KEY, [
      executionContext.getHandler(),
      executionContext.getClass(),
    ]);
    if (!required) {
      this.logger.error(
        `Route ${executionContext.getClass().name}.${executionContext.getHandler().name} has no permission declaration; denying.`,
      );
      throw new ForbiddenException(ACTION_NOT_AUTHORIZED_MESSAGE);
    }

    const request = executionContext
      .switchToHttp()
      .getRequest<OrganizationContextRequest>();
    const userAccountId = request.authenticatedSession?.userAccountId;
    if (!userAccountId) {
      throw new UnauthorizedException('Authentication required.');
    }

    const selector = request.headers['x-organization-id'];
    if (typeof selector !== 'string' || !TENANT_UUID_PATTERN.test(selector.trim())) {
      throw new UnauthorizedException(
        'An authorized organization context is required.',
      );
    }

    const context = await this.contexts.resolve(userAccountId, selector.trim());
    if (required.length > 0 && !hasAnyPermission(context, required)) {
      throw new ForbiddenException(ACTION_NOT_AUTHORIZED_MESSAGE);
    }

    request.organizationContext = context;
    return true;
  }
}
