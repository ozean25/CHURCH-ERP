import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import {
  AuthenticatedRequest,
  getCookieValue,
  SESSION_COOKIE_NAME,
} from './session-auth.guard';
import { CsrfService } from './csrf.service';

export const CSRF_COOKIE_NAME = 'church_erp_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly csrf: CsrfService,
    private readonly config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    const sessionToken = getCookieValue(
      request.headers.cookie,
      SESSION_COOKIE_NAME,
    );
    const csrfCookie = getCookieValue(
      request.headers.cookie,
      CSRF_COOKIE_NAME,
    );
    const csrfHeader = request.header(CSRF_HEADER_NAME);
    const origin = request.header('origin');
    const configuredOrigins = (this.config.get<string>('CORS_ORIGINS') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    if (
      !sessionToken ||
      !csrfCookie ||
      !csrfHeader ||
      !origin ||
      !configuredOrigins.includes(origin) ||
      !this.safeEqual(csrfCookie, csrfHeader) ||
      !this.csrf.matches(sessionToken, csrfHeader)
    ) {
      throw new ForbiddenException('CSRF validation failed.');
    }
    return true;
  }

  private safeEqual(left: string, right: string): boolean {
    const leftBytes = Buffer.from(left, 'utf8');
    const rightBytes = Buffer.from(right, 'utf8');
    return (
      leftBytes.length === rightBytes.length &&
      timingSafeEqual(leftBytes, rightBytes)
    );
  }
}
