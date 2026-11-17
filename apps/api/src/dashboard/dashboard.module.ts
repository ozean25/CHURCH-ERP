import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../tenant/tenant.module';
import { TenantGuard } from '../tenant/tenant.guard';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [AuthModule, TenantModule],
  controllers: [DashboardController],
  providers: [DashboardService, TenantGuard],
})
export class DashboardModule {}
