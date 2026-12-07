import { ArrowRight, Zap } from 'lucide-react';

import type { IPracticeStartCardProps } from './PracticeStartCard.types';

export const PracticeStartCard = (props: IPracticeStartCardProps) => {
  const {
    start,
    selectionLabel,
    modeLabel,
    difficulty,
    totalQuestions,
    timeLimitSeconds,
    isPremium,
    isStartBlocked,
  } = props;

  return (
    <section className="mx-auto mt-8 w-full max-w-[480px] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-10 text-center">
      <span className="mx-auto mb-6 flex size-16 items-center justify-center rounded-2xl bg-[var(--accent-bg)] text-[var(--accent-strong)]">
        <Zap aria-hidden="true" className="size-8" />
      </span>
      <h2 className="mb-2 text-[1.3rem] font-bold text-[var(--text-h)]">Ready to Practice?</h2>
      <p className="mb-6 text-[0.9rem] leading-[1.6] text-[var(--dim)]">
        You&apos;ve selected{' '}
        <strong className="font-semibold text-[var(--text)]">{selectionLabel}</strong> at{' '}
        <strong className="font-semibold text-[var(--text)]">{difficulty}</strong> level. This
        session includes{' '}
        <strong className="font-semibold text-[var(--text)]">{totalQuestions} questions</strong>.
      </p>
      <div className="mb-8 flex justify-center gap-6">
        <div className="text-center">
          <strong className="block text-lg font-bold text-[var(--text)]">{modeLabel}</strong>
          <span className="text-xs text-[var(--faint)]">Mode</span>
        </div>
        <div className="text-center">
          <strong className="block text-lg font-bold text-[var(--text)]">{difficulty}</strong>
          <span className="text-xs text-[var(--faint)]">Difficulty</span>
        </div>
        <div className="text-center">
          <strong className="block text-lg font-bold text-[var(--text)]">{totalQuestions}</strong>
          <span className="text-xs text-[var(--faint)]">Questions</span>
        </div>
        <div className="text-center">
          <strong className="block text-lg font-bold text-[var(--text)]">
            {timeLimitSeconds > 0 ? `${Math.round(timeLimitSeconds / 60)} min` : 'Off'}
          </strong>
          <span className="text-xs text-[var(--faint)]">Timer</span>
        </div>
      </div>
      {isPremium && (
        <p className="mb-4 text-xs text-[var(--accent-strong)]">Premium session size</p>
      )}
      {start.error && (
        <p role="alert" className="mb-4 text-sm text-[var(--danger-strong)]">
          {start.error}
        </p>
      )}
      <button
        type="button"
        aria-label="Start practice"
        disabled={isStartBlocked}
        onClick={start.onStart}
        className="mx-auto inline-flex min-h-12 min-w-[200px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-7 text-sm font-bold text-zinc-950 transition hover:bg-[var(--accent2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {start.isStarting ? 'Starting…' : 'Start Session'}
        <ArrowRight aria-hidden="true" className="size-4" />
      </button>
    </section>
  );
};
