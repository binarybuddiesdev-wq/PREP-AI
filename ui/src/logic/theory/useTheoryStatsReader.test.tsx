import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getTheoryStats } from '@/service/api';
import { useTheoryStatsReader } from './useTheoryStatsReader';

const state = vi.hoisted(() => ({ localTestMode: false }));

vi.mock('@/service/api', () => ({ getTheoryStats: vi.fn() }));
vi.mock('../api', () => ({ useApiClient: () => ({}) }));
vi.mock('../auth', () => ({
  useSessionReader: () => ({ isLoaded: true, isSignedIn: true, user: { id: 'user-one' } }),
}));
vi.mock('../localTestMode', () => ({
  useLocalTestMode: () => ({ isEnabled: state.localTestMode }),
}));

const normalStats = {
  dailySessions: { used: 1, limit: 3 },
  questionsPerSession: 10,
  localTestMode: { available: true, active: false, maxQuestionsPerSession: 100 },
};
const localStats = {
  dailySessions: { used: 4, limit: 1000 },
  questionsPerSession: 100,
  localTestMode: { available: true, active: true, maxQuestionsPerSession: 100 },
};
const wrapper =
  (queryClient: QueryClient) =>
  ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

describe('useTheoryStatsReader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.localTestMode = false;
  });

  it('keeps test mode availability visible while the selected mode stats load', async () => {
    vi.mocked(getTheoryStats).mockResolvedValueOnce({
      success: true,
      message: 'ok',
      data: normalStats,
    });
    let resolveLocalStats!: (value: {
      success: true;
      message: string;
      data: typeof localStats;
    }) => void;
    vi.mocked(getTheoryStats).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveLocalStats = resolve;
      })
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result, rerender } = renderHook(() => useTheoryStatsReader(), {
      wrapper: wrapper(queryClient),
    });

    await waitFor(() => expect(result.current.data).toEqual(normalStats));
    state.localTestMode = true;
    rerender();

    expect(result.current.data).toEqual(normalStats);
    expect(result.current.isPlaceholderData).toBe(true);

    await act(async () => {
      resolveLocalStats({ success: true, message: 'ok', data: localStats });
    });
    await waitFor(() => expect(result.current.data).toEqual(localStats));
  });
});
