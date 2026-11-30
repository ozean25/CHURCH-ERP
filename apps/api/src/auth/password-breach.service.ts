import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';

export const PASSWORD_BREACHED_CODE = 'PASSWORD_BREACHED';
export const PASSWORD_BREACHED_MESSAGE =
  'This password has appeared in a data breach, so it is easy for others to guess. Choose a different password.';

const RANGE_API = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MILLISECONDS = 3000;

/**
 * DEC-098: refuses passwords known from data breaches, using the Pwned
 * Passwords range API with k-anonymity — only the first five characters of
 * the SHA-1 digest are sent, and responses are padded so their size reveals
 * nothing. If the service cannot be reached the password is accepted (and
 * the failure logged), so registration never depends on a third party.
 * Set PASSWORD_BREACH_CHECK=disabled to turn the check off (for example in
 * isolated test environments).
 */
@Injectable()
export class PasswordBreachService {
  private readonly logger = new Logger(PasswordBreachService.name);

  constructor(private readonly config: ConfigService) {}

  async assertNotBreached(password: string): Promise<void> {
    if (await this.isBreached(password)) {
      throw new BadRequestException({
        statusCode: 400,
        code: PASSWORD_BREACHED_CODE,
        message: PASSWORD_BREACHED_MESSAGE,
      });
    }
  }

  async isBreached(password: string): Promise<boolean> {
    if (this.config.get<string>('PASSWORD_BREACH_CHECK') === 'disabled') {
      return false;
    }
    const digest = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const prefix = digest.slice(0, 5);
    const suffix = digest.slice(5);
    try {
      const response = await fetch(`${RANGE_API}${prefix}`, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'church-erp-password-check' },
        signal: AbortSignal.timeout(TIMEOUT_MILLISECONDS),
      });
      if (!response.ok) {
        throw new Error(`Unexpected status ${response.status}`);
      }
      const body = await response.text();
      return body.split('\n').some((line) => {
        const [candidate, count] = line.trim().split(':');
        // Padding entries have a count of 0.
        return candidate === suffix && Number(count) > 0;
      });
    } catch (error) {
      this.logger.warn(
        JSON.stringify({
          event: 'auth.password_breach_check.unavailable',
          errorType: error instanceof Error ? error.name : 'UnknownException',
        }),
      );
      return false;
    }
  }
}
