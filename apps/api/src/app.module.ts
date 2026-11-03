import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller';
import { TenantModule } from './tenant/tenant.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), TenantModule],
  controllers: [HealthController],
})
export class AppModule {}
