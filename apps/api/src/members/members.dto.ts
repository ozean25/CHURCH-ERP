import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MembershipStatus } from '@prisma/client';

export const DEFAULT_MEMBER_PAGE_SIZE = 25;
export const MAX_MEMBER_PAGE_SIZE = 100;
const MAX_MEMBER_PAGE = 100_000;

export class ListMembersQueryDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MEMBER_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MEMBER_PAGE_SIZE)
  pageSize?: number;
}

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
/** Optional text: empty strings mean "not provided". */
const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

/** Letters, digits, spaces and common separators; up to 40 characters. */
const MEMBERSHIP_NUMBER_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ./_-]{0,39}$/u;
/** Calendar date only (YYYY-MM-DD); the time of joining is not recorded. */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** DEC-088: names, optional membership number and date joined only. */
export class CreateMemberDto {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  givenName!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  middleName?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  familyName?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @Matches(MEMBERSHIP_NUMBER_PATTERN, {
    message: 'membershipNumber may contain letters, digits, spaces and . / _ - (up to 40 characters).',
  })
  membershipNumber?: string | null;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'joinedOn must be a date in YYYY-MM-DD format.' })
  joinedOn?: string | null;
}

/**
 * A correction (CH-06 §7.2). Omitted fields are unchanged; `null` clears an
 * optional field. A reason is required and kept in membership history.
 */
export class CorrectMemberDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  givenName?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  middleName?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  familyName?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(trimToNull)
  @IsString()
  @Matches(MEMBERSHIP_NUMBER_PATTERN, {
    message: 'membershipNumber may contain letters, digits, spaces and . / _ - (up to 40 characters).',
  })
  membershipNumber?: string | null;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Matches(DATE_PATTERN, { message: 'joinedOn must be a date in YYYY-MM-DD format.' })
  joinedOn?: string | null;

  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}

/** Lifecycle statuses a Membership Secretary may set (DEC-089). */
export const MANAGEABLE_MEMBER_STATUSES = [
  MembershipStatus.ACTIVE,
  MembershipStatus.INACTIVE,
  MembershipStatus.TERMINATED,
] as const;

export class ChangeMemberStatusDto {
  @IsIn(MANAGEABLE_MEMBER_STATUSES)
  status!: (typeof MANAGEABLE_MEMBER_STATUSES)[number];

  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}
