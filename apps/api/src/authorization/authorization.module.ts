import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrganizationContextGuard } from './organization-context.guard';
import { OrganizationContextService } from './organization-context.service';

@Module({
  imports: [AuthModule],
  providers: [OrganizationContextService, OrganizationContextGuard],
  exports: [AuthModule, OrganizationContextService, OrganizationContextGuard],
})
export class AuthorizationModule {}
