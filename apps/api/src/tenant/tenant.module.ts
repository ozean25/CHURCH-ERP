import { Module } from '@nestjs/common';
import { TenantController } from './tenant.controller';
import { TenantGuard } from './tenant.guard';
import { TenantService } from './tenant.service';

@Module({
  controllers: [TenantController],
  providers: [TenantService, TenantGuard],
  exports: [TenantService],
})
export class TenantModule {}
