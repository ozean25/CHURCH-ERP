import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { MinistriesController } from './ministries.controller';
import { MinistriesService } from './ministries.service';

@Module({
  imports: [AuthorizationModule],
  controllers: [MinistriesController],
  providers: [MinistriesService],
})
export class MinistriesModule {}
