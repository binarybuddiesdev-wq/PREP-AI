import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getCodingExecution } from '@/service/api';
import { useApiClient } from '../api';
import { useSessionReader } from '../auth';
import { dashboardKeys } from '../dashboard';
import { useLocalTestMode } from '../localTestMode';
import { codingKeys } from './coding.keys';
import { pollInterval } from '../polling';

export const useCodingExecutionReader = (sessionId: string, executionId: string) => {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';
  const { isEnabled: localTestMode } = useLocalTestMode();
  const executionQuery = useQuery({
    queryKey: codingKeys.execution(userId, sessionId, executionId),
    queryFn: async () => (await getCodingExecution(api, sessionId, executionId)).data,
    enabled:
      isLoaded && isSignedIn && Boolean(userId) && Boolean(sessionId) && Boolean(executionId),
    refetchInterval: (query) => {
      const executionStatus = query.state.data?.status;
      const reviewStatus = query.state.data?.answer?.aiReviewStatus;
      const isExecutionActive = executionStatus === 'queued' || executionStatus === 'running';
      const isReviewActive = reviewStatus === 'queued' || reviewStatus === 'running';
      return pollInterval(query, isExecutionActive || isReviewActive);
    },
    refetchIntervalInBackground: true,
  });
  const execution = executionQuery.data;

  useEffect(() => {
    if (
      execution?.operation !== 'submit' ||
      (execution.status !== 'completed' && execution.status !== 'failed')
    ) {
      return;
    }

    void Promise.all([
      queryClient.invalidateQueries({ queryKey: codingKeys.problems(userId) }),
      queryClient.invalidateQueries({ queryKey: codingKeys.stats(userId, localTestMode) }),
      queryClient.invalidateQueries({ queryKey: codingKeys.sessionHistories(userId) }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.codingHistory(userId) }),
    ]);
  }, [execution?.operation, execution?.status, localTestMode, queryClient, userId]);

  return executionQuery;
};
