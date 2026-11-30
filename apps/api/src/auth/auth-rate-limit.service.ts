import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';

export type RateLimitSubject = {
  value: string;
  limit: number;
};

const LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60;

@Injectable()
export class AuthRateLimitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async assertAllowed(
    action: string,
    subjects: RateLimitSubject[],
    windowSeconds: number,
  ): Promise<void> {
    if (
      !Number.isSafeInteger(windowSeconds) ||
      windowSeconds < 1 ||
      subjects.length === 0 ||
      subjects.some(
        ({ value, limit }) =>
          !value ||
          !Number.isSafeInteger(limit) ||
          limit < 1,
      )
    ) {
      throw new RangeError('Authentication rate-limit policy is invalid.');
    }

    const secret = this.getSecret();

    const buckets = subjects.map(({ value, limit }) => ({
      key: createHmac('sha256', secret)
        .update(`${action}:${value}`, 'utf8')
        .digest('hex'),
      limit,
    }));
    const counts = await this.prisma.$transaction(async (transaction) => {
      const requestCounts: number[] = [];

      for (const { key } of buckets) {
        const rows = await transaction.$queryRaw<
          Array<{ request_count: number }>
        >`
          INSERT INTO "auth_rate_limit_buckets"
            ("key", "window_started_at", "request_count", "expires_at")
          VALUES (
            ${key},
            NOW(),
            1,
            NOW() + make_interval(secs => ${windowSeconds * 2})
          )
          ON CONFLICT ("key") DO UPDATE
          SET
            "window_started_at" = CASE
              WHEN "auth_rate_limit_buckets"."window_started_at"
                <= NOW() - make_interval(secs => ${windowSeconds})
              THEN NOW()
              ELSE "auth_rate_limit_buckets"."window_started_at"
            END,
            "request_count" = CASE
              WHEN "auth_rate_limit_buckets"."window_started_at"
                <= NOW() - make_interval(secs => ${windowSeconds})
              THEN 1
              ELSE "auth_rate_limit_buckets"."request_count" + 1
            END,
            "expires_at" = NOW() + make_interval(secs => ${windowSeconds * 2})
          RETURNING "request_count"
        `;
        requestCounts.push(rows[0]?.request_count ?? 0);
      }

      await transaction.$executeRaw`
        WITH expired AS (
          SELECT "key"
          FROM "auth_rate_limit_buckets"
          WHERE "expires_at" <= NOW()
          ORDER BY "expires_at"
          LIMIT 100
        )
        DELETE FROM "auth_rate_limit_buckets" AS buckets
        USING expired
        WHERE buckets."key" = expired."key"
      `;

      return requestCounts;
    });

    if (counts.some((count, index) => count > buckets[index].limit)) {
      throw new HttpException(
        'Too many authentication requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async getLoginBackoffMilliseconds(email: string): Promise<number> {
    const failures = await this.getFailureCount(
      'login-failure',
      `email:${email}`,
      LOGIN_FAILURE_WINDOW_SECONDS,
    );
    if (failures < 1) {
      return 0;
    }
    return Math.min(2000, 100 * 2 ** Math.min(failures - 1, 5));
  }

  async recordLoginFailure(email: string): Promise<void> {
    // Capped: the count only drives a bounded backoff.
    await this.recordFailure('login-failure', `email:${email}`, LOGIN_FAILURE_WINDOW_SECONDS, 6);
  }

  async clearLoginFailures(email: string): Promise<void> {
    await this.clearFailures('login-failure', `email:${email}`);
  }

  /**
   * Refuses with 429 once `subject` has `limit` recorded failures in the
   * current window. Unlike assertAllowed, successful requests are not counted
   * (DEC-097: a congregation signing in on one network is never blocked).
   */
  async assertFailuresBelow(
    scope: string,
    subject: string,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    if ((await this.getFailureCount(scope, subject, windowSeconds)) >= limit) {
      throw new HttpException(
        'Too many authentication requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async getFailureCount(
    scope: string,
    subject: string,
    windowSeconds: number,
  ): Promise<number> {
    const key = this.getFailureKey(scope, subject);
    const rows = await this.prisma.$queryRaw<Array<{ request_count: number }>>`
      SELECT "request_count"
      FROM "auth_rate_limit_buckets"
      WHERE "key" = ${key}
        AND "expires_at" > NOW()
        AND "window_started_at" > NOW() - make_interval(secs => ${windowSeconds})
    `;
    return rows[0]?.request_count ?? 0;
  }

  async recordFailure(
    scope: string,
    subject: string,
    windowSeconds: number,
    cap = 1_000_000,
  ): Promise<void> {
    const key = this.getFailureKey(scope, subject);
    await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<Array<{ request_count: number }>>`
        INSERT INTO "auth_rate_limit_buckets"
          ("key", "window_started_at", "request_count", "expires_at")
        VALUES (
          ${key},
          NOW(),
          1,
          NOW() + make_interval(secs => ${windowSeconds * 2})
        )
        ON CONFLICT ("key") DO UPDATE
        SET
          "window_started_at" = CASE
            WHEN "auth_rate_limit_buckets"."window_started_at"
              <= NOW() - make_interval(secs => ${windowSeconds})
            THEN NOW()
            ELSE "auth_rate_limit_buckets"."window_started_at"
          END,
          "request_count" = CASE
            WHEN "auth_rate_limit_buckets"."window_started_at"
              <= NOW() - make_interval(secs => ${windowSeconds})
            THEN 1
            ELSE LEAST(${cap}, "auth_rate_limit_buckets"."request_count" + 1)
          END,
          "expires_at" = NOW() + make_interval(secs => ${windowSeconds * 2})
        RETURNING "request_count"
      `;
      await transaction.$executeRaw`
        WITH expired AS (
          SELECT "key"
          FROM "auth_rate_limit_buckets"
          WHERE "expires_at" <= NOW()
          ORDER BY "expires_at"
          LIMIT 100
        )
        DELETE FROM "auth_rate_limit_buckets" AS buckets
        USING expired
        WHERE buckets."key" = expired."key"
      `;
    });
  }

  async clearFailures(scope: string, subject: string): Promise<void> {
    const key = this.getFailureKey(scope, subject);
    await this.prisma.$executeRaw`
      DELETE FROM "auth_rate_limit_buckets"
      WHERE "key" = ${key}
    `;
  }

  /** Same derivation as before for login-failure:email:<email> buckets. */
  private getFailureKey(scope: string, subject: string): string {
    return createHmac('sha256', this.getSecret())
      .update(`${scope}:${subject}`, 'utf8')
      .digest('hex');
  }

  private getSecret(): string {
    const secret = this.config.get<string>('AUTH_RATE_LIMIT_SECRET');
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new ServiceUnavailableException(
        'Authentication is temporarily unavailable.',
      );
    }
    return secret;
  }
}
