import type { TheoryDifficulty } from '@/core';
import type { IPracticeTopicsProps } from './PracticeSetup.types';

export interface IPracticeTopicPanelProps {
  topics: IPracticeTopicsProps;
  difficulty: TheoryDifficulty;
  onDifficultyChange: (difficulty: TheoryDifficulty) => void;
}
