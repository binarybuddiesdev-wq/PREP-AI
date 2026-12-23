import { useEffect, useState } from 'react';
import { Check, CircleX, LoaderCircle, RotateCcw, X } from 'lucide-react';

import type { CodingExecutionOperation, ICodingExecution } from '@/core';
import { getCodingArgumentNames } from '@/utils';
import { CodingInputArguments } from './CodingInputArguments';
import type { ICodingOutputPanelProps } from './CodingOutputPanel.types';
import { CodingTestCaseResult } from './CodingTestCaseResult';
import { CodingValue } from './CodingValue';

const QUEUED_EXECUTION_WARNING_MS = 45_000;
const RUNNING_EXECUTION_WARNING_MS = 120_000;

const executionActionLabel = (operation: CodingExecutionOperation) =>
  operation === 'run' ? 'Run' : 'Submit';

const executionVerdict = (execution: ICodingExecution) => {
  if (!execution.result) return 'Execution completed without a result';
  if (execution.result.status === 'accepted') return 'Accepted';
  if (execution.result.status === 'wrong_answer') return 'Wrong answer';
  return 'Execution error';
};

const RETRY_BUTTON_CLASS =
  'inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

const VERDICT_TONES: Record<string, string> = {
  accepted: 'text-[var(--success-strong)]',
  wrong_answer: 'text-[var(--accent-strong)]',
};

const OutputPlaceholder = () => (
  <div className="flex w-full gap-3 font-mono text-xs text-[var(--dim)]">
    <span aria-hidden="true" className="min-w-5 text-right">
      1
    </span>
    <span>Click Run Code to see output</span>
  </div>
);

const RetryAlert = (props: {
  message: string;
  actionLabel: string;
  onRetry: () => void;
  tone?: string;
}) => (
  <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 text-center">
    <p className={`max-w-lg ${props.tone ?? 'text-[var(--danger-strong)]'}`}>{props.message}</p>
    <button type="button" onClick={props.onRetry} className={RETRY_BUTTON_CLASS}>
      <RotateCcw aria-hidden="true" className="size-3" />
      {props.actionLabel}
    </button>
  </div>
);

const queuedMessage = (execution: ICodingExecution) => {
  if (execution.status !== 'queued') return 'Your code is running…';
  return execution.operation === 'run'
    ? 'Waiting for a code runner. Results refresh automatically.'
    : 'Waiting for a code runner. Your submission updates automatically.';
};

export const CodingOutputPanel = (props: ICodingOutputPanelProps) => {
  const {
    problem,
    outputTab,
    execution,
    isActionPending,
    actionError,
    executionReadError,
    onOutputTabChange,
    onRun,
    onSubmit,
    onRetry,
    onRetryExecutionRead,
  } = props;
  const [stalledExecutionId, setStalledExecutionId] = useState<string | null>(null);
  const [isOutputCleared, setOutputCleared] = useState(false);
  const argumentNames = getCodingArgumentNames(problem);
  const isExecutionStalled =
    (execution?.status === 'queued' || execution?.status === 'running') &&
    stalledExecutionId === execution.id;

  useEffect(() => {
    setOutputCleared(false);
  }, [execution?.id]);

  useEffect(() => {
    if (execution?.status !== 'queued' && execution?.status !== 'running') {
      setStalledExecutionId(null);
      return;
    }

    const queuedAt = Date.parse(execution.createdAt);
    if (!Number.isFinite(queuedAt)) return;
    const patienceMs =
      execution.status === 'queued' ? QUEUED_EXECUTION_WARNING_MS : RUNNING_EXECUTION_WARNING_MS;

    const timeoutId = window.setTimeout(
      () => setStalledExecutionId(execution.id),
      Math.max(0, queuedAt + patienceMs - Date.now())
    );
    return () => window.clearTimeout(timeoutId);
  }, [execution?.createdAt, execution?.id, execution?.status]);

  const renderInFlight = (inFlight: ICodingExecution) => {
    if (isExecutionStalled && inFlight.status === 'running') {
      // A lost runner would otherwise leave Run and Submit disabled for good.
      return (
        <RetryAlert
          tone="text-[var(--accent-strong)]"
          message="This has been running far longer than any solution should."
          actionLabel={`${executionActionLabel(inFlight.operation)} again`}
          onRetry={inFlight.operation === 'run' ? onRun : onSubmit}
        />
      );
    }
    if (isExecutionStalled) {
      return (
        <RetryAlert
          tone="text-[var(--accent-strong)]"
          message={`This ${inFlight.operation === 'run' ? 'run' : 'submission'} is taking longer than expected. Check that the coding worker is running, then check the status again.`}
          actionLabel="Check status"
          onRetry={onRetryExecutionRead}
        />
      );
    }
    return (
      <p role="status" className="inline-flex items-center gap-2 text-[var(--dim)]">
        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
        <span>{queuedMessage(inFlight)}</span>
      </p>
    );
  };

  const renderCompleted = (completed: ICodingExecution) => {
    const result = completed.result;
    if (!result) return 'Execution completed without a result.';
    return (
      <div className="w-full space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${VERDICT_TONES[result.status] ?? 'text-[var(--danger-strong)]'}`}
          >
            {result.status === 'accepted' ? (
              <Check aria-hidden="true" className="size-3.5" />
            ) : (
              <X aria-hidden="true" className="size-3.5" />
            )}
            {executionVerdict(completed)}
          </span>
          <span className="text-[var(--dim)]">
            {result.testCasesPassed} of {result.testCasesTotal} test cases passed
          </span>
        </div>
        {outputTab === 'testcases' && (
          <ol className="space-y-1.5">
            {result.testCases.map((testCase, index) => (
              <CodingTestCaseResult
                key={`${completed.id}-case-${index + 1}`}
                caseNumber={index + 1}
                testCase={testCase}
                argumentNames={argumentNames}
              />
            ))}
          </ol>
        )}
      </div>
    );
  };

  const renderBody = () => {
    if (isOutputCleared) return <OutputPlaceholder />;
    if (actionError) {
      return (
        <RetryAlert
          message={actionError.message}
          actionLabel={`Retry ${executionActionLabel(actionError.operation)}`}
          onRetry={onRetry}
        />
      );
    }
    if (executionReadError) {
      return (
        <RetryAlert
          message={executionReadError}
          actionLabel="Retry status check"
          onRetry={onRetryExecutionRead}
        />
      );
    }
    if (isActionPending) {
      return (
        <p role="status" className="inline-flex items-center gap-2 text-[var(--dim)]">
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Starting your request…
        </p>
      );
    }
    if (execution?.status === 'queued' || execution?.status === 'running') {
      return renderInFlight(execution);
    }
    if (execution?.status === 'failed') {
      return (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-2">
          <p className="inline-flex items-center gap-2 text-center text-[var(--danger-strong)]">
            <CircleX aria-hidden="true" className="size-4 shrink-0" />
            {execution.failureMessage || 'The code execution could not be completed.'}
          </p>
          <button
            type="button"
            onClick={execution.operation === 'run' ? onRun : onSubmit}
            className={RETRY_BUTTON_CLASS}
          >
            <RotateCcw aria-hidden="true" className="size-3" />
            {executionActionLabel(execution.operation)} again
          </button>
        </div>
      );
    }
    if (execution?.status === 'completed') return renderCompleted(execution);
    if (outputTab === 'output') return <OutputPlaceholder />;
    return (
      <ol className="w-full">
        {problem.examples.slice(0, 3).map((example, index) => (
          <li
            key={`${problem.id}-preview-${index + 1}`}
            className="mb-1.5 flex min-w-0 items-center justify-between gap-4 rounded-md border border-[var(--border)] bg-[var(--bg)] px-[0.65rem] py-2 text-[0.75rem] last:mb-0"
          >
            <div className="flex min-w-0 flex-1 gap-4 font-mono">
              <div className="min-w-0 flex-1">
                <p className="mb-[0.15rem] font-sans text-[0.65rem] text-[var(--dim)]">Input</p>
                <CodingInputArguments
                  value={example.input}
                  ariaLabel="Input arguments"
                  argumentNames={argumentNames}
                  isTruncated
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-[0.15rem] font-sans text-[0.65rem] text-[var(--dim)]">Expected</p>
                <CodingValue value={example.output} ariaLabel="Expected output" />
              </div>
            </div>
            <span aria-hidden="true" className="shrink-0 text-xs text-[var(--dim)]">
              -
            </span>
          </li>
        ))}
      </ol>
    );
  };

  return (
    <section
      className="flex h-[200px] shrink-0 flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--card)]"
      aria-label="Run results"
    >
      <div
        role="tablist"
        aria-label="Run result views"
        className="flex h-[39px] shrink-0 items-center gap-0 border-b border-[var(--border)] bg-[var(--bg2)] px-2"
      >
        {(['output', 'testcases'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={outputTab === tab}
            onClick={() => onOutputTabChange(tab)}
            className={`relative h-full px-4 text-xs transition ${outputTab === tab ? 'bg-[var(--card)] text-[var(--accent-strong)] after:absolute after:inset-x-4 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--accent)]' : 'text-[var(--dim)] hover:text-[var(--text)]'}`}
          >
            {tab === 'output' ? 'Output' : 'Test Cases'}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOutputCleared(true)}
          className="ml-auto px-3 py-2 text-[0.72rem] text-[var(--dim)] transition hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        >
          Clear
        </button>
      </div>
      <div
        role="tabpanel"
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-xs text-left text-[var(--dim)]"
      >
        {renderBody()}
      </div>
    </section>
  );
};
