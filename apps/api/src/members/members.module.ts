import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';

@Module({
  imports: [AuthorizationModule],
  controllers: [MembersController],
  providers: [MembersService],
})
export class MembersModule {}
