import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { getLocalTestModeStatus, isLocalTestModeRequested } from './local-test-mode.js';

const configWith = (nodeEnv: string, enabled: boolean) =>
  ({
    get: vi.fn((key: string) =>
      key === 'NODE_ENV' ? nodeEnv : key === 'LOCAL_TEST_MODE_ENABLED' ? enabled : undefined
    ),
  }) as unknown as ConfigService;

describe('local test mode', () => {
  it('is available only when explicitly enabled in development', () => {
    expect(getLocalTestModeStatus(configWith('development', true)).available).toBe(true);
    expect(getLocalTestModeStatus(configWith('development', false)).available).toBe(false);
    expect(getLocalTestModeStatus(configWith('production', true)).available).toBe(false);
    expect(getLocalTestModeStatus(configWith('test', true)).available).toBe(false);
  });

  it('activates only when the authenticated request explicitly asks and mode is available', () => {
    const config = configWith('development', true);
    expect(isLocalTestModeRequested(config, 'true')).toBe(true);
    expect(isLocalTestModeRequested(config, 'false')).toBe(false);
    expect(isLocalTestModeRequested(config, ['true'])).toBe(false);
    expect(isLocalTestModeRequested(configWith('production', true), 'true')).toBe(false);
  });

  it('provides a bounded default question count', () => {
    expect(getLocalTestModeStatus(configWith('development', true)).maxQuestionsPerSession).toBe(
      100
    );
  });

  it('uses the configured test question ceiling', () => {
    const config = {
      get: vi.fn((key: string) =>
        key === 'NODE_ENV'
          ? 'development'
          : key === 'LOCAL_TEST_MODE_ENABLED'
            ? true
            : key === 'LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION'
              ? 125
              : undefined
      ),
    } as unknown as ConfigService;

    expect(getLocalTestModeStatus(config).maxQuestionsPerSession).toBe(125);
  });
});
