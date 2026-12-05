import type {
  CodingExecutionOperation,
  CodingOutputTab,
  ICodingExecution,
  ICodingProblem,
} from '@/core';

export interface ICodingOutputPanelProps {
  problem: ICodingProblem;
  outputTab: CodingOutputTab;
  execution: ICodingExecution | null;
  isActionPending: boolean;
  actionError: { operation: CodingExecutionOperation; message: string } | null;
  executionReadError: string | null;
  onOutputTabChange: (tab: CodingOutputTab) => void;
  onRun: () => void;
  onSubmit: () => void;
  onRetry: () => void;
  onRetryExecutionRead: () => void;
}
