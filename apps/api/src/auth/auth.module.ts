import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService } from './audit.service';
import { AuthenticationService } from './authentication.service';
import { CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';
import { EmailChangeService } from './email-change.service';
import { MfaService } from './mfa.service';
import { PasswordService } from './password.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { RegistrationService } from './registration.service';
import { SessionAuthGuard } from './session-auth.guard';
import { SessionService } from './session.service';
import { VerificationEmailService } from './verification-email.service';

@Module({
  controllers: [AuthController],
  providers: [
    AuthRateLimitService,
    AuditService,
    AuthenticationService,
    CsrfGuard,
    CsrfService,
    EmailChangeService,
    MfaService,
    PasswordService,
    PasswordRecoveryService,
    RegistrationService,
    SessionAuthGuard,
    SessionService,
    VerificationEmailService,
  ],
  exports: [
    AuditService,
    AuthRateLimitService,
    CsrfGuard,
    CsrfService,
    PasswordService,
    RegistrationService,
    SessionAuthGuard,
    SessionService,
  ],
})
export class AuthModule {}
