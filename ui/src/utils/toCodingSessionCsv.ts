import type { ICodingSession } from '@/core';

import { formatDuration } from './formatDuration';

const CSV_COLUMNS = [
  'Session date',
  'Session ID',
  'Problems attempted',
  'Problems solved',
  'Status',
  'Duration',
] as const;

const escapeCsvField = (value: string | number | null) => {
  const text = value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const toCodingSessionCsv = (sessions: readonly ICodingSession[]): string => {
  const rows: Array<Array<string | number | null>> = [
    [...CSV_COLUMNS],
    ...sessions.map((session) => [
      session.startedAt,
      session.id,
      session.problemsAttempted,
      session.problemsSolved,
      session.status,
      formatDuration(session.startedAt, session.completedAt),
    ]),
  ];

  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n');
};
