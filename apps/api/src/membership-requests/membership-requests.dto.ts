import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MembershipStatus, OrganizationType } from '@prisma/client';

export const DEFAULT_REQUEST_PAGE_SIZE = 25;
export const MAX_REQUEST_PAGE_SIZE = 50;
const MAX_REQUEST_PAGE = 100_000;

export const REVIEWABLE_REQUEST_STATUSES = [
  MembershipStatus.PENDING_VERIFICATION,
  MembershipStatus.PENDING_APPROVAL,
] as const;

export class ListRequestableOrganizationsQueryDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REQUEST_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REQUEST_PAGE_SIZE)
  pageSize?: number;
}

export class CreateMembershipRequestDto {
  @IsUUID('4')
  organizationId!: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  givenName?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  middleName?: string | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  familyName?: string | null;
}

export class ListMembershipRequestsQueryDto {
  @IsOptional()
  @IsIn(REVIEWABLE_REQUEST_STATUSES)
  status?: (typeof REVIEWABLE_REQUEST_STATUSES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REQUEST_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REQUEST_PAGE_SIZE)
  pageSize?: number;
}

export type RequestableOrganization = {
  id: string;
  name: string;
  type: OrganizationType;
};
