import { ConfigService } from '@nestjs/config';

export interface ILocalTestModeStatus {
  available: boolean;
  maxQuestionsPerSession: number;
}

export function getLocalTestModeStatus(config: ConfigService): ILocalTestModeStatus {
  return {
    available:
      config.get<string>('NODE_ENV') === 'development' &&
      config.get<boolean>('LOCAL_TEST_MODE_ENABLED') === true,
    maxQuestionsPerSession: config.get<number>('LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION') ?? 100,
  };
}

export function isLocalTestModeRequested(config: ConfigService, header: unknown): boolean {
  return getLocalTestModeStatus(config).available && header === 'true';
}
