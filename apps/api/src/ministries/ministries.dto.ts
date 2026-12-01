import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const trimMultiline = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lowerTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** DEC-104: Administrators and Pastors create ministries. */
export class CreateMinistryDto {
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trimMultiline)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}

/** Rename or describe; at least one field (checked by the service). */
export class UpdateMinistryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trimMultiline)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}

export class ListMinistriesQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeArchived?: boolean;
}

/** Leaders are named by the verified email of an account assigned in the organization (DEC-102). */
export class AddLeaderDto {
  @Transform(lowerTrim)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class AddParticipantDto {
  @IsUUID('4')
  membershipId!: string;
}

export class CandidateQueryDto {
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  q!: string;
}
