import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MemberAccessGuard } from './member-access.guard';
import { MemberAuthorizationService } from './member-authorization.service';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';

@Module({
  imports: [AuthModule],
  controllers: [MembersController],
  providers: [
    MemberAccessGuard,
    MemberAuthorizationService,
    MembersService,
  ],
  exports: [MemberAccessGuard, MemberAuthorizationService],
})
export class MembersModule {}
