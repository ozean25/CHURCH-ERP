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
import { CancelEventDto, CreateEventDto, EventRangeQueryDto, UpdateEventDto } from './events.dto';
import { EventsService } from './events.service';

const idPipe = new ParseUUIDPipe({ version: '4' });

/**
 * Events (DEC-108 to DEC-111). Writes require the CSRF header. Write routes
 * declare `event.read`, because a ministry's own leaders may manage its
 * events whatever their role; the service checks `event.manage` or
 * leadership of the event's ministry, and the database checks again.
 */
@Controller('events')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @RequirePermissions(PERMISSION.EVENT_READ, PERMISSION.EVENT_READ_OWN)
  list(@Req() request: OrganizationContextRequest, @Query() query: EventRangeQueryDto) {
    return this.events.list(request.organizationContext!, query);
  }

  @Get(':eventId')
  @RequirePermissions(PERMISSION.EVENT_READ, PERMISSION.EVENT_READ_OWN)
  get(@Req() request: OrganizationContextRequest, @Param('eventId', idPipe) eventId: string) {
    return this.events.get(request.organizationContext!, eventId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.EVENT_READ)
  create(@Req() request: OrganizationContextRequest, @Body() body: CreateEventDto) {
    return this.events.create(request.organizationContext!, body);
  }

  @Patch(':eventId')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.EVENT_READ)
  update(
    @Req() request: OrganizationContextRequest,
    @Param('eventId', idPipe) eventId: string,
    @Body() body: UpdateEventDto,
  ) {
    return this.events.update(request.organizationContext!, eventId, body);
  }

  @Post(':eventId/publish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.EVENT_READ)
  publish(@Req() request: OrganizationContextRequest, @Param('eventId', idPipe) eventId: string) {
    return this.events.publish(request.organizationContext!, eventId);
  }

  @Post(':eventId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.EVENT_READ)
  cancel(
    @Req() request: OrganizationContextRequest,
    @Param('eventId', idPipe) eventId: string,
    @Body() body: CancelEventDto,
  ) {
    return this.events.cancel(request.organizationContext!, eventId, body);
  }

  @Post(':eventId/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.EVENT_READ)
  duplicate(@Req() request: OrganizationContextRequest, @Param('eventId', idPipe) eventId: string) {
    return this.events.duplicate(request.organizationContext!, eventId);
  }
}
