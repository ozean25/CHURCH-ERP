import { describe, expect, it } from 'vitest';
import { describeDeliveryError } from './email-outbox.worker';

describe('describeDeliveryError', () => {
  it('keeps only the code, response code and SMTP command', () => {
    const error = Object.assign(new Error('550 5.1.1 <someone@example.test>: Recipient address rejected'), {
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT',
      response: '550 5.1.1 <someone@example.test>: Recipient address rejected',
    });
    expect(describeDeliveryError(error)).toBe('EENVELOPE 550 RCPT');
  });

  it('never repeats unexpected text', () => {
    expect(describeDeliveryError({ code: 'someone@example.test', command: 'someone@example.test', responseCode: '550' })).toBe('UNKNOWN');
    expect(describeDeliveryError(new Error('connect to someone@example.test failed'))).toBe('UNKNOWN');
    expect(describeDeliveryError(null)).toBe('UNKNOWN');
    expect(describeDeliveryError('text')).toBe('UNKNOWN');
  });
});
