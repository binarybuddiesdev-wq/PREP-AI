import type { TheoryDifficulty } from '@/core';
import type { IPracticePdfProps } from './PracticeSetup.types';

export interface IPracticePdfPanelProps {
  pdf: IPracticePdfProps;
  difficulty: TheoryDifficulty;
  onDifficultyChange: (difficulty: TheoryDifficulty) => void;
}
