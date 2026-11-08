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
};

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
      code: statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : `HTTP_${statusCode}`,
      message: clientMessage,
      requestId,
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
