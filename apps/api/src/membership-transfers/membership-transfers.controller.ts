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
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import {
  CreateMembershipTransferDto,
  ListMembershipTransfersQueryDto,
  ReviewMembershipTransferDto,
} from './membership-transfers.dto';
import { MembershipTransfersService } from './membership-transfers.service';

type MembershipTransferRequest = OrganizationContextRequest;

@Controller('membership-transfers')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
export class MembershipTransfersController {
  constructor(private readonly transfers: MembershipTransfersService) {}

  @Get('organizations')
  @RequirePermissions(
    PERMISSION.TRANSFER_INITIATE_OWN,
    PERMISSION.TRANSFER_INITIATE_ON_BEHALF,
  )
  listOrganizations(@Req() request: MembershipTransferRequest) {
    return this.transfers.listOrganizations(request.organizationContext!);
  }

  @Get()
  @RequirePermissions(PERMISSION.TRANSFER_READ, PERMISSION.TRANSFER_READ_OWN)
  listTransfers(
    @Req() request: MembershipTransferRequest,
    @Query() query: ListMembershipTransfersQueryDto,
  ) {
    return this.transfers.listTransfers(request.organizationContext!, query);
  }

  @Post()
  @RequirePermissions(
    PERMISSION.TRANSFER_INITIATE_OWN,
    PERMISSION.TRANSFER_INITIATE_ON_BEHALF,
  )
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CsrfGuard)
  createTransfer(
    @Req() request: MembershipTransferRequest,
    @Body() body: CreateMembershipTransferDto,
  ) {
    return this.transfers.createTransfer(request.organizationContext!, body);
  }

  @Get(':transferId')
  @RequirePermissions(PERMISSION.TRANSFER_READ, PERMISSION.TRANSFER_READ_OWN)
  getTransfer(
    @Req() request: MembershipTransferRequest,
    @Param('transferId', new ParseUUIDPipe({ version: '4' })) transferId: string,
  ) {
    return this.transfers.getTransfer(request.organizationContext!, transferId);
  }

  @Post(':transferId/review')
  @RequirePermissions(
    PERMISSION.TRANSFER_SOURCE_RELEASE,
    PERMISSION.TRANSFER_ACCEPT,
    PERMISSION.TRANSFER_REJECT,
  )
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  reviewTransfer(
    @Req() request: MembershipTransferRequest,
    @Param('transferId', new ParseUUIDPipe({ version: '4' })) transferId: string,
    @Body() body: ReviewMembershipTransferDto,
  ) {
    return this.transfers.reviewTransfer(
      request.organizationContext!,
      transferId,
      body.decision,
    );
  }
}
