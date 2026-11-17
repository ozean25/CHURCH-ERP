import {
  Controller,
  ForbiddenException,
  Get,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import {
  ORGANIZATION_PERMISSION,
} from '../tenant/organization-authorization.service';
import { AuthorizedTenantRequest, TenantGuard } from '../tenant/tenant.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(SessionAuthGuard, TenantGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  getSummary(@Req() request: AuthorizedTenantRequest) {
    if (!(request.permissions ?? []).includes(ORGANIZATION_PERMISSION.READ)) {
      throw new ForbiddenException(
        'Organization dashboard access is not authorized.',
      );
    }

    return this.dashboard.getSummary(
      request.tenantId!,
      request.organizationId!,
      request.authenticatedSession!.userAccountId,
    );
  }
}
