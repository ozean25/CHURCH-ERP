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
import { MemberAccessGuard } from './member-access.guard';
import { MemberReadRequest } from './member-read-context';
import { ListMembersQueryDto } from './members.dto';
import { MembersService } from './members.service';

@Controller('members')
@UseGuards(SessionAuthGuard, MemberAccessGuard)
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
    @Req() request: MemberReadRequest,
    @Query() query: ListMembersQueryDto,
  ) {
    return this.members.listMembers(request.memberReadContext!, query);
  }

  @Get(':memberId')
  getMember(
    @Req() request: MemberReadRequest,
    @Param('memberId', new ParseUUIDPipe({ version: '4' })) memberId: string,
  ) {
    return this.members.getMember(request.memberReadContext!, memberId);
  }
}
