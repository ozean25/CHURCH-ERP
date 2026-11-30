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
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import {
  AttendanceRangeQueryDto,
  CorrectSessionDto,
  RecordSessionDto,
  UpdateSessionMembersDto,
} from './attendance.dto';
import { AttendanceService } from './attendance.service';

const sessionIdPipe = new ParseUUIDPipe({ version: '4' });

/** Attendance (DEC-091 to DEC-094). Writes require the CSRF header. */
@Controller('attendance')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('summary')
  @RequirePermissions(PERMISSION.ATTENDANCE_SUMMARY_READ)
  summary(@Req() request: OrganizationContextRequest, @Query() query: AttendanceRangeQueryDto) {
    return this.attendance.summary(request.organizationContext!, query);
  }

  @Get('sessions')
  @RequirePermissions(PERMISSION.ATTENDANCE_SUMMARY_READ)
  listSessions(@Req() request: OrganizationContextRequest, @Query() query: AttendanceRangeQueryDto) {
    return this.attendance.listSessions(request.organizationContext!, query);
  }

  @Get('sessions/:sessionId')
  @RequirePermissions(PERMISSION.ATTENDANCE_SUMMARY_READ)
  getSession(
    @Req() request: OrganizationContextRequest,
    @Param('sessionId', sessionIdPipe) sessionId: string,
  ) {
    return this.attendance.getSession(request.organizationContext!, sessionId);
  }

  @Post('sessions')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ATTENDANCE_RECORD)
  recordSession(@Req() request: OrganizationContextRequest, @Body() body: RecordSessionDto) {
    return this.attendance.recordSession(request.organizationContext!, body);
  }

  @Patch('sessions/:sessionId')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ATTENDANCE_UPDATE)
  correctSession(
    @Req() request: OrganizationContextRequest,
    @Param('sessionId', sessionIdPipe) sessionId: string,
    @Body() body: CorrectSessionDto,
  ) {
    return this.attendance.correctSession(request.organizationContext!, sessionId, body);
  }

  @Put('sessions/:sessionId/members')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.ATTENDANCE_MEMBER_MARK)
  updateMembers(
    @Req() request: OrganizationContextRequest,
    @Param('sessionId', sessionIdPipe) sessionId: string,
    @Body() body: UpdateSessionMembersDto,
  ) {
    return this.attendance.updateMembers(request.organizationContext!, sessionId, body);
  }
}
