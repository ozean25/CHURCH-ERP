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
  Put,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard';
import { AuthenticatedRequest, SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import { AnnouncementsService } from './announcements.service';
import {
  CreateAnnouncementDto,
  EmailPreferencesDto,
  InboxQueryDto,
  UpdateAnnouncementDto,
  WithdrawAnnouncementDto,
} from './communications.dto';
import { InboxService } from './inbox.service';

const idPipe = new ParseUUIDPipe({ version: '4' });
const pipes = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });

/**
 * Announcements (DEC-116). Write routes declare `announcement.read`, because a
 * ministry's own leaders may write to it whatever their role; the service
 * checks `announcement.manage` or leadership, and the database checks again.
 */
@Controller('announcements')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(pipes)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ, PERMISSION.ANNOUNCEMENT_READ_OWN)
  list(@Req() request: OrganizationContextRequest) {
    return this.announcements.list(request.organizationContext!);
  }

  @Get(':announcementId')
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ, PERMISSION.ANNOUNCEMENT_READ_OWN)
  get(@Req() request: OrganizationContextRequest, @Param('announcementId', idPipe) id: string) {
    return this.announcements.get(request.organizationContext!, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ)
  create(@Req() request: OrganizationContextRequest, @Body() body: CreateAnnouncementDto) {
    return this.announcements.create(request.organizationContext!, body);
  }

  @Patch(':announcementId')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ)
  update(@Req() request: OrganizationContextRequest, @Param('announcementId', idPipe) id: string, @Body() body: UpdateAnnouncementDto) {
    return this.announcements.update(request.organizationContext!, id, body);
  }

  @Post(':announcementId/publish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ)
  publish(@Req() request: OrganizationContextRequest, @Param('announcementId', idPipe) id: string) {
    return this.announcements.publish(request.organizationContext!, id);
  }

  @Post(':announcementId/withdraw')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ANNOUNCEMENT_READ)
  withdraw(@Req() request: OrganizationContextRequest, @Param('announcementId', idPipe) id: string, @Body() body: WithdrawAnnouncementDto) {
    return this.announcements.withdraw(request.organizationContext!, id, body);
  }
}

/** The signed-in person's own notifications and email preferences (DEC-118, DEC-119). */
@Controller()
@UseGuards(SessionAuthGuard)
@UsePipes(pipes)
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get('notifications')
  list(@Req() request: AuthenticatedRequest, @Query() query: InboxQueryDto) {
    return this.inbox.list(request.authenticatedSession!.userAccountId, query);
  }

  @Get('notifications/unread-count')
  unreadCount(@Req() request: AuthenticatedRequest) {
    return this.inbox.unreadCount(request.authenticatedSession!.userAccountId);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.inbox.markAllRead(request.authenticatedSession!.userAccountId);
  }

  @Post('notifications/:notificationId/read')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  markRead(@Req() request: AuthenticatedRequest, @Param('notificationId', idPipe) id: string) {
    return this.inbox.markRead(request.authenticatedSession!.userAccountId, id);
  }

  @Get('account/email-preferences')
  preferences(@Req() request: AuthenticatedRequest) {
    return this.inbox.preferences(request.authenticatedSession!.userAccountId);
  }

  @Put('account/email-preferences')
  @UseGuards(CsrfGuard)
  updatePreferences(@Req() request: AuthenticatedRequest, @Body() body: EmailPreferencesDto) {
    return this.inbox.updatePreferences(request.authenticatedSession!.userAccountId, body);
  }
}
