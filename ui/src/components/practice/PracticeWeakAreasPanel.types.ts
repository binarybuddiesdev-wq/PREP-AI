import type { TheoryDifficulty } from '@/core';
import type { IPracticeWeakAreasProps } from './PracticeSetup.types';

export interface IPracticeWeakAreasPanelProps {
  weakAreas: IPracticeWeakAreasProps;
  difficulty: TheoryDifficulty;
  onDifficultyChange: (difficulty: TheoryDifficulty) => void;
}
