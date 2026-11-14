import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { MembershipTransferStatus, TransferApprovalDecision } from '@prisma/client';

export const DEFAULT_TRANSFER_PAGE_SIZE = 25;
export const MAX_TRANSFER_PAGE_SIZE = 100;
const MAX_TRANSFER_PAGE = 100_000;

export class CreateMembershipTransferDto {
  @IsUUID('4')
  membershipId!: string;

  @IsUUID('4')
  targetOrganizationId!: string;

  @IsOptional()
  @IsBoolean()
  memberAuthorized?: boolean;
}

export class ReviewMembershipTransferDto {
  @IsEnum(TransferApprovalDecision)
  decision!: TransferApprovalDecision;
}

export class ListMembershipTransfersQueryDto {
  @IsOptional()
  @IsEnum(MembershipTransferStatus)
  status?: MembershipTransferStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_TRANSFER_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_TRANSFER_PAGE_SIZE)
  pageSize?: number;
}
