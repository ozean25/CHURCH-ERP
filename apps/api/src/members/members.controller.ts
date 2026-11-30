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
import { MemberRecordsService } from './member-records.service';
import {
  ChangeMemberStatusDto,
  CorrectMemberDto,
  CreateMemberDto,
  ListMembersQueryDto,
} from './members.dto';
import { MembersService } from './members.service';

const memberIdPipe = new ParseUUIDPipe({ version: '4' });

@Controller('members')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@RequirePermissions(PERMISSION.MEMBER_READ, PERMISSION.MEMBER_READ_OWN)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class MembersController {
  constructor(
    private readonly members: MembersService,
    private readonly records: MemberRecordsService,
  ) {}

  @Get()
  listMembers(
    @Req() request: OrganizationContextRequest,
    @Query() query: ListMembersQueryDto,
  ) {
    return this.members.listMembers(request.organizationContext!, query);
  }

  @Get(':memberId')
  getMember(
    @Req() request: OrganizationContextRequest,
    @Param('memberId', memberIdPipe) memberId: string,
  ) {
    return this.members.getMember(request.organizationContext!, memberId);
  }

  /** DEC-087: a staff-added member starts PENDING_APPROVAL. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MEMBER_CREATE)
  createMember(
    @Req() request: OrganizationContextRequest,
    @Body() body: CreateMemberDto,
  ) {
    return this.records.create(request.organizationContext!, body);
  }

  @Patch(':memberId')
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MEMBER_UPDATE)
  correctMember(
    @Req() request: OrganizationContextRequest,
    @Param('memberId', memberIdPipe) memberId: string,
    @Body() body: CorrectMemberDto,
  ) {
    return this.records.correct(request.organizationContext!, memberId, body);
  }

  @Post(':memberId/status')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_STATUS_MANAGE)
  changeMemberStatus(
    @Req() request: OrganizationContextRequest,
    @Param('memberId', memberIdPipe) memberId: string,
    @Body() body: ChangeMemberStatusDto,
  ) {
    return this.records.changeStatus(request.organizationContext!, memberId, body);
  }

  @Get(':memberId/history')
  @RequirePermissions(PERMISSION.MEMBERSHIP_HISTORY_READ)
  memberHistory(
    @Req() request: OrganizationContextRequest,
    @Param('memberId', memberIdPipe) memberId: string,
  ) {
    return this.records.history(request.organizationContext!, memberId);
  }
}
