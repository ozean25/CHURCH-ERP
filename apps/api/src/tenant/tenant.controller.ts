import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { TenantService } from './tenant.service';
import { TenantGuard } from './tenant.guard';

type TenantRequest = Request & {
  tenantId?: string;
};

@Controller('tenants')
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  @UseGuards(TenantGuard)
  @Get(':tenantId')
  getTenant(@Req() request: TenantRequest) {
    return this.tenantService.getTenant(request.tenantId!);
  }

  @UseGuards(TenantGuard)
  @Get(':tenantId/organizations')
  listOrganizations(@Req() request: TenantRequest) {
    return this.tenantService.listOrganizations(request.tenantId!);
  }
}
