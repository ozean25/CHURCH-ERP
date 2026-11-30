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
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import {
  CreateMembershipRequestDto,
  ListMembershipRequestsQueryDto,
  ListRequestableOrganizationsQueryDto,
} from './membership-requests.dto';
import { MembershipRequestsService } from './membership-requests.service';

type MembershipRequest = OrganizationContextRequest;

@Controller('membership-requests')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class MembershipRequestsController {
  constructor(private readonly requests: MembershipRequestsService) {}

  @Get('organizations')
  @UseGuards(SessionAuthGuard)
  listRequestableOrganizations(
    @Query() query: ListRequestableOrganizationsQueryDto,
  ) {
    return this.requests.listRequestableOrganizations(query);
  }

  @Get('mine')
  @UseGuards(SessionAuthGuard)
  listMyRequests(
    @Req() request: AuthenticatedRequest,
    @Query() query: ListMembershipRequestsQueryDto,
  ) {
    return this.requests.listMyRequests(
      request.authenticatedSession!.userAccountId,
      query,
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  createRequest(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateMembershipRequestDto,
  ) {
    return this.requests.createRequest(
      request.authenticatedSession!.userAccountId,
      body,
    );
  }

  @Get('mine/:requestId')
  @UseGuards(SessionAuthGuard)
  getMyRequest(
    @Req() request: AuthenticatedRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.requests.getMyRequest(
      request.authenticatedSession!.userAccountId,
      requestId,
    );
  }

  @Get()
  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_READ)
  listRequests(
    @Req() request: MembershipRequest,
    @Query() query: ListMembershipRequestsQueryDto,
  ) {
    return this.requests.listRequests(request.organizationContext!, query);
  }

  @Get(':requestId')
  @UseGuards(SessionAuthGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_READ)
  getRequest(
    @Req() request: MembershipRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.requests.getRequest(request.organizationContext!, requestId);
  }

  @Post(':requestId/verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_VERIFY)
  verifyRequest(
    @Req() request: MembershipRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.requests.verifyRequest(request.organizationContext!, requestId);
  }

  @Post(':requestId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_APPROVE)
  approveRequest(
    @Req() request: MembershipRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.requests.approveRequest(request.organizationContext!, requestId);
  }

  @Post(':requestId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard, OrganizationContextGuard)
  @RequirePermissions(PERMISSION.MEMBERSHIP_REQUEST_REJECT)
  rejectRequest(
    @Req() request: MembershipRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.requests.rejectRequest(request.organizationContext!, requestId);
  }
}
