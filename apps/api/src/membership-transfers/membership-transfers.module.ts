import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { MembershipTransfersController } from './membership-transfers.controller';
import { MembershipTransfersService } from './membership-transfers.service';

@Module({
  imports: [AuthorizationModule],
  controllers: [MembershipTransfersController],
  providers: [MembershipTransfersService],
})
export class MembershipTransfersModule {}
