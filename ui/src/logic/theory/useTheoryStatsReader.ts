import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { ITheoryStats } from '@/core';
import { getTheoryStats } from '@/service/api';

import { useApiClient } from '../api';
import { useSessionReader } from '../auth';
import { theoryKeys } from './theory.keys';
import { useLocalTestMode } from '../localTestMode';

export const useTheoryStatsReader = (enabled = true): UseQueryResult<ITheoryStats, Error> => {
  const api = useApiClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';
  const { isEnabled: localTestMode } = useLocalTestMode();

  return useQuery<ITheoryStats, Error>({
    queryKey: theoryKeys.stats(userId, localTestMode),
    queryFn: async () => (await getTheoryStats(api)).data,
    enabled: enabled && isLoaded && isSignedIn && Boolean(userId),
    placeholderData: keepPreviousData,
    retry: false,
  });
};
