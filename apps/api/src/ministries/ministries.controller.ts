import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import {
  AddLeaderDto,
  AddParticipantDto,
  CandidateQueryDto,
  CreateMinistryDto,
  ListMinistriesQueryDto,
  UpdateMinistryDto,
} from './ministries.dto';
import { MinistriesService } from './ministries.service';

const idPipe = new ParseUUIDPipe({ version: '4' });

/**
 * Ministries (DEC-102 to DEC-104). Writes require the CSRF header. Routes for
 * participants declare `ministry.read`, because a ministry's own leaders may
 * use them whatever their role; the service checks the participant
 * permission or leadership of that ministry, and the database checks again.
 */
@Controller('ministries')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class MinistriesController {
  constructor(private readonly ministries: MinistriesService) {}

  @Get()
  @RequirePermissions(PERMISSION.MINISTRY_READ, PERMISSION.MINISTRY_READ_OWN)
  list(@Req() request: OrganizationContextRequest, @Query() query: ListMinistriesQueryDto) {
    return this.ministries.list(request.organizationContext!, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_MANAGE)
  create(@Req() request: OrganizationContextRequest, @Body() body: CreateMinistryDto) {
    return this.ministries.create(request.organizationContext!, body);
  }

  @Get(':ministryId')
  @RequirePermissions(PERMISSION.MINISTRY_READ, PERMISSION.MINISTRY_READ_OWN)
  get(@Req() request: OrganizationContextRequest, @Param('ministryId', idPipe) ministryId: string) {
    return this.ministries.get(request.organizationContext!, ministryId);
  }

  @Patch(':ministryId')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_MANAGE)
  update(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Body() body: UpdateMinistryDto,
  ) {
    return this.ministries.update(request.organizationContext!, ministryId, body);
  }

  @Post(':ministryId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_MANAGE)
  archive(@Req() request: OrganizationContextRequest, @Param('ministryId', idPipe) ministryId: string) {
    return this.ministries.archive(request.organizationContext!, ministryId);
  }

  @Post(':ministryId/leaders')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_MANAGE)
  addLeader(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Body() body: AddLeaderDto,
  ) {
    return this.ministries.addLeader(request.organizationContext!, ministryId, body);
  }

  @Post(':ministryId/leaders/:leaderId/remove')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_MANAGE)
  removeLeader(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Param('leaderId', idPipe) leaderId: string,
  ) {
    return this.ministries.removeLeader(request.organizationContext!, ministryId, leaderId);
  }

  @Get(':ministryId/participants')
  @RequirePermissions(PERMISSION.MINISTRY_READ)
  listParticipants(@Req() request: OrganizationContextRequest, @Param('ministryId', idPipe) ministryId: string) {
    return this.ministries.listParticipants(request.organizationContext!, ministryId);
  }

  @Get(':ministryId/candidates')
  @RequirePermissions(PERMISSION.MINISTRY_READ)
  candidates(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Query() query: CandidateQueryDto,
  ) {
    return this.ministries.candidates(request.organizationContext!, ministryId, query);
  }

  @Post(':ministryId/participants')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_READ)
  addParticipant(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Body() body: AddParticipantDto,
  ) {
    return this.ministries.addParticipant(request.organizationContext!, ministryId, body);
  }

  @Post(':ministryId/participants/:participantId/remove')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MINISTRY_READ)
  removeParticipant(
    @Req() request: OrganizationContextRequest,
    @Param('ministryId', idPipe) ministryId: string,
    @Param('participantId', idPipe) participantId: string,
  ) {
    return this.ministries.removeParticipant(request.organizationContext!, ministryId, participantId);
  }
}
