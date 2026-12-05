import { useMemo } from 'react';
import { API_BASE_URL } from '@/core';
import { createApiClient, type ApiClient } from '@/service/api';
import { useAuthSession } from '@/service/auth';
import { useLocalTestMode } from '../localTestMode';

export const useApiClient = (): ApiClient => {
  const { getToken } = useAuthSession();
  const { isEnabled: localTestMode } = useLocalTestMode();

  return useMemo(
    () => createApiClient({ baseUrl: API_BASE_URL, getToken, localTestMode }),
    [getToken, localTestMode]
  );
};
