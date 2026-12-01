import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { AnnouncementAudience } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const trimMultiline = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** DEC-116: church, one ministry (ministryId required), or staff. */
export class CreateAnnouncementDto {
  @Transform(trim)
  @IsString()
  @Length(2, 150)
  title!: string;

  @Transform(trimMultiline)
  @IsString()
  @Length(1, 10000)
  body!: string;

  @IsEnum(AnnouncementAudience)
  audience!: AnnouncementAudience;

  @ValidateIf((dto: CreateAnnouncementDto) => dto.audience === AnnouncementAudience.MINISTRY)
  @IsUUID('4')
  ministryId?: string;

  /** DEC-117: also send by email when published. */
  @IsOptional()
  @IsBoolean()
  emailRequested?: boolean;
}

/** Drafts only; at least one field (checked by the service). */
export class UpdateAnnouncementDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 150)
  title?: string;

  @IsOptional()
  @Transform(trimMultiline)
  @IsString()
  @Length(1, 10000)
  body?: string;

  @IsOptional()
  @IsBoolean()
  emailRequested?: boolean;
}

export class WithdrawAnnouncementDto {
  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class InboxQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unreadOnly?: boolean;
}

export class EmailPreferencesDto {
  @IsOptional()
  @IsBoolean()
  announcementEmails?: boolean;

  @IsOptional()
  @IsBoolean()
  eventEmails?: boolean;
}
