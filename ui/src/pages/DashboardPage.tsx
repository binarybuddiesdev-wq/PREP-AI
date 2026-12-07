import type { UseQueryResult } from '@tanstack/react-query';
import { Navigate, useNavigate } from 'react-router';

import {
  DashboardOverview,
  DashboardPracticeCoding,
  type IDashboardPanelStatus,
} from '@/components/dashboard';
import { LoadingScreen, QueryErrorState } from '@/components/layout';
import { historySessionDetailPath, ROUTES } from '@/core';
import {
  getHttpStatus,
  useDashboardDataReader,
  useSessionReader,
  useSettingsReader,
  useUserReader,
} from '@/logic';

const toPanelStatus = <TData,>(query: UseQueryResult<TData, Error>): IDashboardPanelStatus => ({
  isPending: query.isPending,
  isError: query.isError,
  isFetching: query.isFetching,
  error: query.error,
  onRetry: () => void query.refetch(),
});

const profileErrorDescription = (status: number | undefined, message: string): string => {
  if (status === 503) return message;
  if (status === 500) {
    return 'The server returned an internal error while loading your profile. Try again shortly.';
  }
  return 'Your dashboard is available, but profile details could not be loaded. Check the API connection and try again.';
};

const profileErrorDetails = (status: number | undefined, error: Error): string => {
  if (!status) return `Network error: ${error.message}`;
  return status === 503 ? `HTTP ${status}` : `HTTP ${status}: ${error.message}`;
};

export const DashboardPage = () => {
  const navigate = useNavigate();
  const { isLoaded, user } = useSessionReader();
  // Fetching the profile is what syncs the Clerk user into the backend on first sign-in.
  const userQuery = useUserReader();
  const settingsQuery = useSettingsReader();
  const dashboard = useDashboardDataReader(
    settingsQuery.data,
    !userQuery.isPending && !userQuery.isError && !userQuery.data?.isNewUser
  );
  const profileErrorStatus = userQuery.error ? getHttpStatus(userQuery.error) : undefined;

  if (!isLoaded || userQuery.isPending) {
    return <LoadingScreen label="Loading your dashboard..." layout="embedded" />;
  }

  if (!userQuery.isError && userQuery.data?.isNewUser) {
    return <Navigate to={ROUTES.onboarding} replace />;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      {userQuery.isError ? (
        <>
          <DashboardPracticeCoding
            practiceTopics={dashboard.practiceTopics}
            practiceTopicsStatus={toPanelStatus(dashboard.practiceTopicsQuery)}
            codingProblems={dashboard.codingProblems}
            codingProblemsStatus={toPanelStatus(dashboard.codingProblemsQuery)}
          />
          <main className="mx-auto w-full max-w-3xl">
            <QueryErrorState
              title="Couldn't load your profile"
              description={profileErrorDescription(profileErrorStatus, userQuery.error.message)}
              details={profileErrorDetails(profileErrorStatus, userQuery.error)}
              onRetry={() => void userQuery.refetch()}
              isRetrying={userQuery.isFetching}
            />
          </main>
        </>
      ) : (
        <DashboardOverview
          name={user?.firstName || user?.email || ''}
          summary={dashboard.summary}
          practiceTopics={dashboard.practiceTopics}
          codingProblems={dashboard.codingProblems}
          theoryStatus={toPanelStatus(dashboard.theorySessionsQuery)}
          codingStatus={toPanelStatus(dashboard.codingSessionsQuery)}
          codingProblemsStatus={toPanelStatus(dashboard.codingProblemsQuery)}
          scoreTrendStatus={toPanelStatus(dashboard.scoreTrendQuery)}
          weakAreasStatus={toPanelStatus(dashboard.weakAreasQuery)}
          practiceTopicsStatus={toPanelStatus(dashboard.practiceTopicsQuery)}
          settingsStatus={toPanelStatus(settingsQuery)}
          onOpenSession={(sessionId) => navigate(historySessionDetailPath(sessionId))}
        />
      )}
    </div>
  );
};
