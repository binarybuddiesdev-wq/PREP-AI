import { useQuery } from '@tanstack/react-query';

import type { IPaginationRequest } from '@/core';
import { getCodingSessionDetail, getCodingSessionHistory } from '@/service/api';
import { useApiClient } from '../api';
import { useSessionReader } from '../auth';
import { codingKeys } from './coding.keys';
import { pollInterval } from '../polling';

export const useCodingSessionHistoryReader = (
  pagination: IPaginationRequest,
  shouldFetch = true
) => {
  const api = useApiClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';

  return useQuery({
    queryKey: codingKeys.sessionHistory(userId, pagination.page, pagination.limit),
    queryFn: async () => (await getCodingSessionHistory(api, pagination)).data,
    enabled: isLoaded && isSignedIn && Boolean(userId) && shouldFetch,
  });
};

export const useCodingSessionDetailReader = (sessionId: string) => {
  const api = useApiClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';

  return useQuery({
    queryKey: codingKeys.sessionDetail(userId, sessionId),
    queryFn: async () => (await getCodingSessionDetail(api, sessionId)).data,
    enabled: isLoaded && isSignedIn && Boolean(userId) && Boolean(sessionId.trim()),
    refetchInterval: (query) => {
      const pending = (query.state.data?.answers ?? []).filter(
        (answer) => answer.aiReviewStatus === 'queued' || answer.aiReviewStatus === 'running'
      );
      return pollInterval(query, pending.length > 0, pending.map(({ id }) => id).join());
    },
  });
};
