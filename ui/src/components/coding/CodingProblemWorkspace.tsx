import { useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2, RotateCcw, Sparkles } from 'lucide-react';

import { CODING_LANGUAGES } from '@/core';
import { getCodingFilename } from '@/utils';
import { CodingEditor } from './CodingEditor';
import { CodingLanguageSelect } from './CodingLanguageSelect';
import { CodingOutputPanel } from './CodingOutputPanel';
import { CodingProblemContent } from './CodingProblemContent';
import type { ICodingProblemWorkspaceProps } from './CodingProblemWorkspace.types';
import { CodingReviewDialog } from './CodingReviewDialog';
import { useFullscreenDialog } from './useFullscreenDialog';

export const CodingProblemWorkspace = (props: ICodingProblemWorkspaceProps) => {
  const {
    problem,
    language,
    code,
    outputTab,
    isProblemCollapsed,
    isFullscreen,
    execution,
    isActionPending,
    actionError,
    executionReadError,
    reviewActionPending,
    reviewActionError,
    onBack,
    onLanguageChange,
    onCodeChange,
    onResetCode,
    onOutputTabChange,
    onToggleProblem,
    onToggleFullscreen,
    onRun,
    onSubmit,
    onRetry,
    onRetryExecutionRead,
    onRequestReview,
  } = props;
  const selectedLanguage =
    CODING_LANGUAGES.find((item) => item.value === language) ?? CODING_LANGUAGES[0];
  const filename = getCodingFilename(problem.title, selectedLanguage.extension);
  const isExecutionActive = execution?.status === 'queued' || execution?.status === 'running';
  const isBusy = isActionPending || isExecutionActive;
  const [isReviewOpen, setReviewOpen] = useState(false);
  const { dialogRef, toggleFullscreen, handleDialogKeyDown } = useFullscreenDialog({
    isFullscreen,
    onToggleFullscreen,
  });
  const reviewAnswer =
    execution?.status === 'completed' && execution.operation === 'submit' ? execution.answer : null;

  const workspace = (
    <section
      aria-label="Coding workspace"
      aria-hidden={isFullscreen}
      inert={isFullscreen}
      className="coding-workspace flex h-full min-h-0 w-full flex-col"
    >
      <div className="mb-4 flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[var(--dim)] transition hover:bg-[var(--surface2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Back to Problems
        </button>
        {isProblemCollapsed ? (
          <button
            type="button"
            onClick={onToggleProblem}
            aria-label="Show problem description"
            className="rounded-md px-2 py-1 text-xs text-[var(--dim)] hover:bg-[var(--surface2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            Show problem
          </button>
        ) : null}
      </div>

      <div
        data-testid="coding-workspace-grid"
        className={`coding-workspace-grid grid min-h-[calc(100vh-180px)] flex-1 gap-4 ${isProblemCollapsed ? 'grid-cols-1' : 'grid-cols-1 grid-rows-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-cols-2 lg:grid-rows-1'}`}
      >
        {!isProblemCollapsed ? (
          <section className="flex min-h-0 flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--card)]">
            <div className="flex h-[53px] shrink-0 items-center justify-between border-b border-[var(--border)] px-5">
              <h2 className="text-xs font-semibold text-[var(--text-h)]">Problem</h2>
              <button
                type="button"
                onClick={onToggleProblem}
                aria-label="Hide problem description"
                title="Hide problem description"
                className="flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] text-[var(--dim)] transition hover:bg-[var(--surface2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                Hide
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <CodingProblemContent problem={problem} />
            </div>
          </section>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <section className="flex min-h-[521px] min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--card)]">
            <header className="flex h-auto min-h-[39px] shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--bg2)] px-2 py-1 sm:h-[39px] sm:flex-nowrap sm:gap-0 sm:px-0 sm:py-0">
              <span className="flex h-8 min-w-0 flex-1 items-center gap-2 border-r border-[var(--border)] bg-[var(--card)] px-4 font-mono text-xs text-[var(--dim)] sm:h-full">
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                />
                <span className="truncate">{filename}</span>
              </span>
              <button
                type="button"
                onClick={onRun}
                disabled={isBusy}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 text-xs font-semibold text-black transition hover:bg-[var(--accent2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-strong)] disabled:cursor-wait disabled:opacity-50"
              >
                Run
              </button>
              <button
                type="button"
                onClick={onSubmit}
                disabled={isBusy}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border2)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-wait disabled:opacity-50"
              >
                Submit
              </button>
              <button
                type="button"
                onClick={() => setReviewOpen(true)}
                disabled={!reviewAnswer}
                title={!reviewAnswer ? 'Submit your code to unlock AI Review' : undefined}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[var(--purple-strong)] transition hover:bg-[var(--purple-bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--purple-strong)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles aria-hidden="true" className="size-3.5" />
                AI Review
              </button>
              <CodingLanguageSelect
                language={language}
                onLanguageChange={onLanguageChange}
                className="transition hover:border-[var(--border2)] hover:bg-[var(--surface2)] focus-visible:border-[var(--accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-bg)]"
              />
              <button
                type="button"
                onClick={onResetCode}
                aria-label="Reset code"
                title="Reset code"
                className="flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border2)] text-[var(--dim)] transition hover:bg-[var(--surface2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                data-coding-fullscreen-trigger={!isFullscreen ? '' : undefined}
                aria-label={isFullscreen ? 'Exit fullscreen editor' : 'Enter fullscreen editor'}
                title={isFullscreen ? 'Exit fullscreen editor' : 'Enter fullscreen editor'}
                className="flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border2)] text-[var(--dim)] transition hover:bg-[var(--surface2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                {isFullscreen ? (
                  <Minimize2 aria-hidden="true" className="size-3.5" />
                ) : (
                  <Maximize2 aria-hidden="true" className="size-3.5" />
                )}
              </button>
            </header>
            <div className="min-h-0 flex-1">
              <CodingEditor
                key={language}
                language={language}
                value={code}
                onChange={onCodeChange}
              />
            </div>
          </section>

          {!isFullscreen ? (
            <CodingOutputPanel
              problem={problem}
              outputTab={outputTab}
              execution={execution}
              isActionPending={isActionPending}
              actionError={actionError}
              executionReadError={executionReadError}
              onOutputTabChange={onOutputTabChange}
              onRun={onRun}
              onSubmit={onSubmit}
              onRetry={onRetry}
              onRetryExecutionRead={onRetryExecutionRead}
            />
          ) : null}
        </div>
      </div>
    </section>
  );

  const reviewDialog = reviewAnswer ? (
    <CodingReviewDialog
      isOpen={isReviewOpen}
      problemTitle={problem.title}
      answer={reviewAnswer}
      isRequestPending={reviewActionPending}
      requestError={reviewActionError}
      onOpenChange={setReviewOpen}
      onRequestReview={onRequestReview}
    />
  ) : null;

  if (!isFullscreen)
    return (
      <>
        {workspace}
        {reviewDialog}
      </>
    );

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[var(--bg)] p-2 sm:p-4">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen coding editor"
          className="h-full"
          tabIndex={-1}
          onKeyDown={handleDialogKeyDown}
        >
          <header className="flex h-[60px] shrink-0 items-center gap-4 border-b border-[var(--border)] bg-[var(--surface2)] px-5">
            <span className="flex h-full items-center gap-2 border-r border-[var(--border)] bg-[var(--card)] pr-5 font-mono text-xs text-[var(--dim)]">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--accent)]" />
              {filename}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <CodingLanguageSelect
                language={language}
                onLanguageChange={onLanguageChange}
                className="focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              />
              <button
                type="button"
                onClick={onResetCode}
                aria-label="Reset code"
                title="Reset code"
                className="flex size-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label="Exit fullscreen editor"
                title="Minimize"
                className="flex size-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:bg-[var(--surface2)] hover:text-[var(--text)]"
              >
                <Minimize2 aria-hidden="true" className="size-4" />
              </button>
            </div>
          </header>
          <div className="min-h-0 flex-1">
            <CodingEditor key={language} language={language} value={code} onChange={onCodeChange} />
          </div>
        </div>
      </div>
      {reviewDialog}
    </>
  );
};
