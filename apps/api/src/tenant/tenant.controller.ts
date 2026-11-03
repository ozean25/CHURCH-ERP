import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { TenantGuard } from './tenant.guard';
import { TenantService } from './tenant.service';

@Controller('tenants')
@UseGuards(TenantGuard)
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  @Get()
  getTenants(
    @Query('organizationId') organizationId?: string,
    @Req() request?: Request & { organizationId?: string },
  ) {
    const effectiveOrgId = organizationId ?? request?.organizationId;
    return this.tenantService.listTenants(effectiveOrgId);
  }

  @Get(':tenantId')
  getTenant(
    @Param('tenantId') tenantId: string,
    @Req() request?: Request & { tenantId?: string },
  ) {
    if (request?.tenantId && request.tenantId !== tenantId) {
      return { error: 'Tenant context mismatch', requestedTenantId: tenantId, activeTenantId: request.tenantId };
    }

    return this.tenantService.getTenant(tenantId) ?? { error: 'Tenant not found', tenantId };
  }
}
