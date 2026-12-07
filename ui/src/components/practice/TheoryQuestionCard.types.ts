import type { ITheoryQuestion } from '@/core';

export interface ITheoryQuestionCardProps {
  question: ITheoryQuestion;
  currentQuestion: number;
  totalQuestions: number;
  elapsedSeconds: number;
  /** Per-question limit in seconds; 0 or undefined means no timer. */
  timeLimitSeconds?: number;
  answerDraft: string;
  isSubmitting: boolean;
  isAnswerFrozen: boolean;
  submitError: string | null;
  submitted: boolean;
  onAnswerChange: (value: string) => void;
  onSubmit: () => void;
  onSkip: () => void;
  onEnd: () => void;
}
