import { randomUUID } from 'node:crypto';
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

const CORRELATION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CorrelatedRequest = Request & {
  correlationId: string;
};

@Injectable()
export class RequestCorrelationMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RequestCorrelationMiddleware.name);

  use(request: Request, response: Response, next: NextFunction): void {
    const suppliedId = request.header('x-correlation-id')?.trim();
    const correlationId =
      suppliedId && CORRELATION_ID_PATTERN.test(suppliedId)
        ? suppliedId
        : randomUUID();
    const correlatedRequest = request as CorrelatedRequest;
    correlatedRequest.correlationId = correlationId;
    response.setHeader('X-Correlation-Id', correlationId);

    const startedAt = performance.now();
    response.once('finish', () => {
      const route = request.route?.path;
      const routeTemplate =
        typeof route === 'string'
          ? `${request.baseUrl}${route}`
          : request.baseUrl || 'unmatched';
      const logEvent = {
        event: 'http.request.completed',
        correlationId,
        method: request.method,
        route: routeTemplate,
        statusCode: response.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      };

      if (response.statusCode >= 500) {
        this.logger.error(JSON.stringify(logEvent));
      } else {
        this.logger.log(JSON.stringify(logEvent));
      }
    });

    next();
  }
}
