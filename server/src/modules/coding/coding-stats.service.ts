import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService, PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { RedisService } from '@/common/redis/redis.service.js';
import { getCodingLimits } from '@/common/utils/role-limits.js';
import { codingReviewQuotaKey, codingSolvedQuotaKey } from '@/common/utils/quota-keys.js';
import { requireUserRole } from '@/common/utils/require-user-role.js';
import { getUtcDay } from '@/common/utils/utc-day.js';
import { CODING_STATS_UNAVAILABLE } from '@/common/constants/api.constants.js';
import type { PrismaClient as PostgresPrismaClient } from '../../generated/postgresql-client/index.js';
import { getCodingStreakDays } from './coding-stats.js';
import { requireCodingDatabase, toCodingDatabaseError } from './coding-database.js';

/** Solved count, streak and today's quota usage for the Dashboard and coding page. */
@Injectable()
export class CodingStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postgres: PrismaPostgresqlService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    @InjectPinoLogger(CodingStatsService.name) private readonly logger: PinoLogger
  ) {}

  async getStats(userId: string, localTestMode = false) {
    let role: string;
    try {
      role = await requireUserRole(this.prisma, userId);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new ServiceUnavailableException(CODING_STATS_UNAVAILABLE, { cause: error });
    }

    let acceptedProblems: Array<{ problemId: string }>;
    let acceptedDates: Array<{ activeDate: string }>;
    try {
      this.database();
      [acceptedProblems, acceptedDates] = await this.postgres.withTenantContext(
        userId,
        (transaction) =>
          Promise.all([
            transaction.codingAnswer.findMany({
              where: { userId, status: 'accepted' },
              select: { problemId: true },
              distinct: ['problemId'],
            }),
            transaction.$queryRaw<Array<{ activeDate: string }>>`
              SELECT TO_CHAR(DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "activeDate"
              FROM "CodingAnswer"
              WHERE "userId" = ${userId} AND "status" = 'accepted'
              GROUP BY DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC')
              ORDER BY DATE_TRUNC('day', "createdAt" AT TIME ZONE 'UTC') DESC
            `,
          ])
      );
    } catch (error) {
      throw this.databaseError(error);
    }

    const now = new Date();
    let dailySolvedUsage: number;
    let dailyReviewUsage: number;
    try {
      const utcDay = getUtcDay(now);
      [dailySolvedUsage, dailyReviewUsage] = await Promise.all([
        this.redis.getQuotaUsage(codingSolvedQuotaKey(userId, utcDay, localTestMode)),
        this.redis.getQuotaUsage(codingReviewQuotaKey(userId, utcDay, localTestMode)),
      ]);
    } catch (error) {
      throw new ServiceUnavailableException(CODING_STATS_UNAVAILABLE, { cause: error });
    }

    const limits = getCodingLimits(role, this.config, localTestMode);
    return {
      solved: acceptedProblems.length,
      dailySolved: { used: dailySolvedUsage, limit: limits.dailySolved },
      dailyReviews: { used: dailyReviewUsage, limit: limits.dailyReviews },
      streakDays: getCodingStreakDays(
        acceptedDates.map(({ activeDate }) => activeDate),
        now
      ),
    };
  }

  private database(): PostgresPrismaClient {
    return requireCodingDatabase(this.postgres);
  }

  private databaseError(error: unknown) {
    return toCodingDatabaseError(this.logger, error);
  }
}
