import { ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from './http-exception.filter';

describe('HttpExceptionFilter', () => {
  const buildHost = (request: Record<string, unknown>) => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    return { host, response };
  };

  it('returns a safe server error with the correlation ID and logs no exception message', () => {
    const filter = new HttpExceptionFilter();
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const { host, response } = buildHost({
      method: 'GET',
      route: { path: '/private' },
      correlationId: '11111111-1111-4111-8111-111111111111',
    });

    filter.catch(new Error('database password should not be disclosed'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: '11111111-1111-4111-8111-111111111111',
    });
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy.mock.calls[0][0]).not.toContain('database password');

    errorSpy.mockRestore();
  });

  it('preserves a safe client message for HTTP exceptions', () => {
    const filter = new HttpExceptionFilter();
    const { host, response } = buildHost({
      method: 'GET',
      route: { path: '/protected' },
      correlationId: '22222222-2222-4222-8222-222222222222',
    });

    filter.catch(new HttpException('Access denied', 403), host);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 403,
      code: 'HTTP_403',
      message: 'Access denied',
      requestId: '22222222-2222-4222-8222-222222222222',
    });
  });

  it("passes through the API's own client code and allow-listed details, nothing else", () => {
    const filter = new HttpExceptionFilter();
    const { host, response } = buildHost({ correlationId: '33333333-3333-4333-8333-333333333333' });

    filter.catch(
      new HttpException(
        {
          statusCode: 403,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Verify your email address before signing in.',
          verificationEmailSent: true,
          internalAccountId: 'must-not-leak',
        },
        403,
      ),
      host,
    );

    expect(response.json).toHaveBeenCalledWith({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Verify your email address before signing in.',
      requestId: '33333333-3333-4333-8333-333333333333',
      verificationEmailSent: true,
    });
  });

  it('ignores a malformed code or a detail of the wrong type', () => {
    const filter = new HttpExceptionFilter();
    const { host, response } = buildHost({ correlationId: '44444444-4444-4444-8444-444444444444' });
    filter.catch(
      new HttpException({ code: 'not a code <script>', message: 'x', verificationEmailSent: 'yes' }, 400),
      host,
    );
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 400,
      code: 'HTTP_400',
      message: 'x',
      requestId: '44444444-4444-4444-8444-444444444444',
    });
  });

  it('never passes codes or details through on server errors', () => {
    const filter = new HttpExceptionFilter();
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const { host, response } = buildHost({ correlationId: '55555555-5555-4555-8555-555555555555' });
    filter.catch(new HttpException({ code: 'SOMETHING', verificationEmailSent: true }, 503), host);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 503,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: '55555555-5555-4555-8555-555555555555',
    });
    errorSpy.mockRestore();
  });
});
