import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const trimOptional = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed === '' ? undefined : trimmed;
};

export class DuplicateReviewQueryDto {
  /** open: waiting for a decision (including proposed merges); decided: merged or not the same person. */
  @IsOptional()
  @IsIn(['open', 'decided'])
  state?: 'open' | 'decided';
}

/** DEC-121: the warning before a Secretary adds a member. */
export class NameCheckDto {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  givenName!: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @Length(1, 100)
  middleName?: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @Length(1, 100)
  familyName?: string;
}

export class DuplicateReasonDto {
  @Transform(trim)
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class ProposeMergeDto extends DuplicateReasonDto {
  @IsUUID('4')
  keepMembershipId!: string;
}
