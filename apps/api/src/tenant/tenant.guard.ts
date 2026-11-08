import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  OrganizationAuthorizationContext,
  OrganizationAuthorizationService,
} from './organization-authorization.service';
import { AuthenticatedRequest } from '../auth/session-auth.guard';
import { TenantRequestLike, TENANT_UUID_PATTERN } from './tenant-context';

export type AuthorizedTenantRequest = AuthenticatedRequest &
  TenantRequestLike &
  Partial<OrganizationAuthorizationContext>;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly authorization: OrganizationAuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthorizedTenantRequest>();
    const userAccountId = request.authenticatedSession?.userAccountId;
    const organizationId = request.headers['x-organization-id'];

    if (!userAccountId) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (
      typeof organizationId !== 'string' ||
      !TENANT_UUID_PATTERN.test(organizationId.trim())
    ) {
      throw new UnauthorizedException(
        'An authorized organization context is required.',
      );
    }

    const authorizedContext = await this.authorization.resolveContext(
      userAccountId,
      organizationId.trim(),
    );

    request.tenantId = authorizedContext.tenantId;
    request.organizationId = authorizedContext.organizationId;
    request.role = authorizedContext.role;
    request.permissions = authorizedContext.permissions;
    return true;
  }
}
