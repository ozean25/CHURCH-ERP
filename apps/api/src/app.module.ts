import { AttendanceModule } from './attendance/attendance.module';
import { CommunicationsModule } from './communications/communications.module';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { RequestCorrelationMiddleware } from './common/request-correlation.middleware';
import { DatabaseModule } from './database/database.module';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';
import { DashboardModule } from './dashboard/dashboard.module';
import { MembersModule } from './members/members.module';
import { MinistriesModule } from './ministries/ministries.module';
import { DuplicatesModule } from './duplicates/duplicates.module';
import { OrganizationModule } from './organization/organization.module';
import { MembershipRequestsModule } from './membership-requests/membership-requests.module';
import { MembershipTransfersModule } from './membership-transfers/membership-transfers.module';
import { TenantModule } from './tenant/tenant.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '../../.env' }),
    DatabaseModule,
    AttendanceModule,
    CommunicationsModule,
    AuthModule,
    DashboardModule,
    DuplicatesModule,
    EventsModule,
    MembersModule,
    MinistriesModule,
    OrganizationModule,
    MembershipRequestsModule,
    MembershipTransfersModule,
    TenantModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestCorrelationMiddleware)
      .forRoutes({ path: '*path', method: RequestMethod.ALL });
  }
}
