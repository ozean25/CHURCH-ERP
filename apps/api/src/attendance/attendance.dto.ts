import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_HEADCOUNT = 1_000_000;
/** Members marked in one request; larger gatherings are recorded in batches. */
export const MAX_MEMBERS_PER_REQUEST = 1_000;

/** DEC-091/DEC-094: a gathering at a local date and time with its totals. */
export class RecordSessionDto {
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  gatheringName!: string;

  @Matches(DATE_PATTERN, { message: 'occurredOn must be a date in YYYY-MM-DD format.' })
  occurredOn!: string;

  @Matches(TIME_PATTERN, { message: 'occurredTime must be a time in HH:MM format.' })
  occurredTime!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_HEADCOUNT)
  headcountTotal!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_HEADCOUNT)
  visitorCount!: number;

  /** Optional members present; requires attendance.member.mark. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MEMBERS_PER_REQUEST)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  membershipIds?: string[];
}

/** DEC-092 corrections: omitted fields are unchanged; a reason is required. */
export class CorrectSessionDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  gatheringName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(DATE_PATTERN, { message: 'occurredOn must be a date in YYYY-MM-DD format.' })
  occurredOn?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(TIME_PATTERN, { message: 'occurredTime must be a time in HH:MM format.' })
  occurredTime?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_HEADCOUNT)
  headcountTotal?: number;

  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_HEADCOUNT)
  visitorCount?: number;

  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}

/** Marking and unmarking members; removals need a reason. */
export class UpdateSessionMembersDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MEMBERS_PER_REQUEST)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  add?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_MEMBERS_PER_REQUEST)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  remove?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason?: string;
}

/** A local date range, inclusive; at most 366 days (summary periods, A2). */
export class AttendanceRangeQueryDto {
  @Matches(DATE_PATTERN, { message: 'from must be a date in YYYY-MM-DD format.' })
  from!: string;

  @Matches(DATE_PATTERN, { message: 'to must be a date in YYYY-MM-DD format.' })
  to!: string;
}
