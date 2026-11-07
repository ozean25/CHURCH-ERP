import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { getTenantIdFromRequest, TenantRequestLike } from './tenant-context';

@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<TenantRequestLike & { tenantId?: string }>();
    const tenantId = getTenantIdFromRequest(request);

    if (!tenantId) {
      throw new UnauthorizedException(
        'Tenant context is required for this request.',
      );
    }

    request.tenantId = tenantId;
    return true;
  }
}
