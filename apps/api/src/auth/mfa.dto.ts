import { IsString, MaxLength, MinLength, Matches } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from './password.service';

export class StartMfaEnrollmentDto {
  @IsString()
  @MinLength(15)
  @MaxLength(PASSWORD_MAX_LENGTH)
  currentPassword!: string;
}

export class CompleteMfaEnrollmentDto {
  @IsString()
  @MinLength(6)
  @MaxLength(40)
  code!: string;
}

export class CompleteMfaLoginDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  challengeToken!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(40)
  code!: string;
}

export class ManageMfaDto {
  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  currentPassword!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(40)
  code!: string;
}
