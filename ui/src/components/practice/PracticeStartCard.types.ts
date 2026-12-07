import type { TheoryDifficulty } from '@/core';
import type { IPracticeStartProps } from './PracticeSetup.types';

export interface IPracticeStartCardProps {
  start: IPracticeStartProps;
  /** Name of what was picked: a topic, "your weak areas" or a PDF count. */
  selectionLabel: string;
  modeLabel: string | undefined;
  difficulty: TheoryDifficulty;
  totalQuestions: number;
  timeLimitSeconds: number;
  isPremium: boolean;
  isStartBlocked: boolean;
}
