import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  CorrelatedRequest,
  RequestCorrelationMiddleware,
} from './request-correlation.middleware';

describe('RequestCorrelationMiddleware', () => {
  const buildResponse = (statusCode: number) =>
    Object.assign(new EventEmitter(), {
      statusCode,
      setHeader: vi.fn(),
    }) as unknown as Response & {
      setHeader: ReturnType<typeof vi.fn>;
    };

  it('preserves a valid correlation ID and emits a structured completion log', () => {
    const middleware = new RequestCorrelationMiddleware();
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const request = Object.assign(new EventEmitter(), {
      header: () => '11111111-1111-4111-8111-111111111111',
      method: 'GET',
      baseUrl: '/api/v1/health',
      route: { path: '/' },
    }) as unknown as CorrelatedRequest;
    const response = buildResponse(200);
    const next = vi.fn();

    middleware.use(request, response, next);
    response.emit('finish');

    expect(request.correlationId).toBe('11111111-1111-4111-8111-111111111111');
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-Correlation-Id',
      request.correlationId,
    );
    expect(next).toHaveBeenCalledOnce();
    expect(logSpy).toHaveBeenCalledOnce();
    expect(JSON.parse(logSpy.mock.calls[0][0] as string)).toMatchObject({
      event: 'http.request.completed',
      correlationId: request.correlationId,
      method: 'GET',
      route: '/api/v1/health/',
      statusCode: 200,
    });

    logSpy.mockRestore();
  });

  it('replaces invalid client IDs and does not include URL query data in logs', () => {
    const middleware = new RequestCorrelationMiddleware();
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const request = Object.assign(new EventEmitter(), {
      header: () => 'bad-id\nforged-log-line',
      method: 'GET',
      baseUrl: '/api/v1/health',
      originalUrl: '/api/v1/health?token=must-not-be-logged',
      route: { path: '/' },
    }) as unknown as CorrelatedRequest;
    const response = buildResponse(200);

    middleware.use(request, response, vi.fn());
    response.emit('finish');

    expect(request.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(logSpy.mock.calls[0][0]).not.toContain('must-not-be-logged');

    logSpy.mockRestore();
  });

  it('logs server errors at error level', () => {
    const middleware = new RequestCorrelationMiddleware();
    const errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const request = Object.assign(new EventEmitter(), {
      header: () => undefined,
      method: 'GET',
      baseUrl: '/api/v1/unmatched',
    }) as unknown as CorrelatedRequest;
    const response = buildResponse(500);

    middleware.use(request, response, vi.fn());
    response.emit('finish');

    expect(errorSpy).toHaveBeenCalledOnce();
    expect(JSON.parse(errorSpy.mock.calls[0][0] as string)).toMatchObject({
      event: 'http.request.completed',
      statusCode: 500,
    });

    errorSpy.mockRestore();
  });
});
