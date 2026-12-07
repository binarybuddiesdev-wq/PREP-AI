import { useCallback, useEffect, useReducer, useRef } from 'react';

import type { IStartTheorySessionBody, ISubmitTheoryAnswerBody, ITheorySession } from '@/core';
import { createIdempotencyKey, getApiErrorMessage } from '@/utils';
import { useTheoryAnswerCommand } from './useTheoryAnswerCommand';
import { useTheoryCompleteSessionCommand } from './useTheoryCompleteSessionCommand';
import { useTheoryEvaluationReader } from './useTheoryEvaluationReader';
import { useTheorySessionCommand } from './useTheorySessionCommand';
import { useTheorySessionQuestionsReader } from './useTheoryPracticeReader';
import { isPdfQuestionGenerationPending } from './pdfQuestionGeneration';
import {
  initialTheoryPracticeState,
  theoryPracticeReducer,
  type IPendingTheorySubmission,
  type TheoryPracticeView,
} from './theoryPracticeSessionReducer';

export type TheoryPracticePhase =
  'setup' | 'loading' | 'error' | 'question' | 'submitted' | 'empty' | 'complete';

const resolvePracticePhase = (input: {
  hasSession: boolean;
  isLoading: boolean;
  isError: boolean;
  hasQuestions: boolean;
  view: TheoryPracticeView;
}): TheoryPracticePhase => {
  if (!input.hasSession) return 'setup';
  if (input.isLoading) return 'loading';
  if (input.isError) return 'error';
  if (!input.hasQuestions) return input.view === 'complete' ? 'complete' : 'empty';
  return input.view;
};

export const useTheoryPracticeSession = () => {
  const startCommand = useTheorySessionCommand();
  const answerCommand = useTheoryAnswerCommand();
  const completionCommand = useTheoryCompleteSessionCommand();
  const [state, dispatch] = useReducer(theoryPracticeReducer, initialTheoryPracticeState);
  const {
    session,
    completedSession,
    savedAnswers,
    currentAnswer,
    pendingSubmission,
    questionIndex,
    view,
    answerDraft,
    elapsedSeconds,
    startError,
    submitError,
    completionError,
    isRestarting,
    restartBody,
    endRequested,
    completionAttempted,
  } = state;
  const startLock = useRef(false);
  const submitLock = useRef(false);
  const completionLock = useRef(false);
  const pendingSubmissionRef = useRef<IPendingTheorySubmission | null>(null);
  const sessionId = session?.id ?? '';
  const isPdfStudy = session?.mode === 'pdf';
  const questionsQuery = useTheorySessionQuestionsReader(
    sessionId,
    session?.totalQuestions,
    isPdfStudy
  );
  const pdfQuestionsPending = isPdfStudy && isPdfQuestionGenerationPending(questionsQuery.error);
  const evaluationQuery = useTheoryEvaluationReader(sessionId, currentAnswer?.id ?? '');
  const questions = questionsQuery.data ?? [];
  const evaluation = evaluationQuery.data ?? currentAnswer;
  const evaluationPending = evaluation?.status === 'queued' || evaluation?.status === 'running';
  const activeQuestion =
    view === 'complete' || questionsQuery.isError ? null : (questions[questionIndex] ?? null);

  const phase = resolvePracticePhase({
    hasSession: Boolean(session),
    isLoading: questionsQuery.isPending || pdfQuestionsPending,
    isError: questionsQuery.isError,
    hasQuestions: questions.length > 0,
    view,
  });

  useEffect(() => {
    if (phase !== 'question' || !activeQuestion) return;
    const startedAt = Date.now();
    dispatch({ type: 'elapsedChanged', seconds: 0 });
    const interval = globalThis.setInterval(() => {
      dispatch({ type: 'elapsedChanged', seconds: Math.floor((Date.now() - startedAt) / 1000) });
    }, 1000);
    return () => globalThis.clearInterval(interval);
  }, [activeQuestion?.id, phase]);

  useEffect(() => {
    if (!evaluation) return;
    dispatch({ type: 'evaluationSynced', evaluation });
  }, [evaluation]);

  const completeSession = useCallback(async (): Promise<ITheorySession | null> => {
    if (!sessionId || completionLock.current || completionCommand.isPending || evaluationPending) {
      return null;
    }
    completionLock.current = true;
    dispatch({ type: 'completionAttempted' });
    try {
      const completed = await completionCommand.mutateAsync(sessionId);
      dispatch({ type: 'completionSucceeded', session: completed });
      return completed;
    } catch (error) {
      dispatch({
        type: 'completionFailed',
        message: getApiErrorMessage(error, 'complete the session'),
      });
      return null;
    } finally {
      completionLock.current = false;
    }
  }, [completionCommand, evaluationPending, sessionId]);

  useEffect(() => {
    if (
      !endRequested ||
      completionAttempted ||
      evaluationPending ||
      evaluationQuery.isError ||
      phase === 'complete'
    ) {
      return;
    }
    void completeSession();
  }, [
    completeSession,
    completionAttempted,
    endRequested,
    evaluationPending,
    evaluationQuery.isError,
    phase,
  ]);

  const start = useCallback(
    async (body: IStartTheorySessionBody): Promise<ITheorySession | null> => {
      if (session || startLock.current || startCommand.isPending) return null;
      startLock.current = true;
      dispatch({ type: 'startAttempted' });
      try {
        const startedSession = await startCommand.mutateAsync({
          body,
          idempotencyKey: createIdempotencyKey(),
        });
        dispatch({ type: 'sessionStarted', session: startedSession });
        pendingSubmissionRef.current = null;
        return startedSession;
      } catch (error) {
        dispatch({
          type: 'startFailed',
          message: getApiErrorMessage(error, 'start this practice session'),
        });
        return null;
      } finally {
        startLock.current = false;
      }
    },
    [session, startCommand]
  );

  const advance = useCallback(() => {
    const isLastQuestion = questionIndex + 1 >= questions.length;
    dispatch({ type: 'advanced', isLastQuestion });
    if (isLastQuestion) void completeSession();
  }, [completeSession, questionIndex, questions.length]);

  const submit = useCallback(async (): Promise<boolean> => {
    if (
      phase !== 'question' ||
      !sessionId ||
      !activeQuestion ||
      !answerDraft.trim() ||
      submitLock.current ||
      answerCommand.isPending
    ) {
      return false;
    }

    submitLock.current = true;
    dispatch({ type: 'submitAttempted' });
    let request = pendingSubmissionRef.current;
    if (!request) {
      const body = Object.freeze<ISubmitTheoryAnswerBody>({
        questionId: activeQuestion.id,
        questionText: activeQuestion.question,
        userAnswer: answerDraft.trim(),
        timeTaken: elapsedSeconds,
      });
      request = Object.freeze({
        sessionId,
        body,
        idempotencyKey: createIdempotencyKey(),
      });
      pendingSubmissionRef.current = request;
      dispatch({ type: 'submissionPrepared', submission: request });
    }
    try {
      const savedAnswer = await answerCommand.mutateAsync(request);
      pendingSubmissionRef.current = null;
      dispatch({ type: 'answerSaved', answer: savedAnswer });
      return true;
    } catch (error) {
      dispatch({ type: 'submitFailed', message: getApiErrorMessage(error, 'save your answer') });
      return false;
    } finally {
      submitLock.current = false;
    }
  }, [activeQuestion, answerCommand, answerDraft, elapsedSeconds, phase, sessionId]);

  const skip = useCallback(() => {
    if (phase !== 'question') return;
    pendingSubmissionRef.current = null;
    dispatch({ type: 'questionSkipped' });
    advance();
  }, [advance, phase]);

  const end = useCallback(async () => {
    if (!session || phase === 'setup' || phase === 'complete') return;
    if (pendingSubmissionRef.current) {
      dispatch({
        type: 'endBlocked',
        message: 'Retry this answer or skip it before ending the session.',
      });
      return;
    }
    dispatch({ type: 'endRequested' });
    if (!evaluationPending && !evaluationQuery.isError) {
      dispatch({ type: 'completionRetryRequested' });
      await completeSession();
    }
  }, [completeSession, evaluationPending, evaluationQuery.isError, phase, session]);

  const continueAfterSubmit = useCallback(() => {
    if (phase === 'submitted' && !evaluationPending && !evaluationQuery.isError) {
      dispatch({ type: 'continued' });
      advance();
    }
  }, [advance, evaluationPending, evaluationQuery.isError, phase]);

  const restart = useCallback(
    async (body: IStartTheorySessionBody): Promise<ITheorySession | null> => {
      if (
        !sessionId ||
        phase !== 'submitted' ||
        evaluationPending ||
        evaluationQuery.isError ||
        startLock.current ||
        completionLock.current ||
        startCommand.isPending ||
        completionCommand.isPending
      ) {
        return null;
      }

      startLock.current = true;
      completionLock.current = true;
      dispatch({ type: 'restartStarted', body });

      try {
        await completionCommand.mutateAsync(sessionId);
      } catch (error) {
        dispatch({
          type: 'restartCompletionFailed',
          message: getApiErrorMessage(error, 'complete the current session'),
        });
        startLock.current = false;
        completionLock.current = false;
        return null;
      }

      completionLock.current = false;
      completionCommand.reset();

      try {
        const startedSession = await startCommand.mutateAsync({
          body,
          idempotencyKey: createIdempotencyKey(),
        });
        dispatch({ type: 'restartSucceeded', session: startedSession });
        pendingSubmissionRef.current = null;
        answerCommand.reset();
        return startedSession;
      } catch (error) {
        dispatch({
          type: 'restartFailed',
          message: getApiErrorMessage(error, 'restart this session'),
        });
        pendingSubmissionRef.current = null;
        answerCommand.reset();
        return null;
      } finally {
        startLock.current = false;
        dispatch({ type: 'restartFinished' });
      }
    },
    [
      answerCommand,
      completionCommand,
      evaluationPending,
      evaluationQuery.isError,
      phase,
      sessionId,
      startCommand,
    ]
  );

  const retryRestart = useCallback(() => {
    if (restartBody) void restart(restartBody);
  }, [restart, restartBody]);

  const reset = useCallback(() => {
    dispatch({ type: 'sessionReset' });
    pendingSubmissionRef.current = null;
    answerCommand.reset();
    completionCommand.reset();
  }, [answerCommand, completionCommand]);

  const setDraft = useCallback((value: string) => {
    if (pendingSubmissionRef.current) return;
    dispatch({ type: 'draftChanged', value });
  }, []);

  return {
    session,
    sessionId,
    phase,
    questions,
    questionsQuery,
    activeQuestion: phase === 'question' || phase === 'submitted' ? activeQuestion : null,
    progress: {
      current: phase === 'question' || phase === 'submitted' ? questionIndex + 1 : 0,
      total: questions.length,
    },
    answerDraft,
    setAnswerDraft: setDraft,
    elapsedSeconds,
    isStarting: startCommand.isPending,
    isSubmitting: answerCommand.isPending,
    isAnswerFrozen: pendingSubmission !== null,
    evaluation,
    evaluationQuery,
    canContinue:
      Boolean(evaluation) && !evaluationPending && !evaluationQuery.isError && !endRequested,
    isEnding: endRequested && (evaluationPending || evaluationQuery.isError),
    isCompleting: completionCommand.isPending,
    isEndRequested: endRequested,
    completionError: completionError ?? completionCommand.error?.message ?? null,
    completedSession: isRestarting ? null : (completedSession ?? completionCommand.data ?? null),
    isRestarting,
    canRetryRestart: restartBody !== null,
    savedAnswers,
    scoredAnswerCount: savedAnswers.filter((answer) => answer.aiScore !== null).length,
    failedAnswerCount: savedAnswers.filter((answer) => answer.status === 'failed').length,
    endRequested,
    startError: startError ?? startCommand.error?.message ?? null,
    submitError: submitError ?? answerCommand.error?.message ?? null,
    start,
    submit,
    retryCompletion: () => {
      dispatch({ type: 'completionRetryRequested' });
      void completeSession();
    },
    skip,
    end,
    completeSession,
    continueAfterSubmit,
    restart,
    retryRestart,
    reset,
  };
};
