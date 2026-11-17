import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CsrfGuard } from '../auth/csrf.guard';
import { MembersModule } from '../members/members.module';
import { MemberAccessGuard } from '../members/member-access.guard';
import { MembershipTransfersController } from './membership-transfers.controller';
import { MembershipTransfersService } from './membership-transfers.service';

@Module({
  imports: [AuthModule, MembersModule],
  controllers: [MembershipTransfersController],
  providers: [MembershipTransfersService, CsrfGuard, MemberAccessGuard],
})
export class MembershipTransfersModule {}
