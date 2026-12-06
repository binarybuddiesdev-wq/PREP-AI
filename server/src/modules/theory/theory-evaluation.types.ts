import type { ITraceableJobData } from '@/common/jobs/job-context.types.js';

export interface ITheoryEvaluationJobData extends ITraceableJobData {
  idempotencyKey: string;
  answerId: string;
  requestId?: string;
}

export interface ITheoryFeedbackDetails {
  strengths: string[];
  gaps: string[];
  missingConcepts: string[];
}

export interface ITheoryEvaluationResult extends ITheoryFeedbackDetails {
  score: number;
  feedback: string;
}
