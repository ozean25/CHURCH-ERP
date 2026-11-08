import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import {
  AuthenticatedRequest,
  SessionAuthGuard,
} from '../auth/session-auth.guard';
import { OrganizationAuthorizationService } from './organization-authorization.service';
import { TenantService } from './tenant.service';
import { TenantGuard } from './tenant.guard';

type TenantRequest = AuthenticatedRequest & {
  tenantId?: string;
  organizationId?: string;
};

@Controller('tenants')
export class TenantController {
  constructor(
    private readonly tenantService: TenantService,
    private readonly authorization: OrganizationAuthorizationService,
  ) {}

  @UseGuards(SessionAuthGuard)
  @Get('available-organizations')
  listAvailableOrganizations(@Req() request: AuthenticatedRequest) {
    return this.authorization.listAvailableOrganizations(
      request.authenticatedSession!.userAccountId,
    );
  }

  @UseGuards(SessionAuthGuard, TenantGuard)
  @Get('current')
  getTenant(@Req() request: TenantRequest) {
    return this.tenantService.getTenant(
      request.tenantId!,
      request.authenticatedSession!.userAccountId,
      request.organizationId!,
    );
  }

  @UseGuards(SessionAuthGuard, TenantGuard)
  @Get('current/organizations')
  listOrganizations(@Req() request: TenantRequest) {
    return this.tenantService.listOrganizations(
      request.tenantId!,
      request.authenticatedSession!.userAccountId,
    );
  }
}
