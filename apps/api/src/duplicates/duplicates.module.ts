import { Global, Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module';
import { DuplicateReviewsController } from './duplicates.controller';
import { DuplicateReviewsService } from './duplicates.service';

/**
 * Duplicate review (DEC-120 to DEC-123). Global so that adding a member and
 * submitting a request can flag possible duplicates.
 */
@Global()
@Module({
  imports: [AuthorizationModule],
  controllers: [DuplicateReviewsController],
  providers: [DuplicateReviewsService],
  exports: [DuplicateReviewsService],
})
export class DuplicatesModule {}
