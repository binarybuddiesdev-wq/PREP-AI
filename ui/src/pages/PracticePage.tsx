import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import {
  PracticeSetup,
  TheoryFeedback,
  TheoryQuestionCard,
  TheorySessionComplete,
  type PracticeMode,
} from '@/components/practice';
import { LoadingScreen, QueryErrorState } from '@/components/layout';
import { ROUTES, type IStartTheorySessionBody, type TheoryDifficulty } from '@/core';
import {
  getHttpStatus,
  getPracticePolicy,
  usePdfSourcesReader,
  useSessionReader,
  useSettingsReader,
  useTheoryPracticeReader,
  useTheoryPracticeSession,
  useTheoryStatsReader,
  useLocalTestMode,
  useUserReader,
} from '@/logic';

const AUTO_ADVANCE_DELAY_MS = 3000;

export const PracticePage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedTopicId = searchParams.get('topicId');
  const { isLoaded } = useSessionReader();
  const userQuery = useUserReader();
  const settingsQuery = useSettingsReader();
  const { topicsQuery, weakAreasQuery } = useTheoryPracticeReader();
  const pdfSourcesQuery = usePdfSourcesReader();
  const practice = useTheoryPracticeSession();
  const { isEnabled: isLocalTestModeEnabled } = useLocalTestMode();
  const theoryStatsQuery = useTheoryStatsReader(!practice.session && !practice.completedSession);
  const isTheoryStatsAuthExpired =
    theoryStatsQuery.isError && getHttpStatus(theoryStatsQuery.error) === 401;
  const [mode, setMode] = useState<PracticeMode>('topic');
  const [topicId, setTopicId] = useState('');
  const [difficulty, setDifficulty] = useState<TheoryDifficulty>('Mid');
  const [testQuestionCount, setTestQuestionCount] = useState(10);
  const [selectedPdfIds, setSelectedPdfIds] = useState<string[]>([]);
  const difficultyWasChanged = useRef(false);
  const pdfSelectionWasInitialized = useRef(false);

  const savedDifficulty = settingsQuery.data?.preferences?.defaultDifficulty;
  useEffect(() => {
    if (
      !difficultyWasChanged.current &&
      (savedDifficulty === 'Junior' || savedDifficulty === 'Mid' || savedDifficulty === 'Senior')
    ) {
      setDifficulty(savedDifficulty);
    }
  }, [savedDifficulty]);

  useEffect(() => {
    const availableTopics = topicsQuery.data;
    if (!availableTopics?.length) return;

    if (requestedTopicId && availableTopics.some((topic) => topic.id === requestedTopicId)) {
      setTopicId(requestedTopicId);
      return;
    }

    setTopicId((currentTopicId) =>
      availableTopics.some((topic) => topic.id === currentTopicId)
        ? currentTopicId
        : availableTopics[0].id
    );
  }, [requestedTopicId, topicsQuery.data]);

  useEffect(() => {
    if (!pdfSourcesQuery.data || settingsQuery.isPending) return;
    const readyIds = new Set(
      pdfSourcesQuery.data.filter((source) => source.status === 'ready').map((source) => source.id)
    );
    setSelectedPdfIds((current) => {
      if (!pdfSelectionWasInitialized.current) {
        pdfSelectionWasInitialized.current = true;
        const savedPdfIds = settingsQuery.data?.preferences?.enabledPdfSourceIds;
        if (Array.isArray(savedPdfIds)) {
          return savedPdfIds.filter(
            (id): id is string => typeof id === 'string' && readyIds.has(id)
          );
        }
      }
      const next = current.filter((id) => readyIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [pdfSourcesQuery.data, settingsQuery.data, settingsQuery.isPending]);

  const timerPerQuestion = settingsQuery.data?.preferences?.timerPerQuestion;
  const timeLimitSeconds =
    typeof timerPerQuestion === 'number' && timerPerQuestion > 0
      ? Math.round(timerPerQuestion * 60)
      : 0;
  const isAutoAdvanceEnabled = settingsQuery.data?.preferences?.autoAdvance === true;
  const { phase: practicePhase, canContinue, continueAfterSubmit } = practice;
  useEffect(() => {
    if (!isAutoAdvanceEnabled || practicePhase !== 'submitted' || !canContinue) return;
    const timeout = globalThis.setTimeout(continueAfterSubmit, AUTO_ADVANCE_DELAY_MS);
    return () => globalThis.clearTimeout(timeout);
  }, [canContinue, continueAfterSubmit, isAutoAdvanceEnabled, practicePhase]);

  if (!isLoaded || userQuery.isPending) {
    return <LoadingScreen label="Loading practice setup…" layout="embedded" />;
  }

  const profileUnavailable = userQuery.isError || !userQuery.data;
  const { isPremium, totalQuestions: planQuestionLimit } = getPracticePolicy(
    userQuery.data?.role ?? 'USER'
  );
  const preferredSessionLength = settingsQuery.data?.preferences?.sessionLength;
  const isLocalTestMode =
    isLocalTestModeEnabled && theoryStatsQuery.data?.localTestMode?.available === true;
  const maxQuestionsPerSession = isLocalTestMode
    ? (theoryStatsQuery.data?.localTestMode?.maxQuestionsPerSession ?? planQuestionLimit)
    : planQuestionLimit;
  const isSupportedSessionLength = [5, 10, 15, 20].includes(preferredSessionLength as number);
  let requestedQuestions: number = planQuestionLimit;
  if (isLocalTestMode) requestedQuestions = testQuestionCount;
  else if (isSupportedSessionLength) requestedQuestions = preferredSessionLength as number;
  const totalQuestions = Math.min(requestedQuestions, maxQuestionsPerSession);

  const createSessionBody = (): IStartTheorySessionBody => ({
    ...(mode === 'topic' ? { topicId } : {}),
    ...(mode === 'pdf' ? { pdfIds: selectedPdfIds } : {}),
    mode,
    difficulty,
    totalQuestions,
  });
  const handleStart = () => void practice.start(createSessionBody());
  const handlePracticeSameTopic = () => void practice.restart(createSessionBody());

  if (practice.completedSession) {
    return (
      <TheorySessionComplete
        session={practice.completedSession}
        answers={practice.savedAnswers}
        onPracticeAgain={practice.reset}
        onGoToDashboard={() => navigate(ROUTES.dashboard)}
      />
    );
  }

  if (practice.session) {
    if (practice.phase === 'loading') {
      return (
        <LoadingScreen
          label={
            practice.session.mode === 'pdf'
              ? 'Preparing questions from your PDFs…'
              : 'Loading your questions…'
          }
          layout="embedded"
        />
      );
    }

    if (practice.phase === 'error') {
      if (practice.session.mode === 'pdf') {
        return (
          <main className="mx-auto w-full max-w-3xl rounded-xl border border-[var(--red-bg)] bg-[var(--red-bg)] p-5 sm:p-6">
            <h1 className="text-lg font-semibold text-[var(--text-h)]">
              PDF questions could not be prepared
            </h1>
            <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
              Check the error details, retry question generation, or end this session and choose
              another source.
            </p>
            {practice.questionsQuery.error?.message ? (
              <p className="mt-3 break-words rounded-lg bg-[var(--surface)] p-3 text-xs leading-5 text-[var(--danger-strong)]">
                {practice.questionsQuery.error.message}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={practice.questionsQuery.isFetching}
                onClick={() => void practice.questionsQuery.refetch()}
                className="min-h-10 rounded-lg border border-[var(--border2)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
              >
                {practice.questionsQuery.isFetching ? 'Retrying…' : 'Retry questions'}
              </button>
              <button
                type="button"
                disabled={practice.isCompleting}
                onClick={() => void practice.end()}
                className="min-h-10 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-zinc-950 transition hover:bg-[var(--accent2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
              >
                {practice.isCompleting ? 'Ending session…' : 'End session'}
              </button>
            </div>
          </main>
        );
      }
      return (
        <main className="mx-auto w-full max-w-3xl">
          <QueryErrorState
            title="Couldn’t load your questions"
            description="Your session is saved, but its questions could not be loaded. Try again to continue."
            details={practice.questionsQuery.error?.message}
            onRetry={() => void practice.questionsQuery.refetch()}
            isRetrying={practice.questionsQuery.isFetching}
          />
        </main>
      );
    }

    if (practice.phase === 'empty') {
      return (
        <main className="mx-auto w-full max-w-3xl rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6">
          <h1 className="mb-2 text-xl font-semibold text-[var(--text-h)]">
            No questions available
          </h1>
          <p className="text-sm leading-6 text-[var(--dim)]">
            The server returned no questions for this session. End it and choose a different topic.
          </p>
          <button
            type="button"
            onClick={practice.end}
            className="mt-4 min-h-10 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-zinc-950 transition hover:bg-[var(--accent2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            End session
          </button>
        </main>
      );
    }

    let completionRetryLabel = 'Retry session completion';
    if (practice.isRestarting) completionRetryLabel = 'Starting again…';
    else if (practice.isCompleting) completionRetryLabel = 'Completing…';
    else if (practice.canRetryRestart) completionRetryLabel = 'Retry same-topic restart';

    if (practice.phase === 'complete') {
      return (
        <main className="mx-auto w-full max-w-3xl">
          <section
            role="alert"
            className="rounded-xl border border-[var(--red-bg)] bg-[var(--red-bg)] p-5"
          >
            <h1 className="text-lg font-semibold text-[var(--text-h)]">
              Session completion needs attention
            </h1>
            <p className="mt-1 text-sm text-[var(--danger-strong)]">
              {practice.completionError || 'The session could not be completed.'}
            </p>
            <button
              type="button"
              disabled={practice.isCompleting}
              onClick={practice.retryCompletion}
              className="mt-4 min-h-10 rounded-lg border border-[var(--border2)] px-4 text-sm text-[var(--text)] transition hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-60"
            >
              {practice.isCompleting ? 'Completing…' : 'Retry completion'}
            </button>
          </section>
        </main>
      );
    }

    if (!practice.activeQuestion) return null;

    let activePanel: ReactNode;
    if (practice.phase === 'submitted' && practice.evaluation) {
      activePanel = (
        <TheoryFeedback
          answer={practice.evaluation}
          evaluationError={
            practice.evaluationQuery.isError ? practice.evaluationQuery.error.message : null
          }
          isRefreshing={practice.evaluationQuery.isFetching}
          isEnding={practice.isEnding}
          isCompleting={practice.isCompleting}
          isRestarting={practice.isRestarting}
          canContinue={practice.canContinue}
          onRetryEvaluation={() => void practice.evaluationQuery.refetch()}
          onContinue={practice.continueAfterSubmit}
          onPracticeSameTopic={handlePracticeSameTopic}
          onEnd={() => void practice.end()}
        />
      );
    } else if (practice.phase === 'submitted') {
      activePanel = (
        <aside
          role="status"
          className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-sm text-[var(--dim)] sm:p-8"
        >
          Evaluation is being prepared.
        </aside>
      );
    } else {
      activePanel = (
        <TheoryQuestionCard
          question={practice.activeQuestion}
          currentQuestion={practice.progress.current}
          totalQuestions={practice.progress.total}
          elapsedSeconds={practice.elapsedSeconds}
          timeLimitSeconds={timeLimitSeconds}
          answerDraft={practice.answerDraft}
          isSubmitting={practice.isSubmitting}
          isAnswerFrozen={practice.isAnswerFrozen}
          submitError={practice.submitError}
          submitted={false}
          onAnswerChange={practice.setAnswerDraft}
          onSubmit={() => void practice.submit()}
          onSkip={practice.skip}
          onEnd={practice.end}
        />
      );
    }

    return (
      <main className="mx-auto w-full pt-1">
        <h1 className="mb-4 mt-0 text-[1.35rem] font-bold text-[var(--text-h)]">
          Practice Session
        </h1>
        <div className="grid gap-5 min-[1025px]:grid-cols-[minmax(0,1fr)_320px]">
          {activePanel}
          <div aria-hidden="true" className="hidden min-[1025px]:block" />
        </div>
        {practice.completionError ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[var(--red-bg)] bg-[var(--red-bg)] p-3 text-sm text-[var(--danger-strong)]"
          >
            <p>{practice.completionError}</p>
            <button
              type="button"
              disabled={practice.isCompleting || practice.isRestarting}
              onClick={() =>
                practice.canRetryRestart ? practice.retryRestart() : practice.retryCompletion()
              }
              className="mt-2 min-h-9 rounded-lg border border-[var(--border2)] px-3 text-sm text-[var(--text)] transition hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-60"
            >
              {completionRetryLabel}
            </button>
          </div>
        ) : null}
      </main>
    );
  }

  let dailySessionsError: string | null = null;
  if (isTheoryStatsAuthExpired) {
    dailySessionsError = 'Your session has expired. Refresh the page and sign in again.';
  } else if (theoryStatsQuery.isError) {
    dailySessionsError = theoryStatsQuery.error?.message ?? 'Practice usage could not be loaded.';
  }

  return (
    <div className="w-full space-y-4">
      {profileUnavailable ? (
        <section
          role="alert"
          className="rounded-xl border border-[var(--red-bg)] bg-[var(--red-bg)] p-4 sm:p-5"
        >
          <h2 className="text-sm font-semibold text-[var(--text-h)]">
            Profile details unavailable
          </h2>
          <p className="mt-1 text-sm leading-5 text-[var(--dim)]">
            Practice setup remains available with the free-plan limit of {totalQuestions} questions.
            Retry your profile to load your account limits. Server limits still apply.
          </p>
          {userQuery.error?.message ? (
            <p className="mt-2 break-words text-xs text-[var(--danger-strong)]">
              {userQuery.error.message}
            </p>
          ) : null}
          <button
            type="button"
            disabled={userQuery.isFetching}
            onClick={() => void userQuery.refetch()}
            className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--border2)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-60"
          >
            {userQuery.isFetching ? 'Retrying...' : 'Retry profile'}
          </button>
        </section>
      ) : null}
      <PracticeSetup
        mode={mode}
        difficulty={difficulty}
        totalQuestions={totalQuestions}
        timeLimitSeconds={timeLimitSeconds}
        isPremium={isPremium}
        localTest={{
          isEnabled: isLocalTestMode,
          maxQuestionsPerSession,
          onQuestionCountChange: (count) =>
            setTestQuestionCount(Math.max(1, Math.min(maxQuestionsPerSession, Math.floor(count)))),
        }}
        quota={{
          dailySessions: theoryStatsQuery.data?.dailySessions ?? null,
          isLoading: theoryStatsQuery.isPending,
          isFetching: theoryStatsQuery.isFetching,
          error: dailySessionsError,
          onRetry: isTheoryStatsAuthExpired ? null : () => void theoryStatsQuery.refetch(),
        }}
        topics={{
          items: topicsQuery.data ?? [],
          selectedId: topicId,
          isLoading: topicsQuery.isPending,
          error: topicsQuery.isError ? topicsQuery.error.message : null,
          onRetry: () => void topicsQuery.refetch(),
          onSelect: setTopicId,
        }}
        weakAreas={{
          items: weakAreasQuery.data ?? [],
          isLoading: weakAreasQuery.isPending,
          error: weakAreasQuery.isError ? weakAreasQuery.error.message : null,
          onRetry: () => void weakAreasQuery.refetch(),
        }}
        pdf={{
          sources: pdfSourcesQuery.data ?? [],
          selectedIds: selectedPdfIds,
          isLoading: pdfSourcesQuery.isPending,
          error: pdfSourcesQuery.isError ? pdfSourcesQuery.error.message : null,
          onRetry: () => void pdfSourcesQuery.refetch(),
          onSelectionChange: setSelectedPdfIds,
          onManage: () => navigate(ROUTES.settingsDocuments),
        }}
        start={{
          isStarting: practice.isStarting,
          error: practice.startError,
          onStart: handleStart,
        }}
        onModeChange={setMode}
        onDifficultyChange={(nextDifficulty) => {
          difficultyWasChanged.current = true;
          setDifficulty(nextDifficulty);
        }}
      />
    </div>
  );
};
