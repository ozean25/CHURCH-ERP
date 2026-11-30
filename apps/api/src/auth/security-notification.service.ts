import { Injectable, Logger } from '@nestjs/common';
import { VerificationEmailService } from './verification-email.service';

export type SecurityNoticeKind =
  | 'password-changed'
  | 'password-reset'
  | 'email-changed'
  | 'mfa-enabled'
  | 'mfa-disabled'
  | 'recovery-codes-regenerated';

const NOTICES: Record<SecurityNoticeKind, { subject: string; paragraphs: (detail?: string) => string[] }> = {
  'password-changed': {
    subject: 'Your Church ERP password was changed',
    paragraphs: () => [
      'The password for your Church ERP account was just changed. Your other signed-in devices were signed out.',
    ],
  },
  'password-reset': {
    subject: 'Your Church ERP password was reset',
    paragraphs: () => [
      'The password for your Church ERP account was reset using a recovery link. Every signed-in device was signed out.',
    ],
  },
  'email-changed': {
    subject: 'Your Church ERP sign-in email was changed',
    paragraphs: (newEmail) => [
      `The email address used to sign in to your Church ERP account was changed to ${newEmail ?? 'a new address'}. This address will no longer receive messages about the account.`,
    ],
  },
  'mfa-enabled': {
    subject: 'Two-step verification is on for your Church ERP account',
    paragraphs: () => [
      'Two-step verification was turned on. Signing in now needs your password and a code from your authenticator app.',
    ],
  },
  'mfa-disabled': {
    subject: 'Two-step verification was turned off for your Church ERP account',
    paragraphs: () => [
      'Two-step verification was turned off. Signing in now needs only your password.',
    ],
  },
  'recovery-codes-regenerated': {
    subject: 'New recovery codes for your Church ERP account',
    paragraphs: () => [
      'New two-step verification recovery codes were created. The previous codes no longer work.',
    ],
  },
};

/**
 * Security notices (DEC-099). Sent after the change is committed; a delivery
 * failure is logged and never undoes or fails the change itself.
 */
@Injectable()
export class SecurityNotificationService {
  private readonly logger = new Logger(SecurityNotificationService.name);

  constructor(private readonly email: VerificationEmailService) {}

  async notify(email: string, kind: SecurityNoticeKind, detail?: string): Promise<void> {
    const notice = NOTICES[kind];
    try {
      await this.email.sendSecurityNotice(email, notice.subject, notice.paragraphs(detail));
    } catch (error) {
      this.logger.warn(
        JSON.stringify({
          event: 'auth.security_notice.not_sent',
          kind,
          errorType: error instanceof Error ? error.name : 'UnknownException',
        }),
      );
    }
  }
}
