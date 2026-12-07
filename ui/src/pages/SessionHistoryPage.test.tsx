import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ICodingProblemSummary,
  ICodingSession,
  ICodingSessionDetail,
  ICodingSessionHistory,
  ITheorySession,
  ITheorySessionHistory,
} from '@/core';
import { fakeApi } from '@/test/fakeApi';
import { renderWithProviders } from '@/test/renderWithProviders';
import { SessionHistoryPage } from './SessionHistoryPage';

// The page, its Reader hooks, TanStack Query and service/api all run for real; only the
// network is faked. See src/test/fakeApi.ts.
vi.mock('@/logic/api/useApiClient', async () =>
  (await import('@/test/fakeApi')).fakeApiClientModule()
);
vi.mock('@/logic/auth/useSessionReader', async () =>
  (await import('@/test/fakeApi')).fakeSessionReaderModule()
);

const history: ITheorySessionHistory = {
  sessions: [],
  total: 0,
  page: 1,
  limit: 10,
};

const session: ITheorySession = {
  id: 'session-1',
  topicId: 'topic-react',
  mode: 'topic',
  difficulty: 'Mid',
  totalQuestions: 10,
  questionsAnswered: 1,
  avgScore: 7,
  status: 'completed',
  startedAt: '2026-11-01T10:00:00.000Z',
  completedAt: '2026-11-01T10:15:00.000Z',
  createdAt: '2026-11-01T10:00:00.000Z',
};
const codingHistory: ICodingSessionHistory = {
  sessions: [],
  total: 0,
  page: 1,
  limit: 20,
};
const codingSession: ICodingSession = {
  id: 'coding-session-1',
  problemIds: ['problem-one'],
  problemsAttempted: 2,
  problemsSolved: 1,
  status: 'completed',
  startedAt: '2026-11-01T10:00:00.000Z',
  completedAt: '2026-11-01T10:12:00.000Z',
  createdAt: '2026-11-01T10:00:00.000Z',
};
const codingSessionDetail: ICodingSessionDetail = {
  ...codingSession,
  userId: 'user-one',
  answers: [
    {
      id: 'answer-one',
      executionId: 'execution-one',
      sessionId: codingSession.id,
      userId: 'user-one',
      problemId: 'problem-one',
      language: 'javascript',
      code: 'return 42;',
      status: 'accepted',
      testCasesPassed: 3,
      testCasesTotal: 3,
      runtime: 5,
      memoryUsage: 8,
      createdAt: '2026-11-01T10:10:00.000Z',
      aiReviewStatus: 'not_requested',
      aiReviewJson: null,
      aiReviewFailureMessage: null,
    },
  ],
};
const codingProblem: ICodingProblemSummary = {
  id: 'problem-one',
  title: 'Two Sum',
  slug: 'two-sum',
  description: 'Find two values that add to the target.',
  difficulty: 'Easy',
  topic: 'Arrays',
  isSolved: true,
};

const renderPage = () =>
  renderWithProviders(
    <Routes>
      <Route path="/history" element={<SessionHistoryPage />} />
      <Route path="/practice" element={<h1>Practice setup</h1>} />
      <Route path="/coding" element={<h1>Coding practice</h1>} />
    </Routes>,
    ['/history']
  );

const stubPracticeHistory = (overrides: Partial<ITheorySessionHistory> = {}) =>
  fakeApi.get('theory/sessions', ({ query }) => ({
    ...history,
    page: Number(query.page),
    ...overrides,
  }));
const stubCodingHistory = (overrides: Partial<ICodingSessionHistory> = {}) =>
  fakeApi.get('coding/sessions', ({ query }) => ({
    ...codingHistory,
    page: Number(query.page),
    ...overrides,
  }));
const pagesRequested = (path: string) =>
  fakeApi.callsTo('GET', path).map((call) => Number(call.query.page));

describe('SessionHistoryPage', () => {
  beforeEach(() => {
    fakeApi.reset();
    stubPracticeHistory();
    stubCodingHistory();
    fakeApi.get('coding/problems', [codingProblem]);
  });

  it('reads the first page and opens practice from the empty state', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole('heading', { name: 'Session History' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Session History' })).toHaveClass(
      'text-[1.35rem]',
      'font-bold'
    );
    expect(
      screen.queryByText('Review your practice sessions, coding attempts, and saved feedback.')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Practice' })).toHaveClass('bg-[var(--accent-bg)]');
    expect(screen.getByRole('tab', { name: 'Coding' })).toHaveClass('text-[var(--dim)]');
    expect(await screen.findByRole('heading', { name: 'No sessions yet' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Start Practicing' }));

    expect(await screen.findByRole('heading', { name: 'Practice setup' })).toBeVisible();
    expect(fakeApi.callsTo('GET', 'theory/sessions')[0]?.query).toEqual({ page: '1', limit: '20' });
  });

  it('loads the next server page when the learner advances pagination', async () => {
    const user = userEvent.setup();
    stubPracticeHistory({ sessions: [session], total: 25 });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Next page' }));

    await waitFor(() => expect(pagesRequested('theory/sessions')).toContain(2));
    expect(fakeApi.callsTo('GET', 'theory/sessions').at(-1)?.query.limit).toBe('20');
  });

  it('loads and collapses one session detail at a time', async () => {
    const user = userEvent.setup();
    stubPracticeHistory({ sessions: [session], total: 1 });
    fakeApi.get('theory/session/:id', { ...session, answers: [] });
    renderPage();

    await user.click(await screen.findByRole('button', { name: /show details/i }));
    expect(screen.getByRole('button', { name: /hide details/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await waitFor(() => expect(fakeApi.callsTo('GET', 'theory/session/:id')).toHaveLength(1));
    expect(fakeApi.callsTo('GET', 'theory/session/:id')[0]?.params.id).toBe(session.id);

    await user.click(screen.getByRole('button', { name: /hide details/i }));
    expect(screen.getByRole('button', { name: /show details/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('shows the history error and retries the history query', async () => {
    const user = userEvent.setup();
    fakeApi.get('theory/sessions', () => fakeApi.fail(503, 'History API unavailable.'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load your practice session history because the service is temporarily unavailable."
    );
    stubPracticeHistory({ sessions: [session], total: 1 });
    await user.click(screen.getByRole('button', { name: 'Retry history' }));

    expect(await screen.findByRole('button', { name: /show details/i })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows actionable guidance when the history API returns an internal error', async () => {
    fakeApi.get('theory/sessions', () => fakeApi.fail(500, 'Internal server error'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      "Couldn't load your practice session history because the server encountered a problem (HTTP 500). Please try again. If it continues, contact support."
    );
    expect(alert).not.toHaveTextContent('Internal server error');
  });

  it('loads real coding sessions only after selecting the Coding tab', async () => {
    const user = userEvent.setup();
    stubCodingHistory({ sessions: [codingSession], total: 1 });
    renderPage();

    await screen.findByRole('heading', { name: 'No sessions yet' });
    expect(fakeApi.callsTo('GET', 'coding/sessions')).toHaveLength(0);
    await user.click(screen.getByRole('tab', { name: 'Coding' }));

    expect(await screen.findByRole('table', { name: 'Coding session history' })).toBeVisible();
    expect(fakeApi.callsTo('GET', 'coding/sessions')[0]?.query).toEqual({ page: '1', limit: '20' });
    expect(screen.getByText('2')).toBeVisible();
    expect(screen.getByText('1')).toBeVisible();
  });

  it('moves between history tabs with the arrow keys', async () => {
    const user = userEvent.setup();
    renderPage();
    const practiceTab = screen.getByRole('tab', { name: 'Practice' });
    const codingTab = screen.getByRole('tab', { name: 'Coding' });

    practiceTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(codingTab).toHaveAttribute('aria-selected', 'true');
    expect(codingTab).toHaveFocus();
    await user.keyboard('{ArrowLeft}');

    expect(practiceTab).toHaveAttribute('aria-selected', 'true');
    expect(practiceTab).toHaveFocus();
  });

  it('shows a retryable coding history error after selecting the Coding tab', async () => {
    const user = userEvent.setup();
    fakeApi.get('coding/sessions', () => fakeApi.fail(503, 'Coding history API unavailable.'));
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Coding' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load your coding session history because the service is temporarily unavailable."
    );
    stubCodingHistory({ sessions: [codingSession], total: 1 });
    await user.click(screen.getByRole('button', { name: 'Retry coding history' }));

    expect(await screen.findByRole('table', { name: 'Coding session history' })).toBeVisible();
  });

  it('navigates into coding practice from the coding history empty state', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('tab', { name: 'Coding' }));
    expect(await screen.findByRole('heading', { name: 'No coding sessions yet' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Start coding practice' }));

    expect(await screen.findByRole('heading', { name: 'Coding practice' })).toBeVisible();
  });

  it('loads real coding submissions and resolves their problem title when a row expands', async () => {
    const user = userEvent.setup();
    stubCodingHistory({ sessions: [codingSession], total: 1 });
    fakeApi.get('coding/session/:id', codingSessionDetail);
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Coding' }));
    await user.click(await screen.findByRole('button', { name: /show submissions/i }));

    expect(await screen.findByRole('heading', { name: 'Two Sum' })).toBeVisible();
    expect(screen.getByText('return 42;')).toBeVisible();
    expect(fakeApi.callsTo('GET', 'coding/session/:id')[0]?.params.id).toBe(codingSession.id);
  });

  it('explains catalogue failures and lets the learner retry problem-title loading', async () => {
    const user = userEvent.setup();
    stubCodingHistory({ sessions: [codingSession], total: 1 });
    fakeApi.get('coding/session/:id', codingSessionDetail);
    fakeApi.get('coding/problems', () => fakeApi.fail(503, 'Coding catalogue unavailable.'));
    renderPage();

    await user.click(screen.getByRole('tab', { name: 'Coding' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Problem titles could not be loaded. Showing problem IDs instead.'
    );
    await user.click(screen.getByRole('button', { name: /show submissions/i }));
    expect(await screen.findByRole('heading', { name: 'Problem ID: problem-one' })).toBeVisible();

    fakeApi.get('coding/problems', [codingProblem]);
    await user.click(screen.getByRole('button', { name: 'Retry problem titles' }));

    expect(await screen.findByRole('heading', { name: 'Two Sum' })).toBeVisible();
  });

  it('keeps independent pagination positions when switching history tabs', async () => {
    const user = userEvent.setup();
    stubPracticeHistory({ sessions: [session], total: 25 });
    stubCodingHistory({ sessions: [codingSession], total: 45 });
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    await user.click(screen.getByRole('tab', { name: 'Coding' }));
    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(pagesRequested('coding/sessions')).toContain(2));

    await user.click(screen.getByRole('tab', { name: 'Practice' }));
    expect(await screen.findByRole('button', { name: /show details/i })).toBeVisible();
    expect(pagesRequested('theory/sessions').at(-1)).toBe(2);
  });
});
