import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CsrfGuard } from '../auth/csrf.guard';
import { MembersModule } from '../members/members.module';
import { MemberAccessGuard } from '../members/member-access.guard';
import { MembershipRequestsController } from './membership-requests.controller';
import { MembershipRequestsService } from './membership-requests.service';

@Module({
  imports: [AuthModule, MembersModule],
  controllers: [MembershipRequestsController],
  providers: [MembershipRequestsService, CsrfGuard, MemberAccessGuard],
})
export class MembershipRequestsModule {}
