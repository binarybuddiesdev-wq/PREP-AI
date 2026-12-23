import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { toPublicPdfQuestion } from './theory-responses.js';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { GetSessionQuestionsDto } from './dto/index.js';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { getErrorName } from '@/common/index.js';
import { requirePostgresClient } from '@/prisma/postgres-availability.js';
import type { TheorySession } from '@/generated/postgresql-client/index.js';
import {
  THEORY_AI_TOKEN_BUDGET_REACHED,
  THEORY_DATABASE_UNAVAILABLE,
  THEORY_MODE_NOT_SUPPORTED,
  THEORY_SESSION_NOT_FOUND,
  THEORY_TOPIC_ID_REQUIRED,
} from '@/common/constants/api.constants.js';
import { QuestionAssignmentService } from '@/modules/question-bank/question-assignment.service.js';
import { QuestionBankReplenishmentService } from '@/modules/question-bank/question-bank-replenishment.service.js';
import { TheoryInsightsService } from './theory-insights.service.js';

/** Picks the questions a practice session serves, per mode (topic, weak areas, PDF). */
@Injectable()
export class TheoryQuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly insights: TheoryInsightsService,
    @InjectPinoLogger(TheoryQuestionsService.name) private readonly logger: PinoLogger,
    @Optional() private readonly questionAssignment?: QuestionAssignmentService,
    @Optional() private readonly questionBank?: QuestionBankReplenishmentService
  ) {}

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
      throw new ConflictException({
        message: 'PDF study questions are still being generated',
        code: ERROR_CODES.PDF_QUESTIONS_PENDING,
      });
    }
    if (session.pdfGenerationStatus === 'failed') {
      throw new ServiceUnavailableException(this.describePdfGenerationFailure(session));
    }
    return Array.isArray(session.pdfQuestions)
      ? session.pdfQuestions.slice(0, limit).map(toPublicPdfQuestion)
      : [];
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
    await this.recordServedCount(session, userId, limit, assignedIds.length);
    await this.requestTopicQuestionRefill(session);
    return this.loadQuestionsInAssignedOrder(assignedIds);
  }

  private async loadWeakQuestions(session: TheorySession, userId: string, limit: number) {
    const weakTopicIds = await this.insights.getWeakTopicIds(userId);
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
    await this.recordServedCount(session, userId, limit, assignedIds.length);
    return this.loadQuestionsInAssignedOrder(assignedIds);
  }

  // A bank smaller than the request must not leave the session looking unfinished.
  private async recordServedCount(
    session: TheorySession,
    userId: string,
    limit: number,
    served: number
  ) {
    const isWholeSession = limit >= session.totalQuestions;
    if (!isWholeSession || served === 0 || served >= session.totalQuestions) return;
    await this.postgres.withTenantContext(userId, (transaction) =>
      transaction.theorySession.updateMany({
        where: { id: session.id, userId, questionsAnswered: { lte: served } },
        data: { totalQuestions: served },
      })
    );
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

  private database(): void {
    requirePostgresClient(this.postgres, THEORY_DATABASE_UNAVAILABLE);
  }
}
