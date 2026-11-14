import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MembersModule } from '../members/members.module';
import { MembershipRequestsController } from './membership-requests.controller';
import { MembershipRequestsService } from './membership-requests.service';

@Module({
  imports: [AuthModule, MembersModule],
  controllers: [MembershipRequestsController],
  providers: [MembershipRequestsService],
})
export class MembershipRequestsModule {}
