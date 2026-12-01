import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : value;
const PHONE_PATTERN = /^\+?[0-9 ()-]{6,40}$/;

/** DEC-112: edited by Organization Administrators; at least one field (checked by the service). */
export class UpdateOrganizationProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @ValidateIf((_, value) => value !== null)
  @IsEmail()
  @MaxLength(254)
  contactEmail?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(trim)
  @ValidateIf((_, value) => value !== null)
  @Matches(PHONE_PATTERN, { message: 'contactPhone must be a phone number of 6 to 40 digits, spaces, brackets or dashes.' })
  contactPhone?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Length(1, 300)
  address?: string | null;

  @IsOptional()
  @IsString()
  @Length(3, 64)
  timezone?: string;
}

/** DEC-113: a branch or congregation of the selected church. */
export class CreateOrganizationUnitDto {
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsIn(['BRANCH', 'CONGREGATION'])
  type!: 'BRANCH' | 'CONGREGATION';

  /** Defaults to the church's time zone. */
  @IsOptional()
  @IsString()
  @Length(3, 64)
  timezone?: string;
}
