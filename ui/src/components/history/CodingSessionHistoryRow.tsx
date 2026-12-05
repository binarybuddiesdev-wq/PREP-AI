import { ChevronDown, ChevronRight } from 'lucide-react';

import { formatDate, formatDuration } from '@/utils';
import { CodingSubmissionDetail } from './CodingSubmissionDetail';
import type { ICodingSessionHistoryRowProps } from './CodingSessionHistoryRow.types';

export const CodingSessionHistoryRow = (props: ICodingSessionHistoryRowProps) => {
  const {
    session,
    problemTitles,
    isExpanded,
    detail,
    isDetailLoading,
    detailError,
    onToggle,
    onRetry,
  } = props;
  const detailsId = `coding-session-details-${session.id}`;
  const dateLabel = formatDate(session.startedAt);

  return (
    <>
      <tr className="border-b border-[var(--border)] transition-colors hover:bg-[var(--surface)]">
        <td className="px-4 py-[0.7rem] text-[0.825rem]">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={detailsId}
            aria-label={`${isExpanded ? 'Hide' : 'Show'} submissions for ${dateLabel}`}
            onClick={() => onToggle(session.id)}
            className="inline-flex min-h-6 items-center gap-2 rounded-md text-left text-[var(--text)] transition hover:text-[var(--accent-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            {isExpanded ? (
              <ChevronDown
                aria-hidden="true"
                className="size-4 shrink-0 text-[var(--accent-strong)]"
              />
            ) : (
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--dim)]" />
            )}
            <time dateTime={session.startedAt}>{dateLabel}</time>
          </button>
        </td>
        <td className="whitespace-nowrap px-4 py-[0.7rem] text-[0.825rem] tabular-nums text-[var(--text)]">
          {session.problemsAttempted}
        </td>
        <td className="whitespace-nowrap px-4 py-[0.7rem] text-[0.825rem] tabular-nums text-[var(--text)]">
          {session.problemsSolved}
        </td>
        <td className="whitespace-nowrap px-4 py-[0.7rem] text-[0.825rem] text-[var(--text)]">
          {formatDuration(session.startedAt, session.completedAt) ?? '—'}
        </td>
        <td className="whitespace-nowrap px-4 py-[0.7rem] text-[0.825rem] text-[var(--text)]">
          {session.status === 'completed' && session.completedAt ? 'Completed' : 'In progress'}
        </td>
      </tr>
      <tr id={detailsId} hidden={!isExpanded}>
        <td colSpan={5} className="border-b border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
          <div
            role="region"
            aria-label={`Coding submissions from ${dateLabel}`}
            className="space-y-3"
          >
            {isDetailLoading ? (
              <div
                role="status"
                aria-label="Loading saved coding submissions"
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4"
              >
                <span className="sr-only">Loading saved coding submissions…</span>
                <div
                  aria-hidden="true"
                  className="space-y-3 animate-pulse motion-reduce:animate-none"
                >
                  <div className="h-4 w-36 rounded bg-[var(--surface2)]" />
                  <div className="h-3 w-24 rounded bg-[var(--surface)]" />
                  <div className="h-20 rounded bg-[var(--surface)]" />
                </div>
              </div>
            ) : detailError ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-[var(--danger-strong)]">{detailError}</p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-9 rounded-lg border border-[var(--border2)] px-3 text-sm text-[var(--text)] transition hover:bg-[var(--surface2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  Retry coding session details
                </button>
              </div>
            ) : detail?.answers.length ? (
              detail.answers.map((answer) => (
                <CodingSubmissionDetail
                  key={answer.id}
                  answer={answer}
                  problemTitle={
                    problemTitles.get(answer.problemId) ?? `Problem ID: ${answer.problemId}`
                  }
                />
              ))
            ) : (
              <p className="text-sm text-[var(--dim)]">No saved submissions in this session.</p>
            )}
          </div>
        </td>
      </tr>
    </>
  );
};
