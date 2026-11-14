import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MembersModule } from '../members/members.module';
import { MembershipTransfersController } from './membership-transfers.controller';
import { MembershipTransfersService } from './membership-transfers.service';

@Module({
  imports: [AuthModule, MembersModule],
  controllers: [MembershipTransfersController],
  providers: [MembershipTransfersService],
})
export class MembershipTransfersModule {}
