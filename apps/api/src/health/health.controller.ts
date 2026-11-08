import { Controller, Get, Logger, Res } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Response } from 'express';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: 'church-erp-api',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async getReadiness(@Res({ passthrough: true }) response: Response) {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ready',
        service: 'church-erp-api',
      };
    } catch {
      response.status(503);
      this.logger.error(
        JSON.stringify({
          event: 'health.readiness.failed',
          dependency: 'database',
        }),
      );
      return {
        status: 'unavailable',
        service: 'church-erp-api',
      };
    }
  }
}
