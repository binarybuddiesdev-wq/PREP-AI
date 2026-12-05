import type { PinoLogger } from 'nestjs-pino';
import { getErrorName } from '@/common/utils/error-name.js';
import type { JobQueueService } from './job-queue.service.js';
import type { TJobQueueName } from './job-queue.constants.js';

interface IBestEffortJob<TData extends { idempotencyKey: string }> {
  queueName: TJobQueueName;
  data: TData;
  jobName?: string;
  logContext: Record<string, unknown>;
  failureMessage: string;
}

export async function enqueueBestEffort<TData extends { idempotencyKey: string }>(
  jobs: Pick<JobQueueService, 'enqueue'>,
  logger: Pick<PinoLogger, 'warn'>,
  job: IBestEffortJob<TData>
): Promise<boolean> {
  try {
    await jobs.enqueue(job.queueName, job.data, job.jobName);
    return true;
  } catch (error) {
    logger.warn({ ...job.logContext, errorName: getErrorName(error) }, job.failureMessage);
    return false;
  }
}
