import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ITheoryAnswer } from '@/core';
import { TheoryFeedback } from './TheoryFeedback';
import type { ITheoryFeedbackProps } from './TheoryFeedback.types';

const createAnswer = (
  status: ITheoryAnswer['status'],
  aiScore: number | null = null
): ITheoryAnswer => ({
  id: 'answer-one',
  sessionId: 'session-one',
  questionId: 'question-one',
  questionText: 'Question?',
  userAnswer: 'Answer.',
  aiScore,
  aiFeedback: status === 'completed' ? 'Clear explanation.' : null,
  evaluationProvider: null,
  evaluationModel: null,
  evaluationPromptVersion: null,
  status,
  failureMessage: status === 'failed' ? 'Evaluation service unavailable.' : null,
  startedAt: null,
  completedAt: null,
  timeTaken: 20,
  createdAt: '2026-11-04T07:00:00.000Z',
  updatedAt: '2026-11-04T07:00:00.000Z',
});

const createProps = (overrides: Partial<ITheoryFeedbackProps> = {}): ITheoryFeedbackProps => ({
  answer: createAnswer('queued'),
  evaluationError: null,
  isRefreshing: false,
  isEnding: false,
  isCompleting: false,
  isRestarting: false,
  canContinue: false,
  onRetryEvaluation: vi.fn(),
  onContinue: vi.fn(),
  onPracticeSameTopic: vi.fn(),
  onEnd: vi.fn(),
  ...overrides,
});

describe('TheoryFeedback', () => {
  it('shows progress without a fabricated score while evaluation is pending', () => {
    render(<TheoryFeedback {...createProps()} />);

    expect(screen.getByRole('status')).toHaveTextContent(/evaluation is in progress/i);
    expect(screen.queryByText(/\/10/)).not.toBeInTheDocument();
  });

  it('shows a completed zero score and returned feedback', () => {
    render(
      <TheoryFeedback
        {...createProps({ answer: createAnswer('completed', 0), canContinue: true })}
      />
    );

    expect(screen.getByRole('region', { name: 'Answer feedback: 0.0 out of 10' })).toHaveClass(
      'border-[var(--border)]',
      'bg-[var(--card)]'
    );
    expect(screen.getByText('0.0')).toHaveClass('text-[var(--text)]');
    expect(screen.getByRole('progressbar', { name: 'Answer score' })).toHaveAttribute(
      'aria-valuenow',
      '0'
    );
    expect(screen.getByText('Decent Answer!')).toBeVisible();
    expect(screen.getByText('Clear explanation.')).toBeVisible();
  });

  it('shows the structured feedback breakdown for a completed answer', () => {
    render(
      <TheoryFeedback
        {...createProps({
          answer: {
            ...createAnswer('completed', 6),
            feedbackDetails: {
              strengths: ['Correct definition'],
              gaps: [],
              missingConcepts: ['closures'],
            },
          },
        })}
      />
    );

    expect(screen.getByRole('region', { name: 'What you got right' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Concepts to review' })).toHaveTextContent(
      'closures'
    );
  });

  it('uses the reference labels for ending or advancing the session', async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    render(
      <TheoryFeedback
        {...createProps({ answer: createAnswer('completed', 8), canContinue: true, onContinue })}
      />
    );

    expect(screen.getByRole('button', { name: 'End Session' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Next Question' }));

    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('offers a same-topic restart and disables it while restart is active', async () => {
    const user = userEvent.setup();
    const onPracticeSameTopic = vi.fn();
    const { rerender } = render(
      <TheoryFeedback
        {...createProps({
          answer: createAnswer('completed', 8),
          canContinue: true,
          onPracticeSameTopic,
        })}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Practice Same Topic Again' }));
    expect(onPracticeSameTopic).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Next Question' })).toBeVisible();

    rerender(
      <TheoryFeedback
        {...createProps({
          answer: createAnswer('completed', 8),
          canContinue: true,
          isRestarting: true,
          onPracticeSameTopic,
        })}
      />
    );
    expect(screen.getByRole('button', { name: 'Starting again…' })).toBeDisabled();
  });

  it('shows failed evaluations as unscored with the server failure message', () => {
    render(<TheoryFeedback {...createProps({ answer: createAnswer('failed') })} />);

    expect(screen.getByText(/not scored/i)).toBeVisible();
    expect(screen.getByText('Evaluation service unavailable.')).toBeVisible();
    expect(screen.queryByText(/\/10/)).not.toBeInTheDocument();
  });

  it('allows retry after an evaluation read error and keeps continue unavailable', async () => {
    const user = userEvent.setup();
    const onRetryEvaluation = vi.fn();
    render(
      <TheoryFeedback
        {...createProps({
          evaluationError: 'Could not refresh evaluation.',
          onRetryEvaluation,
          canContinue: false,
        })}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Retry evaluation' }));
    expect(onRetryEvaluation).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Next Question' })).toBeDisabled();
  });
});
