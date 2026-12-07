import type {
  IPdfSource,
  IPracticeTopic,
  ITheoryStats,
  ITheoryWeakArea,
  TheoryDifficulty,
} from '@/core';

export type PracticeMode = 'topic' | 'weak' | 'pdf';

/** Local test mode: lets a developer pick a larger question count. */
export interface IPracticeLocalTestProps {
  isEnabled: boolean;
  maxQuestionsPerSession: number;
  onQuestionCountChange: (count: number) => void;
}

/** Daily practice-session quota shown in the banner. */
export interface IPracticeQuotaProps {
  dailySessions: ITheoryStats['dailySessions'] | null;
  isLoading: boolean;
  isFetching: boolean;
  error: string | null;
  onRetry: (() => void) | null;
}

export interface IPracticeTopicsProps {
  items: IPracticeTopic[];
  selectedId: string;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (topicId: string) => void;
}

export interface IPracticeWeakAreasProps {
  items: ITheoryWeakArea[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

export interface IPracticePdfProps {
  sources: IPdfSource[];
  selectedIds: string[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectionChange: (pdfIds: string[]) => void;
  onManage: () => void;
}

export interface IPracticeStartProps {
  isStarting: boolean;
  error: string | null;
  onStart: () => void;
}

export interface IPracticeSetupProps {
  mode: PracticeMode;
  difficulty: TheoryDifficulty;
  totalQuestions: number;
  timeLimitSeconds?: number;
  isPremium: boolean;
  localTest: IPracticeLocalTestProps;
  quota: IPracticeQuotaProps;
  topics: IPracticeTopicsProps;
  weakAreas: IPracticeWeakAreasProps;
  pdf: IPracticePdfProps;
  start: IPracticeStartProps;
  onModeChange: (mode: PracticeMode) => void;
  onDifficultyChange: (difficulty: TheoryDifficulty) => void;
}
