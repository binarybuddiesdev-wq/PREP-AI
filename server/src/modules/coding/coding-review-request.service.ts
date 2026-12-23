import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import { getCodingLimits } from '@/common/utils/role-limits.js';
import { codingReviewQuotaKey } from '@/common/utils/quota-keys.js';
import { requireUserRole } from '@/common/utils/require-user-role.js';
import { getSecondsUntilUtcMidnight, getUtcDay } from '@/common/utils/utc-day.js';
import { CODING_DAILY_REVIEW_LIMIT_REACHED } from '@/common/constants/api.constants.js';
import { Prisma } from '../../generated/postgresql-client/index.js';

/** Queues an AI review for a completed submission, reserving the daily review quota. */
@Injectable()
export class CodingReviewRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly redis: RedisService,
    private readonly jobs: JobQueueService,
    private readonly config: ConfigService,
    @InjectPinoLogger(CodingReviewRequestService.name) private readonly logger: PinoLogger
  ) {}

  async requestCodeReview(
    sessionId: string,
    executionId: string,
    userId: string,
    localTestMode = false
  ) {
    const execution = await this.findReviewableExecution(sessionId, executionId, userId);
    if (!execution) throw new NotFoundException('Coding execution not found');
    if (execution.operation !== 'submit' || execution.status !== 'completed' || !execution.answer) {
      throw new ConflictException('Only completed submissions can be reviewed');
    }

    const answer = execution.answer;
    if (['queued', 'running', 'completed'].includes(answer.aiReviewStatus)) {
      return this.toReviewResponse(answer);
    }
    if (!['not_requested', 'failed'].includes(answer.aiReviewStatus)) {
      throw new ConflictException('Coding review is in an invalid state');
    }

    const role = await requireUserRole(this.prisma, userId);
    const reviewLimit = getCodingLimits(role, this.config, localTestMode).dailyReviews;
    const quotaKey = codingReviewQuotaKey(userId, getUtcDay(), localTestMode);
    let reservation: { allowed: boolean };
    try {
      reservation = await this.redis.reserveQuota(
        quotaKey,
        reviewLimit,
        getSecondsUntilUtcMidnight()
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Coding review quota service unavailable');
      throw new ServiceUnavailableException(
        'Coding review quota service is temporarily unavailable',
        {
          cause: error,
        }
      );
    }
    if (!reservation.allowed) {
      throw new HttpException(
        { message: CODING_DAILY_REVIEW_LIMIT_REACHED, code: ERROR_CODES.DAILY_REVIEW_LIMIT },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    let quotaReserved = true;
    const releaseQuota = async () => {
      if (!quotaReserved) return;
      quotaReserved = false;
      await this.releaseReviewQuota(quotaKey);
    };
    try {
      const updated = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingAnswer.updateMany({
          where: { id: answer.id, userId, aiReviewStatus: answer.aiReviewStatus },
          data: {
            aiReviewStatus: 'queued',
            aiReviewFailureMessage: null,
            aiReviewJson: Prisma.DbNull,
            aiReviewProvider: null,
            aiReviewModel: null,
            aiReviewPromptVersion: null,
          },
        })
      );
      if (updated.count !== 1) {
        await releaseQuota();
        const winner = await this.findReviewableExecution(sessionId, executionId, userId);
        if (winner?.answer) return this.toReviewResponse(winner.answer);
        throw new ConflictException('Coding review state changed before it could be queued');
      }
      quotaReserved = false;

      try {
        await this.jobs.enqueue(
          JOB_QUEUE_NAMES.CODING_REVIEW,
          { idempotencyKey: executionId, executionId },
          'review'
        );
      } catch (error) {
        this.logger.warn(
          { executionId, answerId: answer.id, err: error },
          'Failed to dispatch a queued code review; it will be retried'
        );
      }
      return this.toReviewResponse({
        ...answer,
        aiReviewStatus: 'queued',
        aiReviewFailureMessage: null,
        aiReviewJson: null,
      });
    } catch (error) {
      await releaseQuota();
      throw error;
    }
  }

  private findReviewableExecution(sessionId: string, executionId: string, userId: string) {
    return this.postgres.withTenantContext(userId, (transaction) =>
      transaction.codingExecution.findFirst({
        where: { id: executionId, sessionId, userId },
        select: {
          operation: true,
          status: true,
          answer: {
            select: {
              id: true,
              aiReviewStatus: true,
              aiReviewJson: true,
              aiReviewFailureMessage: true,
            },
          },
        },
      })
    );
  }

  private toReviewResponse(answer: {
    id: string;
    aiReviewStatus: string;
    aiReviewJson: unknown;
    aiReviewFailureMessage: string | null;
  }) {
    return {
      id: answer.id,
      status: answer.aiReviewStatus,
      aiReviewJson: answer.aiReviewJson,
      aiReviewFailureMessage: answer.aiReviewFailureMessage,
    };
  }

  private async releaseReviewQuota(quotaKey: string): Promise<void> {
    try {
      await this.redis.releaseQuota(quotaKey);
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to release a coding review quota reservation');
    }
  }
}
