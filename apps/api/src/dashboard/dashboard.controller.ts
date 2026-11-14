import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AuthorizedTenantRequest, TenantGuard } from '../tenant/tenant.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(SessionAuthGuard, TenantGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  getSummary(@Req() request: AuthorizedTenantRequest) {
    return this.dashboard.getSummary(
      request.tenantId!,
      request.organizationId!,
      request.authenticatedSession!.userAccountId,
    );
  }
}
