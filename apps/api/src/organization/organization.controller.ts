import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { OrganizationContextOnly, RequirePermissions } from '../authorization/require-permissions.decorator';
import { CreateOrganizationUnitDto, UpdateOrganizationProfileDto } from './organization.dto';
import { OrganizationService } from './organization.service';

/** The selected organization's profile, branches and congregations (DEC-112 to DEC-114). */
@Controller('organization')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class OrganizationController {
  constructor(private readonly organization: OrganizationService) {}

  /** Anyone in the organization; the service returns the name only to those without the profile permission. */
  @Get('profile')
  @OrganizationContextOnly()
  profile(@Req() request: OrganizationContextRequest) {
    return this.organization.profile(request.organizationContext!);
  }

  @Patch('profile')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_UPDATE)
  updateProfile(@Req() request: OrganizationContextRequest, @Body() body: UpdateOrganizationProfileDto) {
    return this.organization.updateProfile(request.organizationContext!, body);
  }

  @Get('units')
  @RequirePermissions(PERMISSION.ORGANIZATION_PROFILE_READ)
  units(@Req() request: OrganizationContextRequest) {
    return this.organization.units(request.organizationContext!);
  }

  @Post('units')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ORGANIZATION_UNIT_CREATE)
  createUnit(@Req() request: OrganizationContextRequest, @Body() body: CreateOrganizationUnitDto) {
    return this.organization.createUnit(request.organizationContext!, body);
  }
}
