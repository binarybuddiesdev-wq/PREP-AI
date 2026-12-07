import { Module } from '@nestjs/common';
import { CodingController } from './coding.controller.js';
import { CodingExecutionRequestService } from './coding-execution-request.service.js';
import { CodingReviewRequestService } from './coding-review-request.service.js';
import { CodingStatsService } from './coding-stats.service.js';
import { CodingService } from './coding.service.js';
import { PistonClient } from './piston.client.js';
import { JobQueueModule } from '@/common/jobs/job-queue.module.js';
import { CodingExecutionWorker } from './coding-execution.worker.js';
import { CodingExecutionService } from './coding-execution.service.js';
import { CodingReviewService } from './coding-review.service.js';
import { CodingReviewWorker } from './coding-review.worker.js';
import { MetricsModule } from '../metrics/metrics.module.js';
import { TheoryModule } from '../theory/theory.module.js';
import { QuestionBankModule } from '../question-bank/question-bank.module.js';

@Module({
  imports: [JobQueueModule, MetricsModule, TheoryModule, QuestionBankModule],
  controllers: [CodingController],
  providers: [
    CodingService,
    CodingExecutionRequestService,
    CodingReviewRequestService,
    CodingStatsService,
    PistonClient,
    CodingExecutionService,
    CodingExecutionWorker,
    CodingReviewService,
    CodingReviewWorker,
  ],
})
export class CodingModule {}
