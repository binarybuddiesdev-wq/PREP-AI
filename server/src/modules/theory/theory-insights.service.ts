import { Injectable } from '@nestjs/common';
import { toPublicSession } from './theory-responses.js';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { GetSessionHistoryDto, GetScoreTrendDto } from './dto/index.js';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { getUtcDay } from '@/common/index.js';
import { requirePostgresClient } from '@/prisma/postgres-availability.js';
import { THEORY_DATABASE_UNAVAILABLE } from '@/common/constants/api.constants.js';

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

/** Read-only views over a user's finished sessions: history, weak areas and the score trend. */
@Injectable()
export class TheoryInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    @InjectPinoLogger(TheoryInsightsService.name) private readonly logger: PinoLogger
  ) {}

  async getSessionHistory(userId: string, dto: GetSessionHistoryDto) {
    this.database();

    const page = dto.page ?? 1;
    const limit = dto.limit ?? DEFAULT_HISTORY_PAGE_SIZE;
    const skip = (page - 1) * limit;

    const [sessions, total] = await this.postgres.withTenantContext(userId, (transaction) =>
      Promise.all([
        transaction.theorySession.findMany({
          where: { userId },
          // Large, and never part of a response.
          omit: { pdfQuestions: true },
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        transaction.theorySession.count({ where: { userId } }),
      ])
    );

    this.logger.info({ userId, page, limit, total }, 'Session history fetched');
    return { sessions: sessions.map(toPublicSession), total, page, limit };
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

  async getWeakTopicIds(userId: string): Promise<string[]> {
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

  private database(): void {
    requirePostgresClient(this.postgres, THEORY_DATABASE_UNAVAILABLE);
  }
}

function isWeakTopic(summary: ITopicScoreSummary): boolean {
  return summary.averageScore < WEAK_TOPIC_SCORE_THRESHOLD;
}
