import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateIf } from 'class-validator';
import { EventAudience } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const trimMultiline = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_MESSAGE = 'must be a date in YYYY-MM-DD format.';
const TIME_MESSAGE = 'must be a time in HH:MM format.';

/** DEC-109: local dates and times in the organization's time zone. */
export class CreateEventDto {
  @Transform(trim)
  @IsString()
  @Length(2, 150)
  title!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trimMultiline)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Length(1, 200)
  venue?: string | null;

  @Matches(DATE_PATTERN, { message: `startsOn ${DATE_MESSAGE}` })
  startsOn!: string;

  @Matches(TIME_PATTERN, { message: `startTime ${TIME_MESSAGE}` })
  startTime!: string;

  @Matches(DATE_PATTERN, { message: `endsOn ${DATE_MESSAGE}` })
  endsOn!: string;

  @Matches(TIME_PATTERN, { message: `endTime ${TIME_MESSAGE}` })
  endTime!: string;

  /** DEC-110: the whole church, or one ministry (ministryId required). */
  @IsEnum(EventAudience)
  audience!: EventAudience;

  @ValidateIf((dto: CreateEventDto) => dto.audience === EventAudience.MINISTRY)
  @IsUUID('4')
  ministryId?: string;
}

/** Changes to a draft or published event; at least one field (checked by the service). */
export class UpdateEventDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 150)
  title?: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trimMultiline)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Length(1, 200)
  venue?: string | null;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `startsOn ${DATE_MESSAGE}` })
  startsOn?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: `startTime ${TIME_MESSAGE}` })
  startTime?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: `endsOn ${DATE_MESSAGE}` })
  endsOn?: string;

  @IsOptional()
  @Matches(TIME_PATTERN, { message: `endTime ${TIME_MESSAGE}` })
  endTime?: string;
}

export class CancelEventDto {
  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class EventRangeQueryDto {
  @Matches(DATE_PATTERN, { message: `from ${DATE_MESSAGE}` })
  from!: string;

  @Matches(DATE_PATTERN, { message: `to ${DATE_MESSAGE}` })
  to!: string;
}
