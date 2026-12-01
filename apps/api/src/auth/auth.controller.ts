import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Request, Response } from 'express';
import { AccountSessionsService } from './account-sessions.service';
import { AuthenticationService } from './authentication.service';
import { describeDevice } from './device-label';
import { CSRF_COOKIE_NAME, CsrfGuard } from './csrf.guard';
import { CsrfService } from './csrf.service';
import { EmailChangeService } from './email-change.service';
import { CompleteEmailChangeDto, RequestEmailChangeDto } from './email-change.dto';
import { LoginDto } from './login.dto';
import { ChangePasswordDto } from './password-change.dto';
import { PasswordChangeService } from './password-change.service';
import {
  CompleteMfaEnrollmentDto,
  CompleteMfaLoginDto,
  ManageMfaDto,
  StartMfaEnrollmentDto,
} from './mfa.dto';
import { MfaManagementService } from './mfa-management.service';
import { MfaService } from './mfa.service';
import {
  CompletePasswordRecoveryDto,
  RequestPasswordRecoveryDto,
} from './password-recovery.dto';
import { PasswordRecoveryService } from './password-recovery.service';
import {
  CompleteRegistrationDto,
  RequestRegistrationDto,
} from './registration.dto';
import { RegistrationService } from './registration.service';
import {
  AuthenticatedRequest,
  getCookieValue,
  SESSION_COOKIE_NAME,
  SessionAuthGuard,
} from './session-auth.guard';

const SESSION_COOKIE_PATH = '/api/v1';

@Controller('auth')
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AuthController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly authentication: AuthenticationService,
    private readonly mfa: MfaService,
    private readonly passwordRecovery: PasswordRecoveryService,
    private readonly emailChange: EmailChangeService,
    private readonly passwordChange: PasswordChangeService,
    private readonly accountSessions: AccountSessionsService,
    private readonly mfaManagement: MfaManagementService,
    private readonly csrf: CsrfService,
    private readonly config: ConfigService,
  ) {}

  private getNetworkAddress(request: Request): string {
    return request.ip ?? request.socket.remoteAddress ?? 'unknown';
  }

  @Post('registration/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestRegistration(
    @Body() body: RequestRegistrationDto,
    @Req() request: Request,
  ) {
    await this.registration.register(
      body.email,
      body.password,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'If this address can be registered, a verification email will be sent.',
    };
  }

  @Post('registration/complete')
  @HttpCode(HttpStatus.OK)
  async completeRegistration(
    @Body() body: CompleteRegistrationDto,
    @Req() request: Request,
  ) {
    await this.registration.completeRegistration(
      body.token,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'Your email address is verified. You can sign in now.',
    };
  }

  @Post('password-recovery/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestPasswordRecovery(
    @Body() body: RequestPasswordRecoveryDto,
    @Req() request: Request,
  ) {
    await this.passwordRecovery.requestRecovery(
      body.email,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'If an active account uses this address, a password recovery email will be sent.',
    };
  }

  @Post('password-recovery/complete')
  @HttpCode(HttpStatus.OK)
  async completePasswordRecovery(
    @Body() body: CompletePasswordRecoveryDto,
    @Req() request: Request,
  ) {
    await this.passwordRecovery.completeRecovery(
      body.token,
      body.password,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'Your password has been updated and every active session has been signed out.',
    };
  }

  @Post('password/change')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async changePassword(
    @Body() body: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const session = request.authenticatedSession!;
    const result = await this.passwordChange.changePassword(
      session.userAccountId,
      session.id,
      body.currentPassword,
      body.newPassword,
      this.getNetworkAddress(request),
    );
    return {
      message: 'Your password has been changed.',
      ...result,
    };
  }

  @Post('email-change/request')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async requestEmailChange(
    @Body() body: RequestEmailChangeDto,
    @Req() request: AuthenticatedRequest,
  ) {
    await this.emailChange.requestChange(
      request.authenticatedSession!.userAccountId,
      body.newEmail,
      body.currentPassword,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'If the address can be used, a verification link will be sent. Your current email remains active until you confirm the link.',
    };
  }

  @Post('email-change/complete')
  @HttpCode(HttpStatus.OK)
  async completeEmailChange(
    @Body() body: CompleteEmailChangeDto,
    @Req() request: Request,
  ) {
    await this.emailChange.completeChange(
      body.token,
      this.getNetworkAddress(request),
    );
    return {
      message:
        'Your email address has been updated and every active session has been signed out.',
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedOrigin(request);
    const session = await this.authentication.login(
      body.email,
      body.password,
      this.getNetworkAddress(request),
      describeDevice(request.header('user-agent')),
    );
    if ('mfaRequired' in session) {
      return session;
    }
    const csrfToken = this.csrf.createToken(session.token);
    this.setSessionCookies(
      response,
      session.token,
      csrfToken,
      session.absoluteExpiresAt,
    );
    return {
      csrfToken,
      expiresAt: session.absoluteExpiresAt,
    };
  }

  @Post('login/mfa')
  @HttpCode(HttpStatus.OK)
  async completeMfaLogin(
    @Body() body: CompleteMfaLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.assertTrustedOrigin(request);
    const session = await this.authentication.completeMfaLogin(
      body.challengeToken,
      body.code,
      this.getNetworkAddress(request),
      describeDevice(request.header('user-agent')),
    );
    const csrfToken = this.csrf.createToken(session.token);
    this.setSessionCookies(
      response,
      session.token,
      csrfToken,
      session.absoluteExpiresAt,
    );
    return {
      csrfToken,
      expiresAt: session.absoluteExpiresAt,
    };
  }

  @Post('mfa/enrollment/start')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async startMfaEnrollment(
    @Body() body: StartMfaEnrollmentDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.mfa.startEnrollment(
      request.authenticatedSession!.userAccountId,
      body.currentPassword,
      this.getNetworkAddress(request),
    );
  }

  @Post('mfa/enrollment/complete')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async completeMfaEnrollment(
    @Body() body: CompleteMfaEnrollmentDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.mfa.completeEnrollment(
      request.authenticatedSession!.userAccountId,
      body.code,
      this.getNetworkAddress(request),
    );
    this.clearSessionCookies(response);
    await this.mfaManagement.notifyEnabled(request.authenticatedSession!.userAccountId);
    return result;
  }

  @Post('mfa/recovery-codes/regenerate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async regenerateRecoveryCodes(
    @Body() body: ManageMfaDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.mfaManagement.regenerateRecoveryCodes(
      request.authenticatedSession!.userAccountId,
      body.currentPassword,
      body.code.replace(/\s+/g, ''),
      this.getNetworkAddress(request),
    );
  }

  @Post('mfa/disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async disableMfa(
    @Body() body: ManageMfaDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const session = request.authenticatedSession!;
    await this.mfaManagement.disable(
      session.userAccountId,
      session.id,
      body.currentPassword,
      body.code.replace(/\s+/g, ''),
      this.getNetworkAddress(request),
    );
  }

  @Get('session')
  @UseGuards(SessionAuthGuard)
  async getSession(@Req() request: AuthenticatedRequest) {
    const session = request.authenticatedSession!;
    const account = await this.authentication.getAuthenticatedAccount(
      session.userAccountId,
    );
    const sessionToken = getCookieValue(
      request.headers.cookie,
      SESSION_COOKIE_NAME,
    );
    if (!sessionToken) {
      throw new UnauthorizedException('Authentication required.');
    }

    return {
      account,
      csrfToken: this.csrf.createToken(sessionToken),
      idleTimeoutSeconds: session.idleTimeoutSeconds,
      idleExpiresAt: session.idleExpiresAt,
      absoluteExpiresAt: session.absoluteExpiresAt,
    };
  }

  @Get('sessions')
  @UseGuards(SessionAuthGuard)
  async listSessions(@Req() request: AuthenticatedRequest) {
    const session = request.authenticatedSession!;
    return { items: await this.accountSessions.list(session.userAccountId, session.id) };
  }

  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async revokeOtherSessions(@Req() request: AuthenticatedRequest) {
    const session = request.authenticatedSession!;
    return { signedOut: await this.accountSessions.revokeOthers(session.userAccountId, session.id) };
  }

  @Post('sessions/:sessionId/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async revokeSession(
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const session = request.authenticatedSession!;
    await this.accountSessions.revoke(session.userAccountId, session.id, sessionId);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionAuthGuard, CsrfGuard)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = getCookieValue(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!token) {
      throw new UnauthorizedException('Authentication required.');
    }
    await this.authentication.logout(
      request.authenticatedSession!.userAccountId,
      token,
    );
    this.clearSessionCookies(response);
  }

  private setSessionCookies(
    response: Response,
    sessionToken: string,
    csrfToken: string,
    expiresAt: Date,
  ): void {
    const options = this.cookieOptions();
    response.cookie(SESSION_COOKIE_NAME, sessionToken, {
      ...options,
      httpOnly: true,
      path: SESSION_COOKIE_PATH,
      expires: expiresAt,
      maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
    });
    response.cookie(CSRF_COOKIE_NAME, csrfToken, {
      ...options,
      httpOnly: false,
      path: SESSION_COOKIE_PATH,
      expires: expiresAt,
      maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
    });
  }

  private clearSessionCookies(response: Response): void {
    const options = this.cookieOptions();
    response.clearCookie(SESSION_COOKIE_NAME, {
      ...options,
      httpOnly: true,
      path: SESSION_COOKIE_PATH,
    });
    response.clearCookie(CSRF_COOKIE_NAME, {
      ...options,
      httpOnly: false,
      path: SESSION_COOKIE_PATH,
    });
  }

  private cookieOptions(): CookieOptions {
    const isProduction =
      this.config.get<string>('NODE_ENV') === 'production';
    return {
      secure: isProduction,
      sameSite: 'lax',
    };
  }

  private assertTrustedOrigin(request: Request): void {
    const origin = request.header('origin');
    const configuredOrigins = (this.config.get<string>('CORS_ORIGINS') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

    if (!origin || !configuredOrigins.includes(origin)) {
      throw new ForbiddenException('Request origin is not allowed.');
    }
  }
}
