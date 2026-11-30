import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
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
import { IsEnum, IsUUID } from 'class-validator';
import { OrganizationRole } from '@prisma/client';
import { AuthenticatedRequest, SessionAuthGuard } from '../auth/session-auth.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import {
  ORGANIZATION_PERMISSION,
  OrganizationAuthorizationService,
} from './organization-authorization.service';
import { TenantService } from './tenant.service';
import { AuthorizedTenantRequest, TenantGuard } from './tenant.guard';

export class CreateAssignmentDto {
  @IsUUID('4')
  targetAccountId!: string;

  @IsEnum(OrganizationRole)
  role!: OrganizationRole;
}

type TenantRequest = AuthenticatedRequest & {
  tenantId?: string;
  organizationId?: string;
};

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

  @UseGuards(SessionAuthGuard, TenantGuard)
  @Get('current/assignments')
  listAssignments(@Req() request: AuthorizedTenantRequest) {
    if (
      !(request.permissions ?? []).includes(
        ORGANIZATION_PERMISSION.ASSIGNMENT_READ,
      )
    ) {
      throw new ForbiddenException(
        'Organization assignment access is not authorized.',
      );
    }

    return this.tenantService.listAssignments(
      request.tenantId!,
      request.organizationId!,
      request.authenticatedSession!.userAccountId,
    );
  }

  @UseGuards(SessionAuthGuard, TenantGuard, CsrfGuard)
  @Post('current/assignments')
  @HttpCode(HttpStatus.CREATED)
  createAssignment(
    @Req() request: AuthorizedTenantRequest,
    @Body() body: CreateAssignmentDto,
  ) {
    if (
      !(request.permissions ?? []).includes(
        ORGANIZATION_PERMISSION.ASSIGNMENT_CREATE,
      )
    ) {
      throw new ForbiddenException(
        'Organization assignment access is not authorized.',
      );
    }

    return this.tenantService.createAssignment(
      request.tenantId!,
      request.organizationId!,
      request.authenticatedSession!.userAccountId,
      body.targetAccountId,
      body.role,
    );
  }

  @UseGuards(SessionAuthGuard, TenantGuard, CsrfGuard)
  @Delete('current/assignments/:assignmentId')
  revokeAssignment(
    @Req() request: AuthorizedTenantRequest,
    @Param('assignmentId', new ParseUUIDPipe({ version: '4' }))
    assignmentId: string,
  ) {
    if (
      !(request.permissions ?? []).includes(
        ORGANIZATION_PERMISSION.ASSIGNMENT_REVOKE,
      )
    ) {
      throw new ForbiddenException(
        'Organization assignment access is not authorized.',
      );
    }

    return this.tenantService.revokeAssignment(
      request.tenantId!,
      request.organizationId!,
      request.authenticatedSession!.userAccountId,
      assignmentId,
    );
  }
}
