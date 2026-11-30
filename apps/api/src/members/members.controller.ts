import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import { ListMembersQueryDto } from './members.dto';
import { MembersService } from './members.service';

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
  constructor(private readonly members: MembersService) {}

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
    @Param('memberId', new ParseUUIDPipe({ version: '4' })) memberId: string,
  ) {
    return this.members.getMember(request.organizationContext!, memberId);
  }
}
