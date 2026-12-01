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
import { CsrfGuard } from '../auth/csrf.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationContextRequest } from '../authorization/organization-context';
import { OrganizationContextGuard } from '../authorization/organization-context.guard';
import { PERMISSION } from '../authorization/permissions';
import { RequirePermissions } from '../authorization/require-permissions.decorator';
import { DuplicateReasonDto, DuplicateReviewQueryDto, NameCheckDto, ProposeMergeDto } from './duplicates.dto';
import { DuplicateReviewsService } from './duplicates.service';

const idPipe = new ParseUUIDPipe({ version: '4' });

/**
 * Duplicate review (DEC-120 to DEC-123). Secretaries decide; Administrators
 * and Auditors read. The database checks every decision again.
 */
@Controller('duplicate-reviews')
@UseGuards(SessionAuthGuard, OrganizationContextGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
export class DuplicateReviewsController {
  constructor(private readonly duplicates: DuplicateReviewsService) {}

  @Get()
  @RequirePermissions(PERMISSION.DUPLICATE_READ)
  list(@Req() request: OrganizationContextRequest, @Query() query: DuplicateReviewQueryDto) {
    return this.duplicates.list(request.organizationContext!, query);
  }

  /** Names travel in the body, not the URL, so they stay out of access logs. */
  @Post('name-check')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.MEMBER_CREATE)
  nameCheck(@Req() request: OrganizationContextRequest, @Body() body: NameCheckDto) {
    return this.duplicates.nameCheck(request.organizationContext!, body);
  }

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.DUPLICATE_RESOLVE)
  scan(@Req() request: OrganizationContextRequest) {
    return this.duplicates.scan(request.organizationContext!);
  }

  @Get(':reviewId')
  @RequirePermissions(PERMISSION.DUPLICATE_READ)
  get(@Req() request: OrganizationContextRequest, @Param('reviewId', idPipe) reviewId: string) {
    return this.duplicates.get(request.organizationContext!, reviewId);
  }

  @Post(':reviewId/not-same')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.DUPLICATE_RESOLVE)
  notSame(@Req() request: OrganizationContextRequest, @Param('reviewId', idPipe) reviewId: string, @Body() body: DuplicateReasonDto) {
    return this.duplicates.notSame(request.organizationContext!, reviewId, body.reason);
  }

  @Post(':reviewId/propose')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.DUPLICATE_RESOLVE)
  propose(@Req() request: OrganizationContextRequest, @Param('reviewId', idPipe) reviewId: string, @Body() body: ProposeMergeDto) {
    return this.duplicates.propose(request.organizationContext!, reviewId, body);
  }

  @Post(':reviewId/decline')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.DUPLICATE_RESOLVE)
  decline(@Req() request: OrganizationContextRequest, @Param('reviewId', idPipe) reviewId: string) {
    return this.duplicates.decline(request.organizationContext!, reviewId);
  }

  @Post(':reviewId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CsrfGuard)
  @RequirePermissions(PERMISSION.DUPLICATE_RESOLVE)
  approve(@Req() request: OrganizationContextRequest, @Param('reviewId', idPipe) reviewId: string) {
    return this.duplicates.approve(request.organizationContext!, reviewId);
  }
}
