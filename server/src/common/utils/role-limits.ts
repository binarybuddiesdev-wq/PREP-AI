import { ConfigService } from '@nestjs/config';

export interface RoleLimits {
  dailySessions: number;
  questionsPerSession: number;
}

export interface CodingLimits {
  dailySolved: number;
  dailyReviews: number;
}

export function getAiTokenBudgetLimit(role: string, config: ConfigService): number {
  const isPremium = role === 'PREMIUM' || role === 'ADMIN';
  return isPremium
    ? (config.get<number>('AI_DAILY_TOKENS_PREMIUM') ?? 2_000_000)
    : (config.get<number>('AI_DAILY_TOKENS_FREE') ?? 400_000);
}

export function getTheoryLimits(
  role: string,
  config: ConfigService,
  localTestMode = false
): RoleLimits {
  if (localTestMode) {
    return {
      dailySessions: config.get<number>('LOCAL_TEST_MODE_DAILY_SESSIONS') ?? 1_000,
      questionsPerSession: config.get<number>('LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION') ?? 100,
    };
  }
  const isPremium = role === 'PREMIUM' || role === 'ADMIN';

  return {
    dailySessions: isPremium
      ? (config.get<number>('THEORY_DAILY_SESSIONS_PREMIUM') ?? 999)
      : (config.get<number>('THEORY_DAILY_SESSIONS_FREE') ?? 3),
    questionsPerSession: isPremium
      ? (config.get<number>('THEORY_QUESTIONS_PER_SESSION_PREMIUM') ?? 30)
      : (config.get<number>('THEORY_QUESTIONS_PER_SESSION_FREE') ?? 10),
  };
}

export function getCodingLimits(
  role: string,
  config: ConfigService,
  localTestMode = false
): CodingLimits {
  if (localTestMode) {
    return {
      dailySolved: config.get<number>('LOCAL_TEST_MODE_DAILY_SOLVED') ?? 1_000,
      dailyReviews: config.get<number>('LOCAL_TEST_MODE_DAILY_REVIEWS') ?? 1_000,
    };
  }
  const isPremium = role === 'PREMIUM' || role === 'ADMIN';

  return {
    dailySolved: isPremium
      ? (config.get<number>('CODING_DAILY_SOLVED_PREMIUM') ?? 999)
      : (config.get<number>('CODING_DAILY_SOLVED_FREE') ?? 5),
    dailyReviews: isPremium
      ? (config.get<number>('CODING_DAILY_REVIEWS_PREMIUM') ?? 999)
      : (config.get<number>('CODING_DAILY_REVIEWS_FREE') ?? 3),
  };
}

export function isPremiumUser(role: string): boolean {
  return role === 'PREMIUM' || role === 'ADMIN';
}
