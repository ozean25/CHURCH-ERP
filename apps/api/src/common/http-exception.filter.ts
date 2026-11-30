import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { CorrelatedRequest } from './request-correlation.middleware';

type SafeHttpErrorBody = {
  statusCode: number;
  code: string;
  message: string;
  requestId: string;
} & Partial<Record<keyof typeof CLIENT_DETAIL_FIELDS, boolean | number | string>>;

/** A code the API chose for the client, such as PASSWORD_BREACHED. */
const CLIENT_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,47}$/;

/**
 * Extra fields a client error may carry, with their only allowed type.
 * Anything not listed here never leaves the API.
 */
const CLIENT_DETAIL_FIELDS = {
  verificationEmailSent: 'boolean',
} as const;

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & Partial<CorrelatedRequest>>();
    const response = http.getResponse<Response>();
    const statusCode =
      exception instanceof HttpException ? exception.getStatus() : 500;
    const requestId = request.correlationId ?? randomUUID();
    const clientMessage =
      statusCode < 500 && exception instanceof HttpException
        ? this.getClientMessage(exception)
        : 'Internal server error';
    const body: SafeHttpErrorBody = {
      statusCode,
      code:
        statusCode >= 500
          ? 'INTERNAL_SERVER_ERROR'
          : (this.getClientCode(exception) ?? `HTTP_${statusCode}`),
      message: clientMessage,
      requestId,
      ...(statusCode < 500 ? this.getClientDetails(exception) : {}),
    };

    if (statusCode >= 500) {
      this.logger.error(
        JSON.stringify({
          event: 'http.request.exception',
          requestId,
          method: request.method,
          route: request.route?.path ?? 'unmatched',
          statusCode,
          exceptionType:
            exception instanceof Error ? exception.name : 'UnknownException',
        }),
      );
    }

    response.status(statusCode).json(body);
  }

  private clientResponse(exception: unknown): Record<string, unknown> | null {
    if (!(exception instanceof HttpException)) return null;
    const errorResponse = exception.getResponse();
    return typeof errorResponse === 'object' && errorResponse !== null
      ? (errorResponse as Record<string, unknown>)
      : null;
  }

  private getClientCode(exception: unknown): string | null {
    const code = this.clientResponse(exception)?.code;
    return typeof code === 'string' && CLIENT_CODE_PATTERN.test(code) ? code : null;
  }

  private getClientDetails(exception: unknown): Partial<SafeHttpErrorBody> {
    const errorResponse = this.clientResponse(exception);
    if (!errorResponse) return {};
    const details: Record<string, boolean | number | string> = {};
    for (const [field, type] of Object.entries(CLIENT_DETAIL_FIELDS)) {
      const value = errorResponse[field];
      if (typeof value === type) details[field] = value as boolean | number | string;
    }
    return details;
  }

  private getClientMessage(exception: HttpException): string {
    const errorResponse = exception.getResponse();
    if (typeof errorResponse === 'string') {
      return errorResponse;
    }

    if (
      typeof errorResponse === 'object' &&
      errorResponse !== null &&
      'message' in errorResponse
    ) {
      const { message } = errorResponse;
      if (typeof message === 'string') {
        return message;
      }
      if (
        Array.isArray(message) &&
        message.every((item): item is string => typeof item === 'string')
      ) {
        return message.join('; ');
      }
    }

    return exception.message;
  }
}
