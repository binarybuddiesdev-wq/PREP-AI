import {
  Injectable,
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ConflictException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { findAssignedQuestionText } from './theory-assigned-question.js';
import { toPublicSession } from './theory-responses.js';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { StartSessionDto, SubmitAnswerDto } from './dto/index.js';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import {
  assertSameIdempotentRequest,
  createIdempotencyOperationId,
  getLocalTestModeStatus,
  getSecondsUntilUtcMidnight,
  getTheoryLimits,
  getUtcDay,
  isUniqueViolation,
  requireIdempotencyKey,
  requireUserRole,
  theorySessionQuotaKey,
} from '@/common/index.js';
import { enqueueBestEffort } from '@/common/jobs/enqueue-best-effort.js';
import { requirePostgresClient } from '@/prisma/postgres-availability.js';
import type { TheoryAnswer, TheorySession } from '@/generated/postgresql-client/index.js';
import { createTheoryAnswerId } from './theory-idempotency.js';
import {
  THEORY_DAILY_LIMIT_REACHED,
  THEORY_QUESTIONS_LIMIT_EXCEEDED,
  THEORY_QUESTION_ALREADY_ANSWERED,
  THEORY_SESSION_NOT_FOUND,
  THEORY_SESSION_ALREADY_COMPLETED,
  THEORY_TOPIC_ID_REQUIRED,
  THEORY_DATABASE_UNAVAILABLE,
  THEORY_ANSWER_EVALUATION_IN_PROGRESS,
} from '@/common/constants/api.constants.js';
import { TOPIC_NOT_FOUND } from '@/common/schemas/topics/topics.response.schema.js';
import { QuestionAssignmentService } from '@/modules/question-bank/question-assignment.service.js';
import { QuestionBankReplenishmentService } from '@/modules/question-bank/question-bank-replenishment.service.js';

const MIN_PDF_STUDY_SOURCES = 1;
const MAX_PDF_STUDY_SOURCES = 5;

@Injectable()
export class TheoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly redis: RedisService,
    private readonly jobs: JobQueueService,
    private readonly config: ConfigService,
    @InjectPinoLogger(TheoryService.name) private readonly logger: PinoLogger,
    @Optional() private readonly questionAssignment?: QuestionAssignmentService,
    @Optional() private readonly questionBank?: QuestionBankReplenishmentService
  ) {}

  async getStats(userId: string, localTestMode = false) {
    const role = await requireUserRole(this.prisma, userId);
    const quotaKey = theorySessionQuotaKey(userId, getUtcDay(), localTestMode);
    let used: number;
    try {
      used = await this.redis.getQuotaUsage(quotaKey);
    } catch (error: unknown) {
      this.logger.warn({ userId, err: error }, 'Could not load theory session quota usage');
      throw new ServiceUnavailableException('Practice usage is temporarily unavailable', {
        cause: error,
      });
    }

    const limits = getTheoryLimits(role, this.config, localTestMode);
    return {
      dailySessions: { used, limit: limits.dailySessions },
      questionsPerSession: limits.questionsPerSession,
      localTestMode: {
        ...getLocalTestModeStatus(this.config),
        active: localTestMode,
      },
    };
  }

  async startSession(
    dto: StartSessionDto,
    userId: string,
    idempotencyKey: string | undefined,
    localTestMode = false
  ) {
    const validatedIdempotencyKey = requireIdempotencyKey(idempotencyKey);
    const { mode, difficulty, totalQuestions, topicId, pdfIds } = dto;

    if (mode === 'topic' && !topicId) {
      throw new BadRequestException(THEORY_TOPIC_ID_REQUIRED);
    }
    if (mode !== 'pdf' && pdfIds !== undefined) {
      throw new BadRequestException('PDF source IDs are only supported in PDF study mode');
    }
    if (
      mode === 'pdf' &&
      (!pdfIds || pdfIds.length < MIN_PDF_STUDY_SOURCES || pdfIds.length > MAX_PDF_STUDY_SOURCES)
    ) {
      throw new BadRequestException('Select between one and five PDFs for study mode');
    }

    this.database();

    const sessionId = createIdempotencyOperationId(
      userId,
      'theory-session',
      validatedIdempotencyKey
    );
    const requestedFingerprintFields = this.toSessionFingerprintFields({
      mode,
      difficulty,
      totalQuestions,
      topicId: topicId ?? null,
      pdfIds: pdfIds ?? [],
    });
    const findExistingSession = () =>
      this.postgres.withTenantContext(userId, (transaction) =>
        transaction.theorySession.findFirst({ where: { id: sessionId, userId } })
      );
    const replayExistingSession = (existing: TheorySession) => {
      assertSameIdempotentRequest(
        'theory-session',
        this.toSessionFingerprintFields({
          ...existing,
          // A short bank or model lowers the stored count after the request was accepted.
          totalQuestions:
            existing.totalQuestions < totalQuestions ? totalQuestions : existing.totalQuestions,
        }),
        requestedFingerprintFields
      );
      return toPublicSession(existing);
    };

    const existingSession = await findExistingSession();
    if (existingSession) return replayExistingSession(existingSession);

    const role = await requireUserRole(this.prisma, userId);
    const limits = getTheoryLimits(role, this.config, localTestMode);

    if (totalQuestions > limits.questionsPerSession) {
      throw new BadRequestException(THEORY_QUESTIONS_LIMIT_EXCEEDED);
    }

    let pdfSources: Array<{ id: string; activeRevision: number }> = [];
    if (mode === 'topic') {
      const topic = await this.prisma.topic.findUnique({ where: { id: topicId! } });
      if (!topic) throw new NotFoundException(TOPIC_NOT_FOUND);
    } else if (mode === 'pdf') {
      pdfSources = await this.prisma.pdfSource.findMany({
        where: {
          id: { in: pdfIds! },
          userId,
          status: { in: ['ready', 'processing'] },
          activeRevision: { gt: 0 },
        },
        select: { id: true, activeRevision: true },
      });
      if (pdfSources.length !== pdfIds!.length) {
        throw new BadRequestException('Select only PDFs that are yours and ready for study');
      }
    }

    const quotaKey = theorySessionQuotaKey(userId, getUtcDay(), localTestMode);
    let isQuotaReserved: boolean;
    try {
      isQuotaReserved = await this.reserveDailySessionQuota(quotaKey, limits.dailySessions);
    } catch (error: unknown) {
      const concurrentSession = await findExistingSession();
      if (concurrentSession) return replayExistingSession(concurrentSession);
      throw error;
    }
    if (!isQuotaReserved) {
      const concurrentSession = await findExistingSession();
      if (concurrentSession) return replayExistingSession(concurrentSession);
      throw new HttpException(
        { message: THEORY_DAILY_LIMIT_REACHED, code: ERROR_CODES.DAILY_SESSION_LIMIT },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    let session: TheorySession;
    try {
      session = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.theorySession.create({
          data: {
            id: sessionId,
            userId,
            topicId: topicId ?? null,
            mode,
            difficulty,
            totalQuestions,
            questionsAnswered: 0,
            avgScore: 0,
            status: 'in_progress',
            pdfIds: mode === 'pdf' ? pdfIds! : [],
            pdfRevisions:
              mode === 'pdf'
                ? Object.fromEntries(pdfSources.map((source) => [source.id, source.activeRevision]))
                : undefined,
            pdfGenerationStatus: mode === 'pdf' ? 'queued' : null,
            pdfGenerationError: null,
          },
        })
      );
    } catch (error: unknown) {
      await this.releaseDailySessionQuota(quotaKey);
      if (isUniqueViolation(error)) {
        const concurrentSession = await findExistingSession();
        if (concurrentSession) return replayExistingSession(concurrentSession);
      }
      throw error;
    }

    this.logger.info({ sessionId: session.id, userId, mode, difficulty }, 'Theory session started');

    if (mode === 'pdf') {
      await enqueueBestEffort(this.jobs, this.logger, {
        queueName: JOB_QUEUE_NAMES.PDF_QUESTION_GENERATION,
        data: { idempotencyKey: `pdf-study:${session.id}`, sessionId: session.id },
        jobName: 'generate',
        logContext: { sessionId: session.id },
        failureMessage:
          'PDF study session persisted as queued; worker reconciliation will dispatch it',
      });
    }

    return toPublicSession(session);
  }

  private async reserveDailySessionQuota(quotaKey: string, dailyLimit: number): Promise<boolean> {
    try {
      const quota = await this.redis.reserveQuota(
        quotaKey,
        dailyLimit,
        getSecondsUntilUtcMidnight()
      );
      return quota.allowed;
    } catch (error: unknown) {
      this.logger.warn(
        { err: error },
        'Redis daily quota unavailable; refusing session start to protect the limit'
      );
      throw new ServiceUnavailableException('Session quota service is temporarily unavailable', {
        cause: error,
      });
    }
  }

  private async releaseDailySessionQuota(quotaKey: string): Promise<void> {
    try {
      await this.redis.releaseQuota(quotaKey);
    } catch (error: unknown) {
      this.logger.warn({ err: error }, 'Could not release reserved theory session quota');
    }
  }

  private toSessionFingerprintFields(session: {
    mode: string;
    difficulty: string;
    totalQuestions: number;
    topicId: string | null;
    pdfIds: string[];
  }) {
    return {
      mode: session.mode,
      difficulty: session.difficulty,
      totalQuestions: session.totalQuestions,
      topicId: session.topicId,
      pdfIds: session.pdfIds,
    };
  }

  private database(): void {
    requirePostgresClient(this.postgres, THEORY_DATABASE_UNAVAILABLE);
  }

  async submitAnswer(
    sessionId: string,
    userId: string,
    dto: SubmitAnswerDto,
    idempotencyKey: string
  ) {
    requireIdempotencyKey(idempotencyKey);
    this.database();
    const answerId = createTheoryAnswerId(sessionId, idempotencyKey);
    const fingerprintScope = `theory-answer:${sessionId}`;
    const requestedFingerprintFields = {
      questionId: dto.questionId,
      userAnswer: dto.userAnswer,
      timeTaken: dto.timeTaken ?? null,
    };
    const replayAnswer = (existing: TheoryAnswer) => {
      assertSameIdempotentRequest(
        fingerprintScope,
        {
          questionId: existing.questionId,
          userAnswer: existing.userAnswer,
          timeTaken: existing.timeTaken,
        },
        requestedFingerprintFields
      );
      return existing;
    };

    const { session, existingAnswer } = await this.postgres.withTenantContext(
      userId,
      async (transaction) => {
        const ownedSession = await transaction.theorySession.findFirst({
          where: { id: sessionId, userId },
        });
        if (!ownedSession) return { session: null, existingAnswer: null };
        const answer = await transaction.theoryAnswer.findFirst({
          where: { id: answerId, sessionId },
        });
        return { session: ownedSession, existingAnswer: answer };
      }
    );
    if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
    if (existingAnswer) return replayAnswer(existingAnswer);
    if (session.status === 'completed')
      throw new ConflictException(THEORY_SESSION_ALREADY_COMPLETED);
    if (session.questionsAnswered >= session.totalQuestions) {
      throw new ConflictException(THEORY_QUESTIONS_LIMIT_EXCEEDED);
    }

    const questionText = await findAssignedQuestionText(this.prisma, session, dto.questionId);

    let answer: TheoryAnswer;
    try {
      answer = await this.postgres.withTenantContext(userId, async (tx) => {
        const replay = await tx.theoryAnswer.findFirst({ where: { id: answerId, sessionId } });
        if (replay) return replayAnswer(replay);

        const slot = await tx.theorySession.updateMany({
          where: {
            id: sessionId,
            userId,
            status: 'in_progress',
            questionsAnswered: { lt: session.totalQuestions },
          },
          data: { questionsAnswered: { increment: 1 } },
        });
        if (slot.count === 0) throw new ConflictException(THEORY_QUESTIONS_LIMIT_EXCEEDED);
        // The row update above serialises submissions, so this cannot race. A second answer
        // would use a second slot, so a failed evaluation is not re-answered either.
        const answered = await tx.theoryAnswer.count({
          where: { sessionId, questionId: dto.questionId },
        });
        if (answered > 0) throw new ConflictException(THEORY_QUESTION_ALREADY_ANSWERED);

        return tx.theoryAnswer.create({
          data: {
            id: answerId,
            sessionId,
            questionId: dto.questionId,
            questionText,
            userAnswer: dto.userAnswer,
            aiScore: null,
            aiFeedback: null,
            status: 'queued',
            timeTaken: dto.timeTaken ?? null,
          },
        });
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        const replay = await this.postgres.withTenantContext(userId, (transaction) =>
          transaction.theoryAnswer.findFirst({ where: { id: answerId, sessionId } })
        );
        if (replay) return replayAnswer(replay);
      }
      throw error;
    }

    await enqueueBestEffort(this.jobs, this.logger, {
      queueName: JOB_QUEUE_NAMES.THEORY_EVALUATION,
      data: { idempotencyKey: answer.id, answerId: answer.id },
      jobName: 'evaluate',
      logContext: { answerId: answer.id },
      failureMessage: 'Theory answer persisted; worker will redispatch the queued evaluation',
    });

    this.logger.info({ sessionId, answerId: answer.id }, 'Theory answer submitted');
    return answer;
  }

  async getAnswerEvaluation(sessionId: string, answerId: string, userId: string) {
    this.database();

    return this.postgres.withTenantContext(userId, async (transaction) => {
      const session = await transaction.theorySession.findFirst({
        where: { id: sessionId, userId },
      });
      if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
      const answer = await transaction.theoryAnswer.findFirst({
        where: { id: answerId, sessionId },
      });
      if (!answer) throw new NotFoundException('Theory answer not found');
      return answer;
    });
  }

  async completeSession(sessionId: string, userId: string) {
    this.database();

    const updated = await this.postgres.withTenantContext(userId, async (transaction) => {
      const session = await transaction.theorySession.findFirst({
        where: { id: sessionId, userId },
        include: { answers: true },
      });
      if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
      if (session.status === 'completed') {
        const { answers: _answers, ...completedSession } = session;
        return completedSession;
      }

      if (
        session.answers.some((answer) => answer.status === 'queued' || answer.status === 'running')
      ) {
        throw new ConflictException(THEORY_ANSWER_EVALUATION_IN_PROGRESS);
      }

      const scoredAnswers = session.answers.filter((answer) => answer.aiScore !== null);
      const avgScore =
        scoredAnswers.length > 0
          ? scoredAnswers.reduce((sum, answer) => sum + (answer.aiScore ?? 0), 0) /
            scoredAnswers.length
          : 0;

      const completion = await transaction.theorySession.updateMany({
        where: {
          id: sessionId,
          userId,
          status: 'in_progress',
          questionsAnswered: session.answers.length,
        },
        data: {
          status: 'completed',
          avgScore: Math.round(avgScore * 10) / 10,
          completedAt: new Date(),
        },
      });
      if (completion.count === 0) {
        const concurrentResult = await transaction.theorySession.findFirst({
          where: { id: sessionId, userId },
        });
        if (!concurrentResult) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
        if (concurrentResult.status === 'completed') return concurrentResult;
        throw new ConflictException(
          'Cannot complete the session while an answer is still being processed'
        );
      }

      const completedSession = await transaction.theorySession.findFirst({
        where: { id: sessionId, userId },
      });
      if (!completedSession) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
      return completedSession;
    });

    this.logger.info({ sessionId, avgScore: updated.avgScore }, 'Session completed');
    return toPublicSession(updated);
  }

  async getSessionDetail(sessionId: string, userId: string) {
    this.database();

    return this.postgres.withTenantContext(userId, async (transaction) => {
      const session = await transaction.theorySession.findFirst({
        where: { id: sessionId, userId },
        include: { answers: true },
      });
      if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
      return toPublicSession(session);
    });
  }
}
