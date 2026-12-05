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
  createIdempotencyOperationId,
  createIdempotencyRequestFingerprint,
  getLocalTestModeStatus,
  getTheoryLimits,
  requireIdempotencyKey,
} from '@/common/index.js';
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
  IDEMPOTENCY_KEY_REUSED,
  THEORY_ANSWER_EVALUATION_IN_PROGRESS,
} from '@/common/constants/api.constants.js';
import { TOPIC_NOT_FOUND } from '@/common/schemas/topics/topics.response.schema.js';
import { QuestionAssignmentService } from '@/modules/question-bank/question-assignment.service.js';
import { QuestionBankReplenishmentService } from '@/modules/question-bank/question-bank-replenishment.service.js';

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
    const user = await this.prisma.user.findUnique({
      where: { clerkUserId: userId },
      select: { role: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const utcDay = new Date().toISOString().slice(0, 10);
    const quotaKey = `quota:${userId}:${utcDay}:theory_sessions${localTestMode ? ':local-test' : ''}`;
    let used: number;
    try {
      used = await this.redis.getQuotaUsage(quotaKey);
    } catch (error: unknown) {
      this.logger.warn({ userId, error }, 'Could not load theory session quota usage');
      throw new ServiceUnavailableException('Practice usage is temporarily unavailable', {
        cause: error,
      });
    }

    const limits = getTheoryLimits(user.role, this.config, localTestMode);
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
    if (mode === 'pdf' && (!pdfIds || pdfIds.length < 1 || pdfIds.length > 5)) {
      throw new BadRequestException('Select between one and five PDFs for study mode');
    }

    const pg = this.postgres.client_;
    if (!pg) {
      throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);
    }

    const sessionId = createIdempotencyOperationId(
      userId,
      'theory-session',
      validatedIdempotencyKey
    );
    const requestFingerprint = this.createSessionFingerprint({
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

    const existingSession = await findExistingSession();
    if (existingSession) return this.replaySession(existingSession, requestFingerprint);

    const user = await this.prisma.user.findUnique({
      where: { clerkUserId: userId },
      select: { role: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const limits = getTheoryLimits(user.role, this.config, localTestMode);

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

    const now = new Date();
    const utcDay = now.toISOString().slice(0, 10);
    const today = new Date(`${utcDay}T00:00:00.000Z`);
    const secondsUntilUtcMidnight = Math.max(
      1,
      Math.ceil((today.getTime() + 86_400_000 - now.getTime()) / 1000)
    );
    const quotaKey = `quota:${userId}:${utcDay}:theory_sessions${localTestMode ? ':local-test' : ''}`;
    try {
      const quota = await this.redis.reserveQuota(
        quotaKey,
        limits.dailySessions,
        secondsUntilUtcMidnight
      );
      if (!quota.allowed) {
        const concurrentSession = await findExistingSession();
        if (concurrentSession) return this.replaySession(concurrentSession, requestFingerprint);
        throw new ForbiddenException(THEORY_DAILY_LIMIT_REACHED);
      }
    } catch (error: unknown) {
      if (error instanceof ForbiddenException) throw error;
      const concurrentSession = await findExistingSession();
      if (concurrentSession) return this.replaySession(concurrentSession, requestFingerprint);
      this.logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'Redis daily quota unavailable; refusing session start to protect the limit'
      );
      throw new ServiceUnavailableException('Session quota service is temporarily unavailable', {
        cause: error,
      });
    }

    let session: Awaited<ReturnType<typeof pg.theorySession.create>>;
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
      try {
        await this.redis.releaseQuota(quotaKey);
      } catch (releaseError: unknown) {
        this.logger.warn(
          { error: releaseError instanceof Error ? releaseError.message : String(releaseError) },
          'Could not release reserved theory session quota'
        );
      }
      if (this.isUniqueViolation(error)) {
        const concurrentSession = await findExistingSession();
        if (concurrentSession) return this.replaySession(concurrentSession, requestFingerprint);
      }
      throw error;
    }

    this.logger.info({ sessionId: session.id, userId, mode, difficulty }, 'Theory session started');

    if (mode === 'pdf') {
      try {
        await this.jobs.enqueue(
          JOB_QUEUE_NAMES.PDF_QUESTION_GENERATION,
          { idempotencyKey: `pdf-study:${session.id}`, sessionId: session.id },
          'generate'
        );
      } catch (error) {
        this.logger.warn(
          {
            sessionId: session.id,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          },
          'PDF study session persisted as queued; worker reconciliation will dispatch it'
        );
      }
    }

    return session;
  }

  private createSessionFingerprint(input: {
    mode: string;
    difficulty: string;
    totalQuestions: number;
    topicId: string | null;
    pdfIds: string[];
  }): string {
    return createIdempotencyRequestFingerprint('theory-session', input);
  }

  private replaySession<
    T extends {
      mode: string;
      difficulty: string;
      totalQuestions: number;
      topicId: string | null;
      pdfIds: string[];
    },
  >(session: T, requestFingerprint: string): T {
    const persistedFingerprint = this.createSessionFingerprint({
      mode: session.mode,
      difficulty: session.difficulty,
      totalQuestions: session.totalQuestions,
      topicId: session.topicId,
      pdfIds: session.pdfIds,
    });
    if (persistedFingerprint !== requestFingerprint) {
      throw new ConflictException(IDEMPOTENCY_KEY_REUSED);
    }
    return session;
  }

  private isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }

  async getSessionQuestions(sessionId: string, userId: string, dto: GetSessionQuestionsDto) {
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

    const session = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findFirst({ where: { id: sessionId, userId } })
    );
    if (!session) throw new NotFoundException(THEORY_SESSION_NOT_FOUND);

    const limit = dto.limit ?? session.totalQuestions;

    let questions;

    if (session.mode === 'pdf') {
      if (session.pdfGenerationStatus === 'queued' || session.pdfGenerationStatus === 'running') {
        throw new ConflictException('PDF study questions are still being generated');
      }
      if (session.pdfGenerationStatus === 'failed') {
        if (session.pdfGenerationError === 'daily_ai_token_budget_exceeded') {
          throw new ServiceUnavailableException(THEORY_AI_TOKEN_BUDGET_REACHED);
        }
        if (session.pdfGenerationError === 'unsafe_source_content') {
          throw new ServiceUnavailableException(
            'PDF content could not be safely used to generate questions'
          );
        }
        throw new ServiceUnavailableException('PDF study questions could not be generated');
      }
      questions = Array.isArray(session.pdfQuestions) ? session.pdfQuestions.slice(0, limit) : [];
    } else if (session.mode === 'topic') {
      if (!session.topicId) throw new BadRequestException(THEORY_TOPIC_ID_REQUIRED);
      const candidates = await this.prisma.question.findMany({
        where: {
          topicId: session.topicId,
          difficulty: session.difficulty,
        },
        select: { id: true },
      });
      let assignedIds = candidates.map(({ id }) => id);
      if (this.questionAssignment) {
        assignedIds = await this.questionAssignment.assignTheoryQuestions(
          userId,
          sessionId,
          `${session.topicId}:${session.difficulty}`,
          assignedIds,
          limit
        );
      } else {
        assignedIds = assignedIds.slice(0, limit);
      }
      const topic = await this.prisma.topic.findUnique({
        where: { id: session.topicId },
        select: { slug: true },
      });
      if (topic && this.questionBank) {
        await this.questionBank
          .request({ kind: 'theory', topic: topic.slug, difficulty: session.difficulty })
          .catch((error: unknown) =>
            this.logger.warn(
              { sessionId, errorName: error instanceof Error ? error.name : 'UnknownError' },
              'Could not queue theory question refill'
            )
          );
      }
      const selected = assignedIds.length
        ? await this.prisma.question.findMany({
            where: { id: { in: assignedIds } },
            select: {
              id: true,
              question: true,
              topicId: true,
              difficulty: true,
            },
          })
        : [];
      const selectedById = new Map(selected.map((question) => [question.id, question]));
      questions = assignedIds.flatMap((id) =>
        selectedById.has(id) ? [selectedById.get(id)!] : []
      );
    } else if (session.mode === 'weak') {
      const weakTopicIds = await this.getWeakTopicIds(userId);
      const candidates = await this.prisma.question.findMany({
        where: {
          ...(weakTopicIds.length > 0 ? { topicId: { in: weakTopicIds } } : {}),
          difficulty: session.difficulty,
        },
        select: { id: true },
      });
      let assignedIds = candidates.map(({ id }) => id);
      if (this.questionAssignment) {
        assignedIds = await this.questionAssignment.assignTheoryQuestions(
          userId,
          sessionId,
          `weak:${session.difficulty}`,
          assignedIds,
          limit
        );
      } else {
        assignedIds = assignedIds.slice(0, limit);
      }
      const selected = assignedIds.length
        ? await this.prisma.question.findMany({
            where: { id: { in: assignedIds } },
            select: {
              id: true,
              question: true,
              topicId: true,
              difficulty: true,
            },
          })
        : [];
      const selectedById = new Map(selected.map((question) => [question.id, question]));
      questions = assignedIds.flatMap((id) =>
        selectedById.has(id) ? [selectedById.get(id)!] : []
      );
    } else {
      throw new BadRequestException(THEORY_MODE_NOT_SUPPORTED);
    }

    this.logger.info({ sessionId, count: questions.length }, 'Session questions fetched');
    return questions;
  }

  async submitAnswer(
    sessionId: string,
    userId: string,
    dto: SubmitAnswerDto,
    idempotencyKey: string
  ) {
    requireIdempotencyKey(idempotencyKey);
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);
    const answerId = createTheoryAnswerId(sessionId, idempotencyKey);
    const fingerprint = createIdempotencyRequestFingerprint(`theory-answer:${sessionId}`, {
      questionId: dto.questionId ?? null,
      questionText: dto.questionText,
      userAnswer: dto.userAnswer,
      timeTaken: dto.timeTaken ?? null,
    });
    const assertSameRequest = (answer: {
      questionId: string | null;
      questionText: string;
      userAnswer: string;
      timeTaken: number | null;
    }) => {
      const persistedFingerprint = createIdempotencyRequestFingerprint(
        `theory-answer:${sessionId}`,
        {
          questionId: answer.questionId,
          questionText: answer.questionText,
          userAnswer: answer.userAnswer,
          timeTaken: answer.timeTaken,
        }
      );
      if (persistedFingerprint !== fingerprint) throw new ConflictException(IDEMPOTENCY_KEY_REUSED);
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
    if (existingAnswer) {
      assertSameRequest(existingAnswer);
      return existingAnswer;
    }
    if (session.status === 'completed')
      throw new ConflictException(THEORY_SESSION_ALREADY_COMPLETED);
    if (session.questionsAnswered >= session.totalQuestions) {
      throw new ConflictException(THEORY_QUESTIONS_LIMIT_EXCEEDED);
    }

    let answer: Awaited<ReturnType<typeof pg.theoryAnswer.create>>;
    try {
      answer = await this.postgres.withTenantContext(userId, async (tx) => {
        const replay = await tx.theoryAnswer.findFirst({ where: { id: answerId, sessionId } });
        if (replay) {
          assertSameRequest(replay);
          return replay;
        }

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
      if ((error as { code?: string })?.code === 'P2002') {
        const replay = await this.postgres.withTenantContext(userId, (transaction) =>
          transaction.theoryAnswer.findFirst({ where: { id: answerId, sessionId } })
        );
        if (replay) {
          assertSameRequest(replay);
          return replay;
        }
      }
      throw error;
    }

    try {
      await this.jobs.enqueue(
        JOB_QUEUE_NAMES.THEORY_EVALUATION,
        { idempotencyKey: answer.id, answerId: answer.id },
        'evaluate'
      );
    } catch (error: unknown) {
      this.logger.warn(
        { answerId: answer.id, err: error },
        'Theory answer persisted; worker will redispatch the queued evaluation'
      );
    }

    this.logger.info({ sessionId, answerId: answer.id }, 'Theory answer submitted');
    return answer;
  }

  async getAnswerEvaluation(sessionId: string, answerId: string, userId: string) {
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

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
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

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
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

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
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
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
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

    const completedSessions = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findMany({
        where: { userId, status: 'completed', topicId: { not: null } },
      })
    );

    const topicMap = new Map<string, { scores: number[]; lastPracticed: Date }>();
    for (const s of completedSessions) {
      if (!s.topicId) continue;
      const existing = topicMap.get(s.topicId) || { scores: [], lastPracticed: s.startedAt };
      existing.scores.push(s.avgScore);
      if (s.startedAt > existing.lastPracticed) existing.lastPracticed = s.startedAt;
      topicMap.set(s.topicId, existing);
    }

    const weakAreas: {
      topicId: string;
      topicName: string;
      avgScore: number;
      sessionsCount: number;
      lastPracticed: Date | null;
    }[] = [];

    for (const [topicId, data] of topicMap) {
      const avg = data.scores.reduce((a, b) => a + b, 0) / data.scores.length;
      if (avg < 7) {
        const topic = await this.prisma.topic.findUnique({ where: { id: topicId } });
        weakAreas.push({
          topicId,
          topicName: topic?.name ?? 'Unknown Topic',
          avgScore: Math.round(avg * 10) / 10,
          sessionsCount: data.scores.length,
          lastPracticed: data.lastPracticed,
        });
      }
    }

    weakAreas.sort((a, b) => a.avgScore - b.avgScore);

    this.logger.info({ userId, weakAreaCount: weakAreas.length }, 'Weak areas fetched');
    return weakAreas;
  }

  async getScoreTrend(userId: string, dto: GetScoreTrendDto) {
    const pg = this.postgres.client_;
    if (!pg) throw new ServiceUnavailableException(THEORY_DATABASE_UNAVAILABLE);

    const limit = dto.limit ?? 7;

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
      date: s.startedAt.toISOString().split('T')[0],
      avgScore: s.avgScore,
    }));

    this.logger.info({ userId, count: trend.length }, 'Score trend fetched');
    return trend;
  }

  private async getWeakTopicIds(userId: string): Promise<string[]> {
    const pg = this.postgres.client_;
    if (!pg) return [];

    const completedSessions = await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.findMany({
        where: { userId, status: 'completed', topicId: { not: null } },
        select: { topicId: true, avgScore: true },
      })
    );

    const topicScores = new Map<string, number[]>();
    for (const s of completedSessions) {
      if (!s.topicId) continue;
      const scores = topicScores.get(s.topicId) || [];
      scores.push(s.avgScore);
      topicScores.set(s.topicId, scores);
    }

    const weakIds: string[] = [];
    for (const [topicId, scores] of topicScores) {
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      if (avg < 7) weakIds.push(topicId);
    }
    return weakIds;
  }
}
