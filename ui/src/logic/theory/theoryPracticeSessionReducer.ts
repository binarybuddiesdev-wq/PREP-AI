import type {
  IStartTheorySessionBody,
  ISubmitTheoryAnswerBody,
  ITheoryAnswer,
  ITheorySession,
} from '@/core';

export type TheoryPracticeView = 'question' | 'submitted' | 'complete';

export interface IPendingTheorySubmission {
  sessionId: string;
  body: Readonly<ISubmitTheoryAnswerBody>;
  idempotencyKey: string;
}

export interface ITheoryPracticeState {
  session: ITheorySession | null;
  completedSession: ITheorySession | null;
  savedAnswers: ITheoryAnswer[];
  currentAnswer: ITheoryAnswer | null;
  pendingSubmission: IPendingTheorySubmission | null;
  questionIndex: number;
  view: TheoryPracticeView;
  answerDraft: string;
  elapsedSeconds: number;
  startError: string | null;
  submitError: string | null;
  completionError: string | null;
  isRestarting: boolean;
  restartBody: IStartTheorySessionBody | null;
  endRequested: boolean;
  completionAttempted: boolean;
}

export type TheoryPracticeAction =
  | { type: 'sessionStarted'; session: ITheorySession }
  | { type: 'sessionReset' }
  | { type: 'startAttempted' }
  | { type: 'startFailed'; message: string }
  | { type: 'elapsedChanged'; seconds: number }
  | { type: 'evaluationSynced'; evaluation: ITheoryAnswer }
  | { type: 'completionAttempted' }
  | { type: 'completionSucceeded'; session: ITheorySession }
  | { type: 'completionFailed'; message: string }
  | { type: 'completionRetryRequested' }
  | { type: 'advanced'; isLastQuestion: boolean }
  | { type: 'submitAttempted' }
  | { type: 'submissionPrepared'; submission: IPendingTheorySubmission }
  | { type: 'answerSaved'; answer: ITheoryAnswer }
  | { type: 'submitFailed'; message: string }
  | { type: 'questionSkipped' }
  | { type: 'endBlocked'; message: string }
  | { type: 'endRequested' }
  | { type: 'continued' }
  | { type: 'restartStarted'; body: IStartTheorySessionBody }
  | { type: 'restartCompletionFailed'; message: string }
  | { type: 'restartSucceeded'; session: ITheorySession }
  | { type: 'restartFailed'; message: string }
  | { type: 'restartFinished' }
  | { type: 'draftChanged'; value: string };

export const initialTheoryPracticeState: ITheoryPracticeState = {
  session: null,
  completedSession: null,
  savedAnswers: [],
  currentAnswer: null,
  pendingSubmission: null,
  questionIndex: 0,
  view: 'question',
  answerDraft: '',
  elapsedSeconds: 0,
  startError: null,
  submitError: null,
  completionError: null,
  isRestarting: false,
  restartBody: null,
  endRequested: false,
  completionAttempted: false,
};

/** Everything tied to one session's progress; cleared when a session starts, restarts or resets. */
const withClearedProgress = (state: ITheoryPracticeState): ITheoryPracticeState => ({
  ...state,
  completedSession: null,
  savedAnswers: [],
  currentAnswer: null,
  pendingSubmission: null,
  questionIndex: 0,
  view: 'question',
  answerDraft: '',
  elapsedSeconds: 0,
  submitError: null,
  completionError: null,
  endRequested: false,
  completionAttempted: false,
});

const upsertAnswer = (answers: ITheoryAnswer[], answer: ITheoryAnswer): ITheoryAnswer[] => {
  const index = answers.findIndex((saved) => saved.id === answer.id);
  if (index < 0) return [...answers, answer];
  if (answers[index] === answer) return answers;
  return answers.map((saved, position) => (position === index ? answer : saved));
};

export const theoryPracticeReducer = (
  state: ITheoryPracticeState,
  action: TheoryPracticeAction
): ITheoryPracticeState => {
  switch (action.type) {
    case 'sessionStarted':
      return withClearedProgress({ ...state, session: action.session });
    case 'sessionReset':
      return withClearedProgress({ ...state, session: null, startError: null, restartBody: null });
    case 'startAttempted':
      return { ...state, startError: null };
    case 'startFailed':
      return { ...state, startError: action.message };
    case 'elapsedChanged':
      return { ...state, elapsedSeconds: action.seconds };
    case 'evaluationSynced': {
      const savedAnswers = upsertAnswer(state.savedAnswers, action.evaluation);
      return savedAnswers === state.savedAnswers ? state : { ...state, savedAnswers };
    }
    case 'completionAttempted':
      return { ...state, completionAttempted: true, completionError: null };
    case 'completionSucceeded':
      return { ...state, completedSession: action.session, view: 'complete' };
    case 'completionFailed':
      return { ...state, completionError: action.message };
    case 'completionRetryRequested':
      return { ...state, completionAttempted: false };
    case 'advanced': {
      const cleared = { ...state, submitError: null, answerDraft: '', elapsedSeconds: 0 };
      if (action.isLastQuestion) {
        return { ...cleared, endRequested: true, completionAttempted: false };
      }
      return { ...cleared, questionIndex: state.questionIndex + 1, view: 'question' };
    }
    case 'submitAttempted':
      return { ...state, submitError: null };
    case 'submissionPrepared':
      return { ...state, pendingSubmission: action.submission };
    case 'answerSaved':
      return {
        ...state,
        currentAnswer: action.answer,
        savedAnswers: [
          ...state.savedAnswers.filter((item) => item.id !== action.answer.id),
          action.answer,
        ],
        pendingSubmission: null,
        view: 'submitted',
      };
    case 'submitFailed':
      return { ...state, submitError: action.message };
    case 'questionSkipped':
      return { ...state, pendingSubmission: null, submitError: null };
    case 'endBlocked':
      return { ...state, restartBody: null, submitError: action.message };
    case 'endRequested':
      return { ...state, restartBody: null, endRequested: true };
    case 'continued':
      return { ...state, restartBody: null, completionError: null, currentAnswer: null };
    case 'restartStarted':
      return {
        ...state,
        isRestarting: true,
        restartBody: action.body,
        completionError: null,
        startError: null,
      };
    case 'restartCompletionFailed':
      return { ...state, completionError: action.message, isRestarting: false };
    case 'restartSucceeded':
      return withClearedProgress({ ...state, session: action.session, restartBody: null });
    case 'restartFailed':
      return withClearedProgress({
        ...state,
        session: null,
        startError: action.message,
        restartBody: null,
      });
    case 'restartFinished':
      return { ...state, isRestarting: false };
    case 'draftChanged':
      return { ...state, answerDraft: action.value, submitError: null };
  }
};
