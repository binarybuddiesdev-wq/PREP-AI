import { randomUUID } from 'node:crypto';
import {
  AI_TOKEN_BUDGET_REACHED,
  TECH_EXPERT_RATE_LIMITED,
  TECH_EXPERT_UNAVAILABLE,
} from '@/common/constants/api.constants.js';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RedisService } from '@/common/redis/redis.service.js';
import { readTotalTokens } from '@/common/utils/token-usage.js';
import { TheoryAiTokenBudgetService } from '@/modules/theory/theory-ai-token-budget.service.js';
import { redactPersonalInformation } from '@/common/utils/personal-information-redaction.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { mastra } from '../../mastra/mastra.config.js';
import { chatWithFailover, getModel, streamWithFailover } from '../../mastra/providers.js';
import {
  createPromptInjectionGuard,
  estimatePromptInjectionGuardTokens,
  PROMPT_INJECTION_BLOCKED_MESSAGE,
  PROMPT_INJECTION_GUARD_UNAVAILABLE_MESSAGE,
  isPromptInjectionGuardFailure,
  PromptInjectionBlockedError,
} from '../../mastra/prompt-injection-guard.js';
import {
  ITechExpertRequest,
  ITechExpertResponse,
  techAnswerSchema,
  TechAnswer,
} from './tech-expert.types.js';

const MAX_OUTPUT_TOKENS = 2_048;
// One per provider: failover makes a second billed call.
const MAX_ATTEMPTS = 2;
const PROMPT_OVERHEAD_TOKENS = 256;
const QUESTIONS_PER_MINUTE = 10;

@Injectable()
export class TechExpertService {
  private readonly logger = new Logger(TechExpertService.name);

  constructor(
    private readonly metrics: MetricsService,
    private readonly redis: RedisService,
    private readonly tokenBudget: TheoryAiTokenBudgetService
  ) {}

  public async askQuestion(
    userId: string,
    payload: ITechExpertRequest
  ): Promise<ITechExpertResponse> {
    let injectionDetected = false;
    const providerQuestion = redactPersonalInformation(payload.question);
    const budget = await this.reserveBudget(userId, providerQuestion);
    // A call that reports nothing is charged in full.
    const attemptEstimate = budget.inputTokens + MAX_OUTPUT_TOKENS;
    let spentTokens = 0;
    try {
      this.logger.log('Tech Expert question received');

      const agent = mastra.getAgent('techExpertAgent');
      const response = await chatWithFailover(
        async (provider, signal) => {
          if (injectionDetected) throw new PromptInjectionBlockedError();
          spentTokens += attemptEstimate;
          try {
            const generated = await agent.generate(JSON.stringify({ question: providerQuestion }), {
              model: getModel(provider),
              abortSignal: signal,
              modelSettings: { maxOutputTokens: MAX_OUTPUT_TOKENS },
              inputProcessors: [
                createPromptInjectionGuard(provider, ({ flagged }) => {
                  if (flagged) injectionDetected = true;
                }),
              ],
              // No fallback: a placeholder would reach the user as a real answer.
              structuredOutput: { schema: techAnswerSchema, jsonPromptInjection: true },
            });
            const usage = await readTotalTokens(generated.usage);
            if (usage !== undefined) spentTokens += usage + budget.guardTokens - attemptEstimate;
            if (!generated.object) throw new Error('No structured answer was returned');
            return generated;
          } catch (error) {
            if (injectionDetected) throw new PromptInjectionBlockedError();
            throw error;
          }
        },
        (from, to) => this.metrics.recordProviderFailover(from, to),
        (provider, fallback, duration) =>
          this.metrics.recordMastraAgentDuration('tech_expert', provider, fallback, duration)
      );

      const answer = response.object as TechAnswer;

      return {
        data: {
          answer,
          rawResponse: response.text,
        },
        error: null,
        meta: {},
      };
    } catch (error: unknown) {
      if (injectionDetected || error instanceof PromptInjectionBlockedError) {
        this.logger.warn('Tech Expert request blocked by the prompt-injection guard');
        return { data: null, error: PROMPT_INJECTION_BLOCKED_MESSAGE, meta: {} };
      }
      if (isPromptInjectionGuardFailure(error)) {
        this.logger.warn('Tech Expert request rejected because the prompt-injection guard failed');
        return { data: null, error: PROMPT_INJECTION_GUARD_UNAVAILABLE_MESSAGE, meta: {} };
      }
      // The provider's own message is logged by the filter and never sent to the caller.
      throw new ServiceUnavailableException(TECH_EXPERT_UNAVAILABLE, { cause: error });
    } finally {
      // Nothing spent means no provider was called; the reservation then stands.
      if (spentTokens > 0) await this.settleBudget(budget.reservation, spentTokens);
    }
  }

  public async *streamQuestion(
    userId: string,
    payload: ITechExpertRequest,
    abortSignal?: AbortSignal
  ): AsyncGenerator<string> {
    this.logger.log('Tech Expert streaming question received');
    const agent = mastra.getAgent('techExpertAgent');
    let injectionDetected = false;
    const providerQuestion = redactPersonalInformation(payload.question);
    const budget = await this.reserveBudget(userId, providerQuestion);
    let answerBytes = 0;
    let streamUsage: unknown;
    let attempts = 0;
    let isComplete = false;

    try {
      const chunks = streamWithFailover(
        async (provider, attemptSignal) => {
          if (injectionDetected) throw new PromptInjectionBlockedError();
          attempts += 1;
          try {
            const result = await agent.stream(JSON.stringify({ question: providerQuestion }), {
              model: getModel(provider),
              modelSettings: { maxOutputTokens: MAX_OUTPUT_TOKENS },
              inputProcessors: [
                createPromptInjectionGuard(provider, ({ flagged }) => {
                  if (flagged) injectionDetected = true;
                }),
              ],
              abortSignal: abortSignal
                ? AbortSignal.any([abortSignal, attemptSignal])
                : attemptSignal,
            });
            // An abandoned attempt must not overwrite the live one's usage.
            attemptSignal.throwIfAborted();
            streamUsage = result.usage;
            return result.textStream;
          } catch (error) {
            if (injectionDetected) throw new PromptInjectionBlockedError();
            throw error;
          }
        },
        (from, to) => this.metrics.recordProviderFailover(from, to),
        (provider, fallback, duration) =>
          this.metrics.recordMastraAgentDuration('tech_expert', provider, fallback, duration)
      );
      for await (const chunk of chunks) {
        answerBytes += Buffer.byteLength(chunk, 'utf8');
        yield chunk;
      }
      // The SDK may end an aborted stream without an error.
      isComplete = !abortSignal?.aborted;
    } catch (error: unknown) {
      if (injectionDetected || error instanceof PromptInjectionBlockedError) {
        this.logger.warn('Tech Expert streaming request blocked by the prompt-injection guard');
        throw new PromptInjectionBlockedError();
      }
      if (isPromptInjectionGuardFailure(error)) {
        this.logger.warn('Tech Expert stream rejected because the prompt-injection guard failed');
        throw new Error(PROMPT_INJECTION_GUARD_UNAVAILABLE_MESSAGE, { cause: error });
      }
      this.logger.error(
        'Tech Expert streaming generation failed',
        error instanceof Error ? error.stack : undefined
      );
      throw error;
    } finally {
      // Also reached when the reader leaves early, so the rest of the reservation is returned.
      if (attempts > 0) {
        const reportedTokens = isComplete ? await readTotalTokens(streamUsage) : undefined;
        // A cut-off stream may have generated far more than was delivered, so it is charged in
        // full. For a finished one, bytes overstate tokens and are capped at one attempt's output.
        const outputTokens = isComplete
          ? Math.min(answerBytes, MAX_OUTPUT_TOKENS)
          : MAX_OUTPUT_TOKENS;
        const lastAttempt =
          reportedTokens === undefined
            ? budget.inputTokens + outputTokens
            : reportedTokens + budget.guardTokens;
        const earlierAttempts = (attempts - 1) * (budget.inputTokens + MAX_OUTPUT_TOKENS);
        await this.settleBudget(budget.reservation, lastAttempt + earlierAttempts);
      }
    }
  }

  private async reserveBudget(userId: string, question: string) {
    const minute = Math.floor(Date.now() / 60_000);
    const rate = await this.redis.reserveQuota(
      `tech-expert:rate:${userId}:${minute}`,
      QUESTIONS_PER_MINUTE,
      60
    );
    if (!rate.allowed) {
      throw new HttpException(TECH_EXPERT_RATE_LIMITED, HttpStatus.TOO_MANY_REQUESTS);
    }

    const guardTokens = estimatePromptInjectionGuardTokens(question);
    const inputTokens = Buffer.byteLength(question, 'utf8') + PROMPT_OVERHEAD_TOKENS + guardTokens;
    const reservation = await this.tokenBudget.reserve(
      userId,
      randomUUID(),
      (inputTokens + MAX_OUTPUT_TOKENS) * MAX_ATTEMPTS
    );
    if (!reservation.allowed) {
      throw new HttpException(
        { message: AI_TOKEN_BUDGET_REACHED, code: ERROR_CODES.AI_TOKEN_BUDGET },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    return { reservation, inputTokens, guardTokens };
  }

  private async settleBudget(
    reservation: Parameters<TheoryAiTokenBudgetService['settle']>[0],
    usedTokens: number
  ) {
    try {
      await this.tokenBudget.settle(reservation, usedTokens);
    } catch (error) {
      this.logger.warn(
        `Could not settle tech expert token usage; keeping the reservation: ${String(error)}`
      );
    }
  }
}
