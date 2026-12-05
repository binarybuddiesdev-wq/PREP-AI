import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import {
  StartSessionDto,
  SubmitAnswerDto,
  GetSessionQuestionsDto,
  GetSessionHistoryDto,
  GetScoreTrendDto,
} from './dto/index.js';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { JobQueueService } from '@/common/jobs/job-queue.service.js';
import { JOB_QUEUE_NAMES } from '@/common/jobs/job-queue.constants.js';
import {
  assertSameIdempotentRequest,
  createIdempotencyOperationId,
  getErrorName,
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
  THEORY_SESSION_NOT_FOUND,
  THEORY_SESSION_ALREADY_COMPLETED,
  THEORY_TOPIC_ID_REQUIRED,
  THEORY_MODE_NOT_SUPPORTED,
  THEORY_DATABASE_UNAVAILABLE,
  THEORY_AI_TOKEN_BUDGET_REACHED,
  THEORY_ANSWER_EVALUATION_IN_PROGRESS,
} from '@/common/constants/api.constants.js';
import { TOPIC_NOT_FOUND } from '@/common/schemas/topics/topics.response.schema.js';
import { QuestionAssignmentService } from '@/modules/question-bank/question-assignment.service.js';
import { QuestionBankReplenishmentService } from '@/modules/question-bank/question-bank-replenishment.service.js';

const MIN_PDF_STUDY_SOURCES = 1;
const MAX_PDF_STUDY_SOURCES = 5;
const WEAK_TOPIC_SCORE_THRESHOLD = 7;
const DEFAULT_HISTORY_PAGE_SIZE = 20;
const DEFAULT_SCORE_TREND_LIMIT = 7;

interface ITopicScoreSummary {
  topicId: string;
  averageScore: number;
  sessionsCount: number;
  lastPracticed: Date;
}

const roundToOneDecimal = (value: number): number => Math.round(value * 10) / 10;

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
        this.toSessionFingerprintFields(existing),
        requestedFingerprintFields
      );
      return existing;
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
      throw new ForbiddenException(THEORY_DAILY_LIMIT_REACHED);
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

    return session;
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

  async getSessionQuestions(sessionId: string, userId: string, dto: GetSessionQuestionsDto) {
    this.database();

    const session = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findFirst({ where: { id: sessionId, userId } })
    );
    if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);

    const limit = dto.limit ?? session.totalQuestions;
    const questions = await this.loadQuestionsForSession(session, userId, limit);

    this.logger.info({ sessionId, count: questions.length }, 'Session questions fetched');
    return questions;
  }

  private loadQuestionsForSession(session: TheorySession, userId: string, limit: number) {
    switch (session.mode) {
      case 'pdf':
        return this.loadPdfQuestions(session, limit);
      case 'topic':
        return this.loadTopicQuestions(session, userId, limit);
      case 'weak':
        return this.loadWeakQuestions(session, userId, limit);
      default:
        throw new BadRequestException(THEORY_MODE_NOT_SUPPORTED);
    }
  }

  private loadPdfQuestions(session: TheorySession, limit: number): unknown[] {
    if (session.pdfGenerationStatus === 'queued' || session.pdfGenerationStatus === 'running') {
      throw new ConflictException('PDF study questions are still being generated');
    }
    if (session.pdfGenerationStatus === 'failed') {
      throw new ServiceUnavailableException(this.describePdfGenerationFailure(session));
    }
    return Array.isArray(session.pdfQuestions) ? session.pdfQuestions.slice(0, limit) : [];
  }

  private describePdfGenerationFailure(session: TheorySession): string {
    if (session.pdfGenerationError === 'daily_ai_token_budget_exceeded') {
      return THEORY_AI_TOKEN_BUDGET_REACHED;
    }
    if (session.pdfGenerationError === 'unsafe_source_content') {
      return 'PDF content could not be safely used to generate questions';
    }
    return 'PDF study questions could not be generated';
  }

  private async loadTopicQuestions(session: TheorySession, userId: string, limit: number) {
    if (!session.topicId) throw new BadRequestException(THEORY_TOPIC_ID_REQUIRED);
    const candidates = await this.prisma.question.findMany({
      where: { topicId: session.topicId, difficulty: session.difficulty },
      select: { id: true },
    });
    const assignedIds = await this.assignQuestionIds(
      userId,
      session.id,
      `${session.topicId}:${session.difficulty}`,
      candidates.map(({ id }) => id),
      limit
    );
    await this.requestTopicQuestionRefill(session);
    return this.loadQuestionsInAssignedOrder(assignedIds);
  }

  private async loadWeakQuestions(session: TheorySession, userId: string, limit: number) {
    const weakTopicIds = await this.getWeakTopicIds(userId);
    const candidates = await this.prisma.question.findMany({
      where: {
        ...(weakTopicIds.length > 0 ? { topicId: { in: weakTopicIds } } : {}),
        difficulty: session.difficulty,
      },
      select: { id: true },
    });
    const assignedIds = await this.assignQuestionIds(
      userId,
      session.id,
      `weak:${session.difficulty}`,
      candidates.map(({ id }) => id),
      limit
    );
    return this.loadQuestionsInAssignedOrder(assignedIds);
  }

  private assignQuestionIds(
    userId: string,
    sessionId: string,
    assignmentScope: string,
    candidateIds: string[],
    limit: number
  ): Promise<string[]> {
    return this.questionAssignment
      ? this.questionAssignment.assignTheoryQuestions(
          userId,
          sessionId,
          assignmentScope,
          candidateIds,
          limit
        )
      : Promise.resolve(candidateIds.slice(0, limit));
  }

  private async requestTopicQuestionRefill(session: TheorySession): Promise<void> {
    if (!this.questionBank || !session.topicId) return;
    const topic = await this.prisma.topic.findUnique({
      where: { id: session.topicId },
      select: { slug: true },
    });
    if (!topic) return;
    try {
      await this.questionBank.request({
        kind: 'theory',
        topic: topic.slug,
        difficulty: session.difficulty,
      });
    } catch (error: unknown) {
      this.logger.warn(
        { sessionId: session.id, errorName: getErrorName(error) },
        'Could not queue theory question refill'
      );
    }
  }

  private async loadQuestionsInAssignedOrder(assignedIds: string[]) {
    if (assignedIds.length === 0) return [];
    const selected = await this.prisma.question.findMany({
      where: { id: { in: assignedIds } },
      select: { id: true, question: true, topicId: true, difficulty: true },
    });
    const selectedById = new Map(selected.map((question) => [question.id, question]));
    return assignedIds.flatMap((id) => {
      const question = selectedById.get(id);
      return question ? [question] : [];
    });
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
      questionId: dto.questionId ?? null,
      questionText: dto.questionText,
      userAnswer: dto.userAnswer,
      timeTaken: dto.timeTaken ?? null,
    };
    const replayAnswer = (existing: TheoryAnswer) => {
      assertSameIdempotentRequest(
        fingerprintScope,
        {
          questionId: existing.questionId,
          questionText: existing.questionText,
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

        return tx.theoryAnswer.create({
          data: {
            id: answerId,
            sessionId,
            questionId: dto.questionId ?? null,
            questionText: dto.questionText,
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
    return updated;
  }

  async getSessionDetail(sessionId: string, userId: string) {
    this.database();

    return this.postgres.withTenantContext(userId, async (transaction) => {
      const session = await transaction.theorySession.findFirst({
        where: { id: sessionId, userId },
        include: { answers: true },
      });
      if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);
      return session;
    });
  }

  async getSessionHistory(userId: string, dto: GetSessionHistoryDto) {
    this.database();

    const page = dto.page ?? 1;
    const limit = dto.limit ?? DEFAULT_HISTORY_PAGE_SIZE;
    const skip = (page - 1) * limit;

    const [sessions, total] = await this.postgres.withTenantContext(userId, (transaction) =>
      Promise.all([
        transaction.theorySession.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        transaction.theorySession.count({ where: { userId } }),
      ])
    );

    this.logger.info({ userId, page, limit, total }, 'Session history fetched');
    return { sessions, total, page, limit };
  }

  async getWeakAreas(userId: string) {
    this.database();

    const weakSummaries = (await this.summarizeTopicScores(userId)).filter(isWeakTopic);
    const topics = weakSummaries.length
      ? await this.prisma.topic.findMany({
          where: { id: { in: weakSummaries.map(({ topicId }) => topicId) } },
          select: { id: true, name: true },
        })
      : [];
    const topicNameById = new Map(topics.map((topic) => [topic.id, topic.name]));

    const weakAreas = weakSummaries
      .map((summary) => ({
        topicId: summary.topicId,
        topicName: topicNameById.get(summary.topicId) ?? 'Unknown Topic',
        avgScore: roundToOneDecimal(summary.averageScore),
        sessionsCount: summary.sessionsCount,
        lastPracticed: summary.lastPracticed,
      }))
      .sort((left, right) => left.avgScore - right.avgScore);

    this.logger.info({ userId, weakAreaCount: weakAreas.length }, 'Weak areas fetched');
    return weakAreas;
  }

  async getScoreTrend(userId: string, dto: GetScoreTrendDto) {
    this.database();

    const limit = dto.limit ?? DEFAULT_SCORE_TREND_LIMIT;

    const sessions = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findMany({
        where: { userId, status: 'completed' },
        orderBy: { startedAt: 'desc' },
        take: limit,
        select: {
          startedAt: true,
          avgScore: true,
        },
      })
    );

    const trend = sessions.reverse().map((s) => ({
      date: getUtcDay(s.startedAt),
      avgScore: s.avgScore,
    }));

    this.logger.info({ userId, count: trend.length }, 'Score trend fetched');
    return trend;
  }

  private async getWeakTopicIds(userId: string): Promise<string[]> {
    const summaries = await this.summarizeTopicScores(userId);
    return summaries.filter(isWeakTopic).map(({ topicId }) => topicId);
  }

  private async summarizeTopicScores(userId: string): Promise<ITopicScoreSummary[]> {
    const completedSessions = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findMany({
        where: { userId, status: 'completed', topicId: { not: null } },
        select: { topicId: true, avgScore: true, startedAt: true },
      })
    );

    const scoresByTopic = new Map<string, { scores: number[]; lastPracticed: Date }>();
    for (const { topicId, avgScore, startedAt } of completedSessions) {
      if (!topicId) continue;
      const entry = scoresByTopic.get(topicId) ?? { scores: [], lastPracticed: startedAt };
      entry.scores.push(avgScore);
      if (startedAt > entry.lastPracticed) entry.lastPracticed = startedAt;
      scoresByTopic.set(topicId, entry);
    }

    return [...scoresByTopic].map(([topicId, { scores, lastPracticed }]) => ({
      topicId,
      averageScore: scores.reduce((total, score) => total + score, 0) / scores.length,
      sessionsCount: scores.length,
      lastPracticed,
    }));
  }
}

function isWeakTopic(summary: ITopicScoreSummary): boolean {
  return summary.averageScore < WEAK_TOPIC_SCORE_THRESHOLD;
}
