import { useEffect, useState } from 'react';
import { Check, CircleX, LoaderCircle, RotateCcw, X } from 'lucide-react';

import type { CodingExecutionOperation, ICodingExecution } from '@/core';
import { getCodingArgumentNames } from '@/utils';
import { CodingInputArguments } from './CodingInputArguments';
import type { ICodingOutputPanelProps } from './CodingOutputPanel.types';
import { CodingTestCaseResult } from './CodingTestCaseResult';
import { CodingValue } from './CodingValue';

const QUEUED_EXECUTION_WARNING_MS = 45_000;

const executionActionLabel = (operation: CodingExecutionOperation) =>
  operation === 'run' ? 'Run' : 'Submit';

const executionVerdict = (execution: ICodingExecution) => {
  if (!execution.result) return 'Execution completed without a result';
  if (execution.result.status === 'accepted') return 'Accepted';
  if (execution.result.status === 'wrong_answer') return 'Wrong answer';
  return 'Execution error';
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
  const isQueuedExecutionStalled =
    execution?.status === 'queued' && stalledExecutionId === execution.id;

  useEffect(() => {
    setOutputCleared(false);
  }, [execution?.id]);

  useEffect(() => {
    if (execution?.status !== 'queued') {
      setStalledExecutionId(null);
      return;
    }

    const queuedAt = Date.parse(execution.createdAt);
    if (!Number.isFinite(queuedAt)) return;

    const timeoutId = window.setTimeout(
      () => setStalledExecutionId(execution.id),
      Math.max(0, queuedAt + QUEUED_EXECUTION_WARNING_MS - Date.now())
    );
    return () => window.clearTimeout(timeoutId);
  }, [execution?.createdAt, execution?.id, execution?.status]);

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
        {isOutputCleared ? (
          <div className="flex w-full gap-3 font-mono text-xs text-[var(--dim)]">
            <span aria-hidden="true" className="min-w-5 text-right">
              1
            </span>
            <span>Click Run Code to see output</span>
          </div>
        ) : actionError ? (
          <div
            role="alert"
            className="flex h-full flex-col items-center justify-center gap-2 text-center"
          >
            <p className="max-w-lg text-[var(--danger-strong)]">{actionError.message}</p>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              Retry {executionActionLabel(actionError.operation)}
            </button>
          </div>
        ) : executionReadError ? (
          <div
            role="alert"
            className="flex h-full flex-col items-center justify-center gap-2 text-center"
          >
            <p className="max-w-lg text-[var(--danger-strong)]">{executionReadError}</p>
            <button
              type="button"
              onClick={onRetryExecutionRead}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              Retry status check
            </button>
          </div>
        ) : isActionPending ? (
          <p role="status" className="inline-flex items-center gap-2 text-[var(--dim)]">
            <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
            Starting your request…
          </p>
        ) : execution?.status === 'queued' || execution?.status === 'running' ? (
          isQueuedExecutionStalled ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-2 text-center"
            >
              <p className="max-w-lg text-[var(--accent-strong)]">
                This {execution.operation === 'run' ? 'run' : 'submission'} is taking longer than
                expected. Check that the coding worker is running, then check the status again.
              </p>
              <button
                type="button"
                onClick={onRetryExecutionRead}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                <RotateCcw aria-hidden="true" className="size-3" />
                Check status
              </button>
            </div>
          ) : (
            <p role="status" className="inline-flex items-center gap-2 text-[var(--dim)]">
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              <span>
                {execution.status === 'queued'
                  ? execution.operation === 'run'
                    ? 'Waiting for a code runner. Results refresh automatically.'
                    : 'Waiting for a code runner. Your submission updates automatically.'
                  : 'Your code is running…'}
              </span>
            </p>
          )
        ) : execution?.status === 'failed' ? (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-2">
            <p className="inline-flex items-center gap-2 text-center text-[var(--danger-strong)]">
              <CircleX aria-hidden="true" className="size-4 shrink-0" />
              {execution.failureMessage || 'The code execution could not be completed.'}
            </p>
            <button
              type="button"
              onClick={execution.operation === 'run' ? onRun : onSubmit}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              {executionActionLabel(execution.operation)} again
            </button>
          </div>
        ) : execution?.status === 'completed' ? (
          execution.result ? (
            <div className="w-full space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${execution.result.status === 'accepted' ? 'text-[var(--success-strong)]' : execution.result.status === 'wrong_answer' ? 'text-[var(--accent-strong)]' : 'text-[var(--danger-strong)]'}`}
                >
                  {execution.result.status === 'accepted' ? (
                    <Check aria-hidden="true" className="size-3.5" />
                  ) : (
                    <X aria-hidden="true" className="size-3.5" />
                  )}
                  {executionVerdict(execution)}
                </span>
                <span className="text-[var(--dim)]">
                  {execution.result.testCasesPassed} of {execution.result.testCasesTotal} test cases
                  passed
                </span>
              </div>
              {outputTab === 'testcases' ? (
                <ol className="space-y-1.5">
                  {execution.result.testCases.map((testCase, index) => (
                    <CodingTestCaseResult
                      key={`${execution.id}-case-${index + 1}`}
                      caseNumber={index + 1}
                      testCase={testCase}
                      argumentNames={argumentNames}
                    />
                  ))}
                </ol>
              ) : null}
            </div>
          ) : (
            'Execution completed without a result.'
          )
        ) : outputTab === 'output' ? (
          <div className="flex w-full gap-3 font-mono text-xs text-[var(--dim)]">
            <span aria-hidden="true" className="min-w-5 text-right">
              1
            </span>
            <span>Click Run Code to see output</span>
          </div>
        ) : (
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
                    <p className="mb-[0.15rem] font-sans text-[0.65rem] text-[var(--dim)]">
                      Expected
                    </p>
                    <CodingValue value={example.output} ariaLabel="Expected output" />
                  </div>
                </div>
                <span aria-hidden="true" className="shrink-0 text-xs text-[var(--dim)]">
                  -
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
};
