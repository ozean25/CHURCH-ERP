import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TenantController } from './tenant.controller';
import { OrganizationAuthorizationService } from './organization-authorization.service';
import { TenantGuard } from './tenant.guard';
import { TenantService } from './tenant.service';

@Module({
  imports: [AuthModule],
  controllers: [TenantController],
  providers: [
    OrganizationAuthorizationService,
    TenantService,
    TenantGuard,
  ],
  exports: [TenantService, OrganizationAuthorizationService],
})
export class TenantModule {}
