import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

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

  private async sendAuthenticationLink(
    email: string,
    token: string,
    path: string,
    subject: string,
    instruction: string,
    expiryNotice: string,
    unavailableMessage: string,
  ): Promise<void> {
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

    let appOrigin: string;
    try {
      const parsed = new URL(publicAppUrl);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.origin !== publicAppUrl
      ) {
        throw new TypeError('Invalid public application origin.');
      }
      appOrigin = parsed.origin;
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

    const authenticationUrl = new URL(`/${path}`, appOrigin);
    authenticationUrl.searchParams.set('token', token);
    const transport = nodemailer.createTransport(smtpUrl);

    try {
      await transport.sendMail({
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
      });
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
