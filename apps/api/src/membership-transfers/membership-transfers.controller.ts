import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthenticatedRequest, SessionAuthGuard } from '../auth/session-auth.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { MemberAccessGuard } from '../members/member-access.guard';
import { MemberReadRequest } from '../members/member-read-context';
import {
  CreateMembershipTransferDto,
  ListMembershipTransfersQueryDto,
  ReviewMembershipTransferDto,
} from './membership-transfers.dto';
import { MembershipTransfersService } from './membership-transfers.service';

type MembershipTransferRequest = MemberReadRequest & AuthenticatedRequest;

@Controller('membership-transfers')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@UseGuards(SessionAuthGuard, MemberAccessGuard)
export class MembershipTransfersController {
  constructor(private readonly transfers: MembershipTransfersService) {}

  @Get('organizations')
  listOrganizations(@Req() request: MembershipTransferRequest) {
    return this.transfers.listOrganizations(request.memberReadContext!);
  }

  @Get()
  listTransfers(
    @Req() request: MembershipTransferRequest,
    @Query() query: ListMembershipTransfersQueryDto,
  ) {
    return this.transfers.listTransfers(request.memberReadContext!, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  createTransfer(
    @Req() request: MembershipTransferRequest,
    @Body() body: CreateMembershipTransferDto,
  ) {
    return this.transfers.createTransfer(request.memberReadContext!, body);
  }

  @Get(':transferId')
  getTransfer(
    @Req() request: MembershipTransferRequest,
    @Param('transferId', new ParseUUIDPipe({ version: '4' })) transferId: string,
  ) {
    return this.transfers.getTransfer(request.memberReadContext!, transferId);
  }

  @Post(':transferId/review')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  reviewTransfer(
    @Req() request: MembershipTransferRequest,
    @Param('transferId', new ParseUUIDPipe({ version: '4' })) transferId: string,
    @Body() body: ReviewMembershipTransferDto,
  ) {
    return this.transfers.reviewTransfer(
      request.memberReadContext!,
      transferId,
      body.decision,
    );
  }
}
