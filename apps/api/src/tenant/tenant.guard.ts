import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { TenantService } from './tenant.service';

export const TENANT_HEADER = 'x-tenant-id';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly tenantService: TenantService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { tenantId?: string; organizationId?: string }>();
    const tenantId = this.getTenantIdFromHeader(request.headers[TENANT_HEADER]);

    if (!tenantId) {
      throw new UnauthorizedException('Missing tenant context');
    }

    const tenant = await this.tenantService.getTenant(tenantId);

    if (!tenant || tenant.status !== 'active') {
      throw new ForbiddenException('Tenant access denied');
    }

    request.tenantId = tenant.id;
    request.organizationId = tenant.organizationId;

    return true;
  }

  private getTenantIdFromHeader(value: string | string[] | undefined): string | undefined {
    if (Array.isArray(value)) {
      return value[0];
    }

    return value;
  }
}
