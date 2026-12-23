import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import { getCodingLimits } from '@/common/utils/role-limits.js';
import {
  assertSameIdempotentRequest,
  createIdempotencyOperationId,
  requireIdempotencyKey,
} from '@/common/idempotency/index.js';
import { isUniqueViolation } from '@/common/utils/prisma-errors.js';
import { codingSolvedItemKey, codingSolvedQuotaKey } from '@/common/utils/quota-keys.js';
import { requireUserRole } from '@/common/utils/require-user-role.js';
import { getSecondsUntilUtcMidnight, getUtcDay } from '@/common/utils/utc-day.js';
import {
  CODING_DAILY_LIMIT_REACHED,
  CODING_EXECUTION_FAILED,
  CODING_PROBLEM_NOT_ASSIGNED,
  CODING_SESSION_COMPLETED_ERROR,
  CODING_SESSION_NOT_FOUND,
  CODING_SUBMISSION_IN_PROGRESS,
} from '@/common/constants/api.constants.js';
import type { ICodingExecutionJobData } from './coding-execution.types.js';
import type { PrismaClient as PostgresPrismaClient } from '../../generated/postgresql-client/index.js';
import { Prisma } from '../../generated/postgresql-client/index.js';
import { ExecuteCodingDto } from './dto/index.js';
import { requireCodingDatabase, toCodingDatabaseError } from './coding-database.js';
import { failLostSubmissions } from './coding-lost-submissions.js';

const CODING_EXECUTION_RATE_LIMIT = 10;
const CODING_EXECUTION_RATE_WINDOW_SECONDS = 60;

/** Queues code runs and submissions, and reads back an execution's status. */
@Injectable()
export class CodingExecutionRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly redis: RedisService,
    private readonly jobs: JobQueueService,
    private readonly config: ConfigService,
    @InjectPinoLogger(CodingExecutionRequestService.name) private readonly logger: PinoLogger
  ) {}

  async runCode(sessionId: string, userId: string, dto: ExecuteCodingDto, idempotencyKey: string) {
    requireIdempotencyKey(idempotencyKey);
    const session = await this.loadOwnedSession(sessionId, userId);
    const executionId = createIdempotencyOperationId(userId, 'coding-execution', idempotencyKey);
    const replay = await this.findReplay(sessionId, userId, executionId, dto, 'run');
    if (replay) return replay;
    const problem = await this.loadSessionProblem(session, dto.problemId);
    this.assertInProgress(session);
    await this.reserveExecutionCapacity(userId);
    return this.createExecution(sessionId, userId, dto, problem.examples, 'run', null, executionId);
  }

  async submitSolution(
    sessionId: string,
    userId: string,
    dto: ExecuteCodingDto,
    idempotencyKey: string,
    localTestMode = false
  ) {
    requireIdempotencyKey(idempotencyKey);
    const session = await this.loadOwnedSession(sessionId, userId);
    const executionId = createIdempotencyOperationId(userId, 'coding-execution', idempotencyKey);
    const replay = await this.findReplay(sessionId, userId, executionId, dto, 'submit');
    if (replay) return replay;
    const problem = await this.loadSessionProblem(session, dto.problemId);
    this.assertInProgress(session);
    await this.reserveExecutionCapacity(userId);

    const role = await requireUserRole(this.prisma, userId);
    const dailyLimit = getCodingLimits(role, this.config, localTestMode).dailySolved;
    const quotaKey = codingSolvedQuotaKey(userId, getUtcDay(), localTestMode);
    const itemKey = codingSolvedItemKey(userId, dto.problemId, localTestMode);
    const ttlSeconds = getSecondsUntilUtcMidnight();
    await this.releaseLostSubmissions(userId, dto.problemId);
    let reservation;
    try {
      reservation = await this.redis.reserveUniqueQuota(
        quotaKey,
        itemKey,
        dailyLimit,
        ttlSeconds,
        executionId
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Coding solve quota service unavailable');
      throw new ServiceUnavailableException(
        'Coding solve quota service is temporarily unavailable',
        {
          cause: error,
        }
      );
    }

    if (reservation.status === 'limit') {
      throw new HttpException(
        { message: CODING_DAILY_LIMIT_REACHED, code: ERROR_CODES.DAILY_SOLVE_LIMIT },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    if (reservation.status === 'in_progress') {
      const concurrentReplay = await this.findReplay(sessionId, userId, executionId, dto, 'submit');
      if (concurrentReplay) return concurrentReplay;
      throw new ConflictException(CODING_SUBMISSION_IN_PROGRESS);
    }

    const quotaReservation =
      reservation.status === 'reserved'
        ? { quotaKey, itemKey, ttlSeconds, reservationToken: executionId }
        : null;
    try {
      return await this.createExecution(
        sessionId,
        userId,
        dto,
        problem.examples,
        'submit',
        quotaReservation,
        executionId
      );
    } catch (error) {
      if (quotaReservation) {
        await this.releaseReservation(quotaKey, itemKey, ttlSeconds, executionId);
      }
      throw error;
    }
  }

  async getExecution(sessionId: string, executionId: string, userId: string) {
    try {
      const execution = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingExecution.findFirst({
          where: { id: executionId, sessionId, userId },
          select: {
            id: true,
            sessionId: true,
            problemId: true,
            operation: true,
            language: true,
            status: true,
            result: true,
            failureMessage: true,
            createdAt: true,
            startedAt: true,
            completedAt: true,
            answer: true,
          },
        })
      );
      if (!execution) throw new NotFoundException('Coding execution not found');
      return execution;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.databaseError(error);
    }
  }

  private async loadOwnedSession(sessionId: string, userId: string) {
    let session;
    try {
      session = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingSession.findFirst({ where: { id: sessionId, userId } })
      );
    } catch (error) {
      throw this.databaseError(error);
    }
    if (!session) throw new NotFoundException(CODING_SESSION_NOT_FOUND);
    return session;
  }

  private async loadSessionProblem(
    session: { id: string; problemIds: string[] },
    problemId: string
  ) {
    if (!session.problemIds.includes(problemId)) {
      throw new NotFoundException(CODING_PROBLEM_NOT_ASSIGNED);
    }

    try {
      const problem = await this.database().codingQuestion.findFirst({
        where: { id: problemId },
        select: { examples: true },
      });
      if (!problem) throw new NotFoundException('Coding problem not found');
      return problem;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.databaseError(error);
    }
  }

  private assertInProgress(session: { status: string }) {
    if (session.status !== 'in_progress') {
      throw new ConflictException(CODING_SESSION_COMPLETED_ERROR);
    }
  }

  private async findReplay(
    sessionId: string,
    userId: string,
    executionId: string,
    dto: ExecuteCodingDto,
    operation: 'run' | 'submit'
  ) {
    let execution;
    try {
      execution = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingExecution.findFirst({ where: { id: executionId, userId } })
      );
    } catch (error) {
      throw this.databaseError(error);
    }
    if (!execution) return null;
    this.assertSameExecutionRequest(execution, sessionId, dto, operation);
    return this.executionSummary(execution);
  }

  private assertSameExecutionRequest(
    execution: {
      sessionId: string;
      problemId: string;
      operation: string;
      language: string;
      sourceCode: string;
    },
    sessionId: string,
    dto: ExecuteCodingDto,
    operation: 'run' | 'submit'
  ) {
    assertSameIdempotentRequest(
      'coding-execution',
      {
        sessionId: execution.sessionId,
        problemId: execution.problemId,
        operation: execution.operation,
        language: execution.language,
        code: execution.sourceCode,
      },
      {
        sessionId,
        problemId: dto.problemId,
        operation,
        language: dto.language,
        code: dto.code,
      }
    );
  }

  private executionSummary(execution: {
    id: string;
    sessionId: string;
    operation: string;
    status: string;
    createdAt: Date;
  }) {
    return {
      id: execution.id,
      sessionId: execution.sessionId,
      operation: execution.operation,
      status: execution.status,
      createdAt: execution.createdAt,
    };
  }

  private async createExecution(
    sessionId: string,
    userId: string,
    dto: ExecuteCodingDto,
    examples: unknown,
    operation: 'run' | 'submit',
    quotaReservation: {
      quotaKey: string;
      itemKey: string;
      ttlSeconds: number;
      reservationToken: string;
    } | null,
    executionId: string
  ) {
    const queueJobId = this.jobs.getJobId(JOB_QUEUE_NAMES.CODING_EXECUTION, executionId);
    let execution;
    try {
      execution = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingExecution.create({
          data: {
            id: executionId,
            sessionId,
            userId,
            problemId: dto.problemId,
            operation,
            language: dto.language,
            status: 'queued',
            sourceCode: dto.code,
            examples: examples as Prisma.InputJsonValue,
            queueJobId,
            quotaKey: quotaReservation?.quotaKey ?? null,
            quotaItemKey: quotaReservation?.itemKey ?? null,
            quotaTtlSeconds: quotaReservation?.ttlSeconds ?? null,
            quotaReservationToken: quotaReservation?.reservationToken ?? null,
          },
        })
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        const replay = await this.findReplay(sessionId, userId, executionId, dto, operation);
        if (replay) return replay;
      }
      throw this.databaseError(error);
    }

    const jobData: ICodingExecutionJobData = {
      idempotencyKey: executionId,
      executionId,
      sessionId,
      userId,
      problemId: dto.problemId,
      operation,
      code: dto.code,
      language: dto.language,
      examples,
      quotaReservation,
    };
    try {
      await this.jobs.enqueue(JOB_QUEUE_NAMES.CODING_EXECUTION, jobData, 'execute');
    } catch (error) {
      try {
        await this.postgres.withTenantContext(userId, (transaction) =>
          transaction.codingExecution.updateMany({
            where: { id: executionId, userId, status: 'queued' },
            data: {
              status: 'failed',
              failureMessage: CODING_EXECUTION_FAILED,
              completedAt: new Date(),
            },
          })
        );
      } catch (persistenceError) {
        this.logger.error(
          { executionId, err: persistenceError },
          'Failed to persist coding execution queue failure'
        );
      }
      throw error;
    }
    return this.executionSummary(execution);
  }

  private async reserveExecutionCapacity(userId: string) {
    let reservation;
    try {
      reservation = await this.redis.reserveQuota(
        `coding-execution:${userId}`,
        CODING_EXECUTION_RATE_LIMIT,
        CODING_EXECUTION_RATE_WINDOW_SECONDS
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Coding execution rate limiter unavailable');
      throw new ServiceUnavailableException(
        'Code execution rate limiter is temporarily unavailable',
        { cause: error }
      );
    }
    if (!reservation.allowed) {
      throw new HttpException('Code execution rate limit exceeded', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private database(): PostgresPrismaClient {
    return requireCodingDatabase(this.postgres);
  }

  private databaseError(error: unknown) {
    return toCodingDatabaseError(this.logger, error);
  }

  // Otherwise a submission whose runner died blocks the problem until midnight.
  private async releaseLostSubmissions(userId: string, problemId: string) {
    const lost = await failLostSubmissions({ postgres: this.postgres, userId, problemId });
    for (const reservation of lost) {
      this.logger.warn({ userId, problemId }, 'Released the reservation of a lost submission');
      await this.releaseReservation(
        reservation.quotaKey,
        reservation.itemKey,
        reservation.ttlSeconds,
        reservation.reservationToken
      );
    }
  }

  private async releaseReservation(
    quotaKey: string,
    itemKey: string,
    ttlSeconds: number,
    reservationToken: string
  ) {
    try {
      await this.redis.finalizeUniqueQuota(
        quotaKey,
        itemKey,
        'release',
        ttlSeconds,
        reservationToken
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to release a coding solve reservation');
    }
  }
}
