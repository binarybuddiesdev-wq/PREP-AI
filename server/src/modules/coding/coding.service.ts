import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import {
  assertSameIdempotentRequest,
  createIdempotencyOperationId,
  requireIdempotencyKey,
} from '@/common/idempotency/index.js';
import { isUniqueViolation } from '@/common/utils/prisma-errors.js';
import {
  CODING_SESSION_COMPLETED_ERROR,
  CODING_SESSION_NOT_FOUND,
} from '@/common/constants/api.constants.js';
import type { PrismaClient as PostgresPrismaClient } from '../../generated/postgresql-client/index.js';
import type { Prisma } from '../../generated/postgresql-client/index.js';
import {
  CodingSessionHistoryDto,
  ListCodingProblemsDto,
  StartCodingSessionDto,
} from './dto/index.js';
import { QuestionAssignmentService } from '@/modules/question-bank/question-assignment.service.js';
import { requireCodingDatabase, toCodingDatabaseError } from './coding-database.js';

const AUTO_SESSION_PROBLEM_COUNT = 10;
const MAX_ASSIGNABLE_PROBLEM_CANDIDATES = 10_000;

/** The problem bank and the coding session lifecycle. Running code, reviews and stats live in their own services. */
@Injectable()
export class CodingService {
  constructor(
    private readonly postgres: PrismaPostgresqlService,
    @InjectPinoLogger(CodingService.name) private readonly logger: PinoLogger,
    @Optional() private readonly questionAssignment?: QuestionAssignmentService
  ) {}

  async listProblems(dto: ListCodingProblemsDto, userId: string) {
    const pg = this.database();
    try {
      const where: Prisma.CodingQuestionWhereInput = {};
      if (dto.topic) where.topic = dto.topic;
      if (dto.difficulty) where.difficulty = dto.difficulty;
      const [problems, acceptedAnswers] = await Promise.all([
        pg.codingQuestion.findMany({
          where,
          select: {
            id: true,
            title: true,
            slug: true,
            description: true,
            difficulty: true,
            topic: true,
          },
          orderBy: [{ difficulty: 'asc' }, { title: 'asc' }],
        }),
        this.postgres.withTenantContext(userId, (transaction) =>
          transaction.codingAnswer.findMany({
            where: { userId, status: 'accepted' },
            select: { problemId: true },
            distinct: ['problemId'],
          })
        ),
      ]);
      const solvedProblemIds = new Set(acceptedAnswers.map(({ problemId }) => problemId));

      return problems.map((problem) => ({
        ...problem,
        isSolved: solvedProblemIds.has(problem.id),
      }));
    } catch (error) {
      throw this.databaseError(error);
    }
  }

  async getProblem(idOrSlug: string) {
    const pg = this.database();
    try {
      const problem = await pg.codingQuestion.findFirst({
        where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
        select: {
          id: true,
          title: true,
          slug: true,
          description: true,
          difficulty: true,
          topic: true,
          examples: true,
          constraints: true,
          codeJs: true,
          codeTs: true,
          codePy: true,
        },
      });
      if (!problem) throw new NotFoundException('Coding problem not found');
      return problem;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.databaseError(error);
    }
  }

  async startSession(
    dto: StartCodingSessionDto,
    userId: string,
    idempotencyKey: string | undefined
  ) {
    const validatedIdempotencyKey = requireIdempotencyKey(idempotencyKey);
    const pg = this.database();
    const sessionId = createIdempotencyOperationId(
      userId,
      'coding-session',
      validatedIdempotencyKey
    );
    const findExistingSession = () =>
      this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingSession.findFirst({ where: { id: sessionId, userId } })
      );

    try {
      const existing = await findExistingSession();
      if (existing) {
        const replay = this.replaySessionStart(existing, dto.problemIds);
        return dto.problemIds?.length ? replay : this.assignAutoProblems(replay, userId, pg);
      }

      const selected = dto.problemIds?.length
        ? await pg.codingQuestion.findMany({
            where: { id: { in: dto.problemIds } },
            select: { id: true },
          })
        : await this.listAssignableProblems(pg);
      const problemIds = selected.map((problem) => problem.id);
      if (dto.problemIds?.length && problemIds.length !== dto.problemIds.length) {
        throw new NotFoundException('One or more coding problems were not found');
      }
      if (problemIds.length === 0) throw new NotFoundException('No coding problems are available');
      const sessionProblemIds = this.resolveSessionProblemIds(dto.problemIds, problemIds);
      const created = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingSession.create({
          data: {
            id: sessionId,
            userId,
            problemIds: sessionProblemIds,
          },
        })
      );
      return dto.problemIds?.length
        ? created
        : this.assignAutoProblems(created, userId, pg, problemIds);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) {
        const winner = await findExistingSession();
        if (winner) {
          const replay = this.replaySessionStart(winner, dto.problemIds);
          return dto.problemIds?.length ? replay : this.assignAutoProblems(replay, userId, pg);
        }
      }
      if (error instanceof ConflictException) throw error;
      throw this.databaseError(error);
    }
  }

  private async assignAutoProblems<T extends { id: string; problemIds: string[] }>(
    session: T,
    userId: string,
    pg: PostgresPrismaClient,
    suppliedCandidates?: string[]
  ): Promise<T> {
    if (!this.questionAssignment || session.problemIds.length) return session;
    const candidates =
      suppliedCandidates ?? (await this.listAssignableProblems(pg)).map(({ id }) => id);
    const problemIds = await this.questionAssignment.assignCodingProblems(
      userId,
      session.id,
      'all-coding-topics',
      candidates,
      AUTO_SESSION_PROBLEM_COUNT
    );
    return { ...session, problemIds };
  }

  private resolveSessionProblemIds(requested: string[] | undefined, available: string[]): string[] {
    if (requested?.length) return available;
    if (this.questionAssignment) return [];
    return available.slice(0, AUTO_SESSION_PROBLEM_COUNT);
  }

  private listAssignableProblems(pg: PostgresPrismaClient) {
    return pg.codingQuestion.findMany({
      select: { id: true },
      take: MAX_ASSIGNABLE_PROBLEM_CANDIDATES,
    });
  }

  private replaySessionStart<T extends { problemIds: string[] }>(
    session: T,
    requestedProblemIds?: string[]
  ): T {
    if (!requestedProblemIds?.length) return session;

    assertSameIdempotentRequest(
      'coding-session',
      { problemIds: [...session.problemIds].sort() },
      { problemIds: [...requestedProblemIds].sort() }
    );
    return session;
  }

  async getSessionDetail(sessionId: string, userId: string) {
    try {
      const session = await this.postgres.withTenantContext(userId, (transaction) =>
        transaction.codingSession.findFirst({
          where: { id: sessionId, userId },
          include: { answers: { orderBy: { createdAt: 'asc' } } },
        })
      );
      if (!session) throw new NotFoundException(CODING_SESSION_NOT_FOUND);
      return session;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.databaseError(error);
    }
  }

  async completeSession(sessionId: string, userId: string) {
    this.database();
    try {
      return await this.postgres.withTenantContext(userId, async (transaction) => {
        const session = await transaction.codingSession.findFirst({
          where: { id: sessionId, userId },
        });
        if (!session) throw new NotFoundException(CODING_SESSION_NOT_FOUND);
        if (session.status === 'completed') return session;
        if (session.status !== 'in_progress') {
          throw new ConflictException(CODING_SESSION_COMPLETED_ERROR);
        }
        const completedAt = new Date();
        const updated = await transaction.codingSession.updateMany({
          where: { id: sessionId, userId, status: 'in_progress' },
          data: { status: 'completed', completedAt },
        });
        if (updated.count !== 1) {
          const concurrentResult = await transaction.codingSession.findFirst({
            where: { id: sessionId, userId },
          });
          if (!concurrentResult) throw new NotFoundException(CODING_SESSION_NOT_FOUND);
          if (concurrentResult.status === 'completed') return concurrentResult;
          throw new ConflictException(CODING_SESSION_COMPLETED_ERROR);
        }
        return { ...session, status: 'completed', completedAt };
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      throw this.databaseError(error);
    }
  }

  async getSessionHistory(userId: string, dto: CodingSessionHistoryDto) {
    this.database();
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    try {
      const [sessions, total] = await this.postgres.withTenantContext(userId, (transaction) =>
        Promise.all([
          transaction.codingSession.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            skip: (page - 1) * limit,
            take: limit,
          }),
          transaction.codingSession.count({ where: { userId } }),
        ])
      );
      return { sessions, total, page, limit };
    } catch (error) {
      throw this.databaseError(error);
    }
  }

  private database(): PostgresPrismaClient {
    return requireCodingDatabase(this.postgres);
  }

  private databaseError(error: unknown) {
    return toCodingDatabaseError(this.logger, error);
  }
}
