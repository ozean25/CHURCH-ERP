import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { MembershipRequestsController } from './membership-requests.controller';
import { MembershipRequestsService } from './membership-requests.service';

@Module({
  imports: [AuthorizationModule],
  controllers: [MembershipRequestsController],
  providers: [MembershipRequestsService],
})
export class MembershipRequestsModule {}
