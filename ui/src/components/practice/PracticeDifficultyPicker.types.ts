import type { TheoryDifficulty } from '@/core';

export interface IPracticeDifficultyPickerProps {
  difficulty: TheoryDifficulty;
  /** `pill` is the rounded chip row used for topic and weak-area modes; `compact` is the PDF panel's. */
  variant: 'pill' | 'compact';
  onChange: (difficulty: TheoryDifficulty) => void;
}
