import { Global, Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { AnnouncementsService } from './announcements.service';
import { AnnouncementsController, InboxController } from './communications.controller';
import { EmailOutboxWorker } from './email-outbox.worker';
import { InboxService } from './inbox.service';
import { NotificationService } from './notification.service';

/**
 * Communications (DEC-116 to DEC-119). Global so that every module creating
 * notifications receives the same NotificationService.
 */
@Global()
@Module({
  imports: [AuthorizationModule],
  controllers: [AnnouncementsController, InboxController],
  providers: [AnnouncementsService, InboxService, NotificationService, EmailOutboxWorker],
  exports: [NotificationService],
})
export class CommunicationsModule {}
