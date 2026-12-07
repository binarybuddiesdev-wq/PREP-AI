import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useTheorySessionHistoryReader } from '@/logic';
import { getTheoryStats, getHttpStatus } from '@/service/api';
import { fakeApi } from './fakeApi';

vi.mock('@/logic/api/useApiClient', async () => (await import('./fakeApi')).fakeApiClientModule());
vi.mock('@/logic/auth/useSessionReader', async () =>
  (await import('./fakeApi')).fakeSessionReaderModule()
);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('fakeApi', () => {
  beforeEach(() => fakeApi.reset());

  it('serves a stubbed route inside the standard envelope and records the call', async () => {
    fakeApi.get('theory/stats', { dailySessions: { used: 1, limit: 3 } });

    const envelope = await getTheoryStats(fakeApi.client);

    expect(envelope).toMatchObject({ success: true, data: { dailySessions: { used: 1 } } });
    expect(fakeApi.callsTo('GET', 'theory/stats')).toHaveLength(1);
    expect(fakeApi.calls[0]?.headers.get('Authorization')).toBe('Bearer fake-token');
  });

  it('turns fail() into an HTTP error carrying the server message', async () => {
    fakeApi.get('theory/stats', () => fakeApi.fail(429, 'Slow down'));

    const error = await getTheoryStats(fakeApi.client).catch((caught: unknown) => caught);

    expect(getHttpStatus(error)).toBe(429);
    expect(error).toMatchObject({ message: 'Slow down' });
  });

  it('answers an unstubbed route with a 501 that names it', async () => {
    const error = await getTheoryStats(fakeApi.client).catch((caught: unknown) => caught);

    expect(getHttpStatus(error)).toBe(501);
    expect(error).toMatchObject({ message: 'Fake API has no stub for GET theory/stats' });
  });

  it('runs the real Reader hook against the fake, passing query parameters through', async () => {
    fakeApi.get('theory/sessions', ({ query }) => ({
      sessions: [],
      total: 0,
      page: Number(query.page),
      limit: Number(query.limit),
    }));

    const { result } = renderHook(() => useTheorySessionHistoryReader({ page: 3, limit: 10 }), {
      wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ sessions: [], total: 0, page: 3, limit: 10 });
  });
});
