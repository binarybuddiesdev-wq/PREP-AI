import type { PracticeMode } from './PracticeSetup.types';

export interface IPracticeModeSelectorProps {
  mode: PracticeMode;
  onModeChange: (mode: PracticeMode) => void;
}
