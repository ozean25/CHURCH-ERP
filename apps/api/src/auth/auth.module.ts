import { Module } from '@nestjs/common';
import { AccountSessionsService } from './account-sessions.service';
import { AuthController } from './auth.controller';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuditService } from './audit.service';
import { AuthenticationService } from './authentication.service';
import { CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';
import { EmailChangeService } from './email-change.service';
import { MfaManagementService } from './mfa-management.service';
import { MfaService } from './mfa.service';
import { PasswordBreachService } from './password-breach.service';
import { PasswordChangeService } from './password-change.service';
import { PasswordService } from './password.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { RegistrationService } from './registration.service';
import { SecurityNotificationService } from './security-notification.service';
import { SessionAuthGuard } from './session-auth.guard';
import { SessionService } from './session.service';
import { VerificationEmailService } from './verification-email.service';

@Module({
  controllers: [AuthController],
  providers: [
    AccountSessionsService,
    AuthRateLimitService,
    AuditService,
    AuthenticationService,
    CsrfGuard,
    CsrfService,
    EmailChangeService,
    MfaManagementService,
    MfaService,
    PasswordBreachService,
    PasswordChangeService,
    PasswordService,
    PasswordRecoveryService,
    RegistrationService,
    SecurityNotificationService,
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
