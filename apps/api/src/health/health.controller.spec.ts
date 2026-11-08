import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports liveness without exposing dependency details', () => {
    const controller = new HealthController({} as never);

    expect(controller.getHealth()).toMatchObject({
      status: 'ok',
      service: 'church-erp-api',
    });
  });

  it('reports readiness when the database responds', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const controller = new HealthController(prisma as never);
    const response = { status: vi.fn() };

    await expect(
      controller.getReadiness(response as never),
    ).resolves.toEqual({
      status: 'ready',
      service: 'church-erp-api',
    });
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(response.status).not.toHaveBeenCalled();
  });

  it('returns a safe unavailable response and logs no database error details', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(
        new Error('password=must-not-be-logged'),
      ),
    };
    const controller = new HealthController(prisma as never);
    const response = { status: vi.fn() };
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    await expect(
      controller.getReadiness(response as never),
    ).resolves.toEqual({
      status: 'unavailable',
      service: 'church-erp-api',
    });
    expect(response.status).toHaveBeenCalledWith(503);
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy.mock.calls[0][0]).not.toContain('must-not-be-logged');

    errorSpy.mockRestore();
  });
});
