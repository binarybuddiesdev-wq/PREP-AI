import { useQuery } from '@tanstack/react-query';

import { getTheoryAnswerEvaluation } from '@/service/api';
import { useApiClient } from '../api';
import { useSessionReader } from '../auth';
import { theoryKeys } from './theory.keys';
import { pollInterval } from '../polling';

export const useTheoryEvaluationReader = (sessionId: string, answerId: string) => {
  const api = useApiClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';

  return useQuery({
    queryKey: theoryKeys.evaluation(userId, sessionId, answerId),
    queryFn: async () => (await getTheoryAnswerEvaluation(api, sessionId, answerId)).data,
    enabled: isLoaded && isSignedIn && Boolean(userId) && Boolean(sessionId) && Boolean(answerId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return pollInterval(query, status === 'queued' || status === 'running');
    },
  });
};
