import { PracticeModeSelector, PRACTICE_MODES } from './PracticeModeSelector';
import { MAX_PDF_SELECTION, PracticePdfPanel } from './PracticePdfPanel';
import { PracticeQuotaBanner } from './PracticeQuotaBanner';
import { PracticeStartCard } from './PracticeStartCard';
import { PracticeTopicPanel } from './PracticeTopicPanel';
import { PracticeWeakAreasPanel } from './PracticeWeakAreasPanel';
import type { IPracticeSetupProps } from './PracticeSetup.types';

type StartBlockers = Pick<IPracticeSetupProps, 'mode' | 'topics' | 'weakAreas' | 'pdf'>;

const hasValidPdfSelection = (pdf: IPracticeSetupProps['pdf']) => {
  const readyIds = new Set(
    pdf.sources.filter((source) => source.status === 'ready').map((source) => source.id)
  );
  const count = pdf.selectedIds.length;
  return (
    count >= 1 && count <= MAX_PDF_SELECTION && pdf.selectedIds.every((id) => readyIds.has(id))
  );
};

/** True while the chosen mode still lacks something it needs to start a session. */
const isModeNotReady = ({ mode, topics, weakAreas, pdf }: StartBlockers) => {
  if (mode === 'topic') {
    return (
      topics.isLoading || Boolean(topics.error) || topics.items.length === 0 || !topics.selectedId
    );
  }
  if (mode === 'weak') {
    return weakAreas.isLoading || Boolean(weakAreas.error) || weakAreas.items.length === 0;
  }
  return pdf.isLoading || Boolean(pdf.error) || !hasValidPdfSelection(pdf);
};

const getSelectionLabel = (props: IPracticeSetupProps) => {
  if (props.mode === 'topic') {
    const topic = props.topics.items.find((item) => item.id === props.topics.selectedId);
    return topic?.name ?? 'a topic';
  }
  if (props.mode === 'weak') return 'your weak areas';
  const count = props.pdf.selectedIds.length;
  return `${count} PDF${count === 1 ? '' : 's'}`;
};

export const PracticeSetup = (props: IPracticeSetupProps) => {
  const {
    mode,
    difficulty,
    totalQuestions,
    timeLimitSeconds = 0,
    isPremium,
    localTest,
    quota,
    topics,
    weakAreas,
    pdf,
    start,
    onModeChange,
    onDifficultyChange,
  } = props;

  const isDailyQuotaReached =
    quota.dailySessions !== null && quota.dailySessions.used >= quota.dailySessions.limit;
  const isStartBlocked =
    start.isStarting || isDailyQuotaReached || isModeNotReady({ mode, topics, weakAreas, pdf });

  const renderModePanel = () => {
    if (mode === 'topic') {
      return (
        <PracticeTopicPanel
          topics={topics}
          difficulty={difficulty}
          onDifficultyChange={onDifficultyChange}
        />
      );
    }
    if (mode === 'weak') {
      return (
        <PracticeWeakAreasPanel
          weakAreas={weakAreas}
          difficulty={difficulty}
          onDifficultyChange={onDifficultyChange}
        />
      );
    }
    return (
      <PracticePdfPanel pdf={pdf} difficulty={difficulty} onDifficultyChange={onDifficultyChange} />
    );
  };

  return (
    <main className="mx-auto w-full space-y-5 pt-1 sm:space-y-6">
      <header>
        <h1 className="m-0 mb-[0.2rem] text-[1.35rem] font-bold text-[var(--text-h)]">
          Practice Session
        </h1>
        <p className="text-[0.9rem] text-[var(--dim)]">
          Choose how you want to practice, then configure your session.
        </p>
      </header>

      <PracticeQuotaBanner
        dailySessions={quota.dailySessions}
        isLoading={quota.isLoading}
        isRetrying={quota.isFetching}
        errorMessage={quota.error}
        onRetry={quota.onRetry}
      />

      <PracticeModeSelector mode={mode} onModeChange={onModeChange} />

      <section className="app-shell-panel rounded-[14px] border border-[var(--border)] bg-[var(--card)] p-6">
        {localTest.isEnabled && (
          <label className="mb-5 flex max-w-xs flex-col gap-2 text-sm font-medium text-[var(--text)]">
            Test session question count
            <select
              aria-label="Test session question count"
              value={totalQuestions}
              onChange={(event) =>
                localTest.onQuestionCountChange(Number(event.currentTarget.value))
              }
              className="min-h-10 rounded-lg border border-[var(--border2)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              {Array.from(
                { length: localTest.maxQuestionsPerSession },
                (_, index) => index + 1
              ).map((count) => (
                <option key={count} value={count}>
                  {count} questions
                </option>
              ))}
            </select>
            <span className="text-xs font-normal text-[var(--dim)]">
              Choose between 1 and {localTest.maxQuestionsPerSession} questions for this test
              session.
            </span>
          </label>
        )}
        {renderModePanel()}
      </section>

      <PracticeStartCard
        start={start}
        selectionLabel={getSelectionLabel(props)}
        modeLabel={PRACTICE_MODES.find((item) => item.value === mode)?.label}
        difficulty={difficulty}
        totalQuestions={totalQuestions}
        timeLimitSeconds={timeLimitSeconds}
        isPremium={isPremium}
        isStartBlocked={isStartBlocked}
      />
    </main>
  );
};
