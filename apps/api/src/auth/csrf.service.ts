import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

@Injectable()
export class CsrfService {
  constructor(private readonly config: ConfigService) {}

  assertConfigured(): void {
    this.getSecret();
  }

  createToken(sessionToken: string): string {
    return createHmac('sha256', this.getSecret())
      .update(sessionToken, 'utf8')
      .digest('base64url');
  }

  matches(sessionToken: string, suppliedToken: string): boolean {
    if (!/^[A-Za-z0-9_-]{43}$/.test(suppliedToken)) {
      return false;
    }

    const expected = Buffer.from(this.createToken(sessionToken), 'base64url');
    const supplied = Buffer.from(suppliedToken, 'base64url');
    return (
      expected.length === supplied.length &&
      timingSafeEqual(expected, supplied)
    );
  }

  private getSecret(): string {
    const secret = this.config.get<string>('CSRF_SECRET');
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new ServiceUnavailableException(
        'Authentication is temporarily unavailable.',
      );
    }
    return secret;
  }
}
