import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { OrganizationAssignmentsService } from './organization-assignments.service';
import { TenantController } from './tenant.controller';
import { TenantService } from './tenant.service';

@Module({
  imports: [AuthorizationModule],
  controllers: [TenantController],
  providers: [TenantService, OrganizationAssignmentsService],
  exports: [TenantService],
})
export class TenantModule {}
