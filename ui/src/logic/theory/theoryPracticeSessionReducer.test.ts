import { describe, expect, it } from 'vitest';

import type { ITheoryAnswer, ITheorySession } from '@/core';
import {
  initialTheoryPracticeState,
  theoryPracticeReducer,
  type ITheoryPracticeState,
} from './theoryPracticeSessionReducer';

const session = { id: 'session-1', totalQuestions: 3 } as ITheorySession;
const answer = (id: string, status = 'completed') => ({ id, status }) as ITheoryAnswer;

const reduce = (
  state: ITheoryPracticeState,
  ...actions: Parameters<typeof theoryPracticeReducer>[1][]
) => actions.reduce(theoryPracticeReducer, state);

describe('theoryPracticeReducer', () => {
  it('clears all progress but keeps the new session when a session starts', () => {
    const dirty: ITheoryPracticeState = {
      ...initialTheoryPracticeState,
      questionIndex: 2,
      view: 'complete',
      answerDraft: 'draft',
      savedAnswers: [answer('a')],
      submitError: 'boom',
      endRequested: true,
    };

    const next = reduce(dirty, { type: 'sessionStarted', session });

    expect(next).toEqual({ ...initialTheoryPracticeState, session });
  });

  it('advances to the next question and resets the draft and timer', () => {
    const state = reduce(
      {
        ...initialTheoryPracticeState,
        session,
        answerDraft: 'x',
        elapsedSeconds: 9,
        view: 'submitted',
      },
      { type: 'advanced', isLastQuestion: false }
    );

    expect(state).toMatchObject({
      questionIndex: 1,
      view: 'question',
      answerDraft: '',
      elapsedSeconds: 0,
    });
  });

  it('requests completion instead of advancing past the last question', () => {
    const state = reduce(
      { ...initialTheoryPracticeState, session, completionAttempted: true },
      { type: 'advanced', isLastQuestion: true }
    );

    expect(state).toMatchObject({
      questionIndex: 0,
      endRequested: true,
      completionAttempted: false,
    });
  });

  it('saves an answer once, freezing nothing and moving to the submitted view', () => {
    const state = reduce(
      { ...initialTheoryPracticeState, session, savedAnswers: [answer('a', 'queued')] },
      { type: 'answerSaved', answer: answer('a') }
    );

    expect(state.savedAnswers).toHaveLength(1);
    expect(state).toMatchObject({ view: 'submitted', pendingSubmission: null });
  });

  it('upserts an evaluation and keeps the same state when nothing changed', () => {
    const first = answer('a');
    const added = reduce(initialTheoryPracticeState, {
      type: 'evaluationSynced',
      evaluation: first,
    });
    const again = reduce(added, { type: 'evaluationSynced', evaluation: first });

    expect(added.savedAnswers).toEqual([first]);
    expect(again).toBe(added);
  });

  it('records completion and failure separately', () => {
    const completed = reduce(
      { ...initialTheoryPracticeState, session },
      { type: 'completionAttempted' },
      { type: 'completionSucceeded', session }
    );
    const failed = reduce(
      { ...initialTheoryPracticeState, session },
      { type: 'completionAttempted' },
      { type: 'completionFailed', message: 'nope' }
    );

    expect(completed).toMatchObject({
      view: 'complete',
      completedSession: session,
      completionAttempted: true,
    });
    expect(failed).toMatchObject({ completionError: 'nope', completionAttempted: true });
  });

  it('keeps the restart body while restarting and drops it on success', () => {
    const body = { mode: 'topic' } as never;
    const started = reduce(
      { ...initialTheoryPracticeState, session },
      { type: 'restartStarted', body }
    );
    const done = reduce(
      started,
      { type: 'restartSucceeded', session },
      { type: 'restartFinished' }
    );

    expect(started).toMatchObject({ isRestarting: true, restartBody: body });
    expect(done).toMatchObject({ isRestarting: false, restartBody: null, session });
  });

  it('drops the session and reports an error when a restart fails', () => {
    const state = reduce(
      { ...initialTheoryPracticeState, session, isRestarting: true },
      { type: 'restartFailed', message: 'could not restart' }
    );

    expect(state).toMatchObject({
      session: null,
      startError: 'could not restart',
      restartBody: null,
    });
  });

  it('blocks ending while an answer is pending and clears the draft error on edit', () => {
    const blocked = reduce(initialTheoryPracticeState, {
      type: 'endBlocked',
      message: 'retry first',
    });
    const edited = reduce(blocked, { type: 'draftChanged', value: 'new' });

    expect(blocked.submitError).toBe('retry first');
    expect(edited).toMatchObject({ answerDraft: 'new', submitError: null });
  });

  it('resets everything including start errors on sessionReset', () => {
    const state = reduce(
      { ...initialTheoryPracticeState, session, startError: 'x', restartBody: {} as never },
      { type: 'sessionReset' }
    );

    expect(state).toEqual(initialTheoryPracticeState);
  });
});
