import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, MaxLength } from 'class-validator';
import { OrganizationRole } from '@prisma/client';

export class CreateOrganizationAssignmentDto {
  /** Exact match on a verified account email (DEC-084). */
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsEnum(OrganizationRole)
  role!: OrganizationRole;
}
