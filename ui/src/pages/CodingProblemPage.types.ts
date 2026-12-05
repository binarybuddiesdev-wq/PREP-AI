import type { CodingExecutionOperation, IExecuteCodingBody } from '@/core';

export interface ICodingExecutionAttempt {
  operation: CodingExecutionOperation;
  body: IExecuteCodingBody;
  idempotencyKey: string;
}
