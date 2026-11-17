import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VerificationEmailService } from './verification-email.service';

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  createTransport: createTransportMock,
}));

const email = 'person@example.test';
const token = 'verification-token-that-must-not-be-logged';
const smtpUrl = 'smtp://smtp-user:smtp-password@localhost:1025';

function createService(config: Record<string, string> = {}) {
  return new VerificationEmailService(
    new ConfigService({
      SMTP_URL: smtpUrl,
      EMAIL_FROM: 'Church ERP <noreply@example.test>',
      PUBLIC_APP_URL: 'http://localhost:3000',
      ...config,
    }),
  );
}

describe('VerificationEmailService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    createTransportMock.mockReset();
  });

  it('logs only safe SMTP diagnostics when delivery fails', async () => {
    const logger = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const sendMail = vi.fn().mockRejectedValue(
      Object.assign(new Error('SMTP failed for person@example.test'), {
        code: 'EAUTH',
        responseCode: 535,
        command: 'AUTH',
      }),
    );
    const close = vi.fn();
    createTransportMock.mockReturnValue({ sendMail, close });

    await expect(
      createService().sendVerification(email, token),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    const loggedMessage = logger.mock.calls
      .map(([message]) => String(message))
      .join('\n');
    expect(loggedMessage).toContain('"event":"auth.email.delivery_failed"');
    expect(loggedMessage).toContain('"errorCode":"EAUTH"');
    expect(loggedMessage).toContain('"responseCode":535');
    expect(loggedMessage).toContain('"command":"AUTH"');
    expect(loggedMessage).not.toContain(email);
    expect(loggedMessage).not.toContain(token);
    expect(loggedMessage).not.toContain('smtp-password');
    expect(close).toHaveBeenCalledOnce();
  });

  it('identifies missing email configuration without logging values', async () => {
    const logger = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    await expect(
      createService({ SMTP_URL: '' }).sendVerification(email, token),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(logger).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'auth.email.configuration_missing',
        operation: 'verify-email',
        missingConfiguration: ['SMTP_URL'],
      }),
    );
    expect(createTransportMock).not.toHaveBeenCalled();
  });
});
