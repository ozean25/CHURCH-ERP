import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

type OutgoingMessage = { from: string; to: string; subject: string; text: string };

@Injectable()
export class VerificationEmailService {
  private readonly logger = new Logger(VerificationEmailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendVerification(email: string, token: string): Promise<void> {
    await this.sendAuthenticationLink(
      email,
      token,
      'verify-email',
      'Verify your Church ERP email',
      'Use the link below to verify your email and finish creating your account.',
      'This link expires in 30 minutes. If you did not request this, you can ignore this message.',
      'Email verification is temporarily unavailable.',
    );
  }

  async sendPasswordRecovery(email: string, token: string): Promise<void> {
    await this.sendAuthenticationLink(
      email,
      token,
      'reset-password',
      'Reset your Church ERP password',
      'Use the link below to choose a new password for your account.',
      'This link expires in 30 minutes. If you did not request a password reset, you can ignore this message.',
      'Password recovery is temporarily unavailable.',
    );
  }

  async sendEmailChangeVerification(email: string, token: string): Promise<void> {
    await this.sendAuthenticationLink(
      email,
      token,
      'verify-email-change',
      'Confirm your Church ERP email change',
      'Use the link below to verify this new email address for your account.',
      'This link expires in 30 minutes. If you did not request this change, you can ignore this message.',
      'Email change verification is temporarily unavailable.',
    );
  }

  /**
   * A notice about a change to the account (DEC-099). It carries no token;
   * it says what changed and what to do if it was not the account holder.
   */
  async sendSecurityNotice(
    email: string,
    subject: string,
    paragraphs: string[],
  ): Promise<void> {
    const operation = 'security-notice';
    const unavailableMessage = 'Security notices are temporarily unavailable.';
    const { smtpUrl, from, appOrigin } = this.resolveConfiguration(
      operation,
      unavailableMessage,
    );
    const recoverUrl = new URL('/forgot-password', appOrigin).toString();
    const securityUrl = new URL('/app/security', appOrigin).toString();
    await this.deliver(
      smtpUrl,
      {
        from,
        to: email,
        subject,
        text: [
          ...paragraphs.flatMap((paragraph) => [paragraph, '']),
          `If this was not you, reset your password now: ${recoverUrl}`,
          `Review your account security: ${securityUrl}`,
          '',
          'This is an automatic security message from Church ERP.',
        ].join('\n'),
      },
      operation,
      unavailableMessage,
    );
  }

  private async sendAuthenticationLink(
    email: string,
    token: string,
    path: string,
    subject: string,
    instruction: string,
    expiryNotice: string,
    unavailableMessage: string,
  ): Promise<void> {
    const { smtpUrl, from, appOrigin } = this.resolveConfiguration(
      path,
      unavailableMessage,
    );
    const authenticationUrl = new URL(`/${path}`, appOrigin);
    authenticationUrl.searchParams.set('token', token);
    await this.deliver(
      smtpUrl,
      {
        from,
        to: email,
        subject,
        text: [
          instruction,
          '',
          authenticationUrl.toString(),
          '',
          expiryNotice,
        ].join('\n'),
      },
      path,
      unavailableMessage,
    );
  }

  private resolveConfiguration(
    path: string,
    unavailableMessage: string,
  ): { smtpUrl: string; from: string; appOrigin: string } {
    const smtpUrl = this.config.get<string>('SMTP_URL');
    const from = this.config.get<string>('EMAIL_FROM');
    const publicAppUrl = this.config.get<string>('PUBLIC_APP_URL');

    const missingConfiguration = [
      !smtpUrl ? 'SMTP_URL' : null,
      !from ? 'EMAIL_FROM' : null,
      !publicAppUrl ? 'PUBLIC_APP_URL' : null,
    ].filter((key): key is string => key !== null);
    if (!smtpUrl || !from || !publicAppUrl) {
      this.logger.error(
        JSON.stringify({
          event: 'auth.email.configuration_missing',
          operation: path,
          missingConfiguration,
        }),
      );
      throw new ServiceUnavailableException(unavailableMessage);
    }

    try {
      const parsed = new URL(publicAppUrl);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.origin !== publicAppUrl
      ) {
        throw new TypeError('Invalid public application origin.');
      }
      return { smtpUrl, from, appOrigin: parsed.origin };
    } catch {
      this.logger.error(
        JSON.stringify({
          event: 'auth.email.configuration_invalid',
          operation: path,
          setting: 'PUBLIC_APP_URL',
        }),
      );
      throw new ServiceUnavailableException(unavailableMessage);
    }
  }

  private async deliver(
    smtpUrl: string,
    message: OutgoingMessage,
    path: string,
    unavailableMessage: string,
  ): Promise<void> {
    const transport = nodemailer.createTransport(smtpUrl);
    try {
      await transport.sendMail(message);
    } catch (error) {
      const errorCode =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof error.code === 'string' &&
        /^[A-Za-z0-9_]{1,32}$/.test(error.code)
          ? error.code.toUpperCase()
          : 'UNKNOWN';
      const responseCode =
        typeof error === 'object' &&
        error !== null &&
        'responseCode' in error &&
        typeof error.responseCode === 'number' &&
        Number.isInteger(error.responseCode)
          ? error.responseCode
          : undefined;
      const command =
        typeof error === 'object' &&
        error !== null &&
        'command' in error &&
        typeof error.command === 'string' &&
        ['CONN', 'AUTH', 'MAIL', 'RCPT', 'DATA'].includes(error.command)
          ? error.command
          : undefined;
      this.logger.error(
        JSON.stringify({
          event: 'auth.email.delivery_failed',
          operation: path,
          errorType: error instanceof Error ? error.name : 'UnknownException',
          errorCode,
          ...(responseCode === undefined ? {} : { responseCode }),
          ...(command === undefined ? {} : { command }),
        }),
      );
      throw new ServiceUnavailableException(unavailableMessage);
    } finally {
      transport.close();
    }
  }
}
