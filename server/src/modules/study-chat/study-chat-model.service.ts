import { randomUUID } from 'node:crypto';
import { AI_TOKEN_BUDGET_REACHED } from '@/common/constants/api.constants.js';
import { ERROR_CODES } from '@/common/constants/error-codes.js';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Agent } from '@mastra/core/agent';
import { MetricsService } from '@/modules/metrics/metrics.service.js';
import { TheoryAiTokenBudgetService } from '@/modules/theory/theory-ai-token-budget.service.js';
import { chatWithFailover, getModel } from '@/mastra/providers.js';
import { readTotalTokens } from '@/common/utils/token-usage.js';
import { redactPersonalInformation } from '@/common/utils/personal-information-redaction.js';
import {
  createPromptInjectionGuard,
  estimatePromptInjectionGuardTokens,
  isPromptInjectionGuardFailure,
  PROMPT_INJECTION_BLOCKED_MESSAGE,
  PROMPT_INJECTION_GUARD_UNAVAILABLE_MESSAGE,
  PromptInjectionBlockedError,
} from '@/mastra/prompt-injection-guard.js';
import type { StudyChatPromptMessage } from './study-chat.types.js';

// One per provider: failover makes a second billed call.
const MAX_ATTEMPTS = 2;

export const STUDY_COACH_AGENT = Symbol('STUDY_COACH_AGENT');

@Injectable()
export class StudyChatModelService {
  constructor(
    @Inject(STUDY_COACH_AGENT) private readonly agent: Pick<Agent, 'generate'>,
    private readonly metrics: MetricsService,
    private readonly tokenBudget: TheoryAiTokenBudgetService,
    @InjectPinoLogger(StudyChatModelService.name) private readonly logger: PinoLogger
  ) {}

  async generateReply(
    clerkUserId: string,
    messages: StudyChatPromptMessage[],
    signal?: AbortSignal
  ): Promise<string> {
    const providerMessages: StudyChatPromptMessage[] = messages.map(
      (message) =>
        ({
          ...message,
          content: redactPromptValue(message.content),
        }) as StudyChatPromptMessage
    );
    const latestMessage = providerMessages.at(-1);
    let latestContent = '';
    if (latestMessage) {
      latestContent =
        typeof latestMessage.content === 'string'
          ? latestMessage.content
          : JSON.stringify(latestMessage.content ?? '');
    }
    const guardTokenAllowance = estimatePromptInjectionGuardTokens(latestContent);
    const estimatedTokens =
      providerMessages.reduce((total, message) => {
        const content =
          typeof message.content === 'string'
            ? message.content
            : JSON.stringify(message.content ?? '');
        return total + Buffer.byteLength(content, 'utf8');
      }, 0) +
      1_500 +
      256 +
      guardTokenAllowance;
    const reservation = await this.tokenBudget.reserve(
      clerkUserId,
      randomUUID(),
      estimatedTokens * MAX_ATTEMPTS
    );
    if (!reservation.allowed) {
      throw new HttpException(
        { message: AI_TOKEN_BUDGET_REACHED, code: ERROR_CODES.AI_TOKEN_BUDGET },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    let injectionDetected = false;
    let attempts = 0;
    let response: Awaited<ReturnType<typeof this.agent.generate>>;
    try {
      response = await chatWithFailover(
        async (provider, attemptSignal) => {
          if (injectionDetected) throw new PromptInjectionBlockedError();
          attempts += 1;
          const generated = await this.agent.generate(providerMessages, {
            model: getModel(provider),
            inputProcessors: [
              createPromptInjectionGuard(provider, ({ flagged }) => {
                if (flagged) injectionDetected = true;
              }),
            ],
            modelSettings: { maxOutputTokens: 1_500 },
            abortSignal: signal ? AbortSignal.any([signal, attemptSignal]) : attemptSignal,
          });
          if (injectionDetected) throw new PromptInjectionBlockedError();
          if (!generated.text.trim()) {
            this.logger.warn({ provider }, 'Study coach returned an empty reply');
            throw new Error('Study coach returned an empty reply');
          }
          return generated;
        },
        (from, to) => this.metrics.recordProviderFailover(from, to),
        (provider, fallback, duration) =>
          this.metrics.recordMastraAgentDuration('study_chat', provider, fallback, duration)
      );
    } catch (error) {
      if (injectionDetected || error instanceof PromptInjectionBlockedError) {
        throw new HttpException(PROMPT_INJECTION_BLOCKED_MESSAGE, HttpStatus.BAD_REQUEST);
      }
      if (isPromptInjectionGuardFailure(error)) {
        throw new HttpException(
          PROMPT_INJECTION_GUARD_UNAVAILABLE_MESSAGE,
          HttpStatus.SERVICE_UNAVAILABLE
        );
      }
      throw error;
    }
    const actualTokens =
      ((await readTotalTokens(response.usage)) ?? estimatedTokens - guardTokenAllowance) +
      guardTokenAllowance +
      // Every failed attempt was a billed call too.
      Math.max(0, attempts - 1) * estimatedTokens;
    try {
      await this.tokenBudget.settle(reservation, actualTokens);
    } catch (error) {
      this.logger.warn(
        { err: error },
        'Could not settle study chat token usage; keeping the reserved allowance'
      );
    }
    const reply = response.text.trim();
    return reply;
  }
}

function redactPromptValue(value: unknown): unknown {
  if (typeof value === 'string') return redactPersonalInformation(value);
  if (Array.isArray(value)) return value.map(redactPromptValue);
  if (value && typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, redactPromptValue(nested)])
    );
  }
  return value;
}
