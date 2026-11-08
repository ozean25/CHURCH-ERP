import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { ActiveSession, SessionService } from './session.service';

export const SESSION_COOKIE_NAME = 'church_erp_session';

export type AuthenticatedRequest = Request & {
  authenticatedSession?: ActiveSession;
};

export function getCookieValue(
  cookieHeader: string | undefined,
  cookieName: string,
): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }

  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== cookieName) {
      continue;
    }
    try {
      return decodeURIComponent(item.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    const token = getCookieValue(
      request.headers.cookie,
      SESSION_COOKIE_NAME,
    );
    const activeSession = token
      ? await this.sessions.getActiveSession(token)
      : null;

    if (!activeSession) {
      throw new UnauthorizedException('Authentication required.');
    }

    request.authenticatedSession = activeSession;
    return true;
  }
}
