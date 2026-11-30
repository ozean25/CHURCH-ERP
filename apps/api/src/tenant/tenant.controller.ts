import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthenticatedRequest, SessionAuthGuard } from '../auth/session-auth.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { OrganizationContextService } from '../authorization/organization-context.service';
import { PERMISSION } from '../authorization/permissions';
import {
  OrganizationContextOnly,
  RequirePermissions,
} from '../authorization/require-permissions.decorator';
import { CreateOrganizationAssignmentDto } from './organization-assignments.dto';
import { OrganizationAssignmentsService } from './organization-assignments.service';
import { TenantService } from './tenant.service';

@Controller('tenants')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class TenantController {
  constructor(
    private readonly tenantService: TenantService,
    private readonly contexts: OrganizationContextService,
    private readonly assignments: OrganizationAssignmentsService,
  ) {}

  @UseGuards(SessionAuthGuard)
  @Get('available-organizations')
  listAvailableOrganizations(@Req() request: AuthenticatedRequest) {
    return this.contexts.listAvailableOrganizations(
      request.authenticatedSession!.userAccountId,
    );
  }

  /** The caller's verified role and permissions in the selected organization. */
  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @OrganizationContextOnly()
  @Get('current/context')
  getCurrentContext(@Req() request: OrganizationContextRequest) {
    return this.contexts.describe(request.organizationContext!);
  }

  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_READ)
  @Get('current')
  getTenant(@Req() request: OrganizationContextRequest) {
    const context = request.organizationContext!;
    return this.tenantService.getTenant(
      context.tenantId,
      context.userAccountId,
      context.organizationId,
    );
  }

  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_READ)
  @Get('current/organizations')
  listOrganizations(@Req() request: OrganizationContextRequest) {
    const context = request.organizationContext!;
    return this.tenantService.listOrganizations(
      context.tenantId,
      context.userAccountId,
    );
  }

  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_ASSIGNMENT_READ)
  @Get('current/assignments')
  listAssignments(@Req() request: OrganizationContextRequest) {
    return this.assignments.list(request.organizationContext!);
  }

  @UseGuards(SessionAuthGuard, OrganizationContextGuard, CsrfGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_ASSIGNMENT_CREATE)
  @Post('current/assignments')
  @HttpCode(HttpStatus.CREATED)
  createAssignment(
    @Req() request: OrganizationContextRequest,
    @Body() body: CreateOrganizationAssignmentDto,
  ) {
    return this.assignments.create(request.organizationContext!, body);
  }

  @UseGuards(SessionAuthGuard, OrganizationContextGuard, CsrfGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_ASSIGNMENT_REVOKE)
  @Delete('current/assignments/:assignmentId')
  revokeAssignment(
    @Req() request: OrganizationContextRequest,
    @Param('assignmentId', new ParseUUIDPipe({ version: '4' }))
    assignmentId: string,
  ) {
    return this.assignments.revoke(request.organizationContext!, assignmentId);
  }
}
