import { Provider } from 'react-redux';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocalTestMode } from '@/data';
import { store } from '@/data/store';
import { API_BASE_URL } from '@/core';
import { useApiClient } from './useApiClient';

const mocks = vi.hoisted(() => ({ createApiClient: vi.fn(), getToken: vi.fn() }));

vi.mock('@/service/api', () => ({ createApiClient: mocks.createApiClient }));
vi.mock('@/service/auth', () => ({ useAuthSession: () => ({ getToken: mocks.getToken }) }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <Provider store={store}>{children}</Provider>
);

describe('useApiClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.dispatch(setLocalTestMode(false));
    mocks.createApiClient.mockReturnValue({});
  });

  it('passes the Redux local test mode preference to the shared API client', () => {
    const { rerender } = renderHook(() => useApiClient(), { wrapper });

    expect(mocks.createApiClient).toHaveBeenLastCalledWith({
      baseUrl: API_BASE_URL,
      getToken: mocks.getToken,
      localTestMode: false,
    });

    act(() => store.dispatch(setLocalTestMode(true)));
    rerender();

    expect(mocks.createApiClient).toHaveBeenLastCalledWith({
      baseUrl: API_BASE_URL,
      getToken: mocks.getToken,
      localTestMode: true,
    });
  });
});
