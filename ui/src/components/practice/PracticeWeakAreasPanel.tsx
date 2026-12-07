import { BarChart3, RotateCw } from 'lucide-react';

import { PracticeDifficultyPicker } from './PracticeDifficultyPicker';
import type { IPracticeWeakAreasPanelProps } from './PracticeWeakAreasPanel.types';
import { RETRY_BUTTON_CLASS } from './practiceStyles';

const LOW_SCORE = 5;
const MID_SCORE = 6.5;

const getBarTone = (score: number) => {
  if (score < LOW_SCORE) return 'bg-[var(--red)]';
  return score < MID_SCORE ? 'bg-[var(--accent)]' : 'bg-[var(--blue)]';
};

const getTextTone = (score: number) => {
  if (score < LOW_SCORE) return 'text-[var(--red)]';
  return score < MID_SCORE ? 'text-[var(--accent)]' : 'text-[var(--info-strong)]';
};

export const PracticeWeakAreasPanel = (props: IPracticeWeakAreasPanelProps) => {
  const { weakAreas, difficulty, onDifficultyChange } = props;

  const renderAreas = () => {
    if (weakAreas.isLoading) {
      return (
        <p role="status" className="text-sm text-[var(--dim)]">
          Loading weak areas…
        </p>
      );
    }
    if (weakAreas.error) {
      return (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-[var(--danger-strong)]">{weakAreas.error}</p>
          <button type="button" className={RETRY_BUTTON_CLASS} onClick={weakAreas.onRetry}>
            <RotateCw aria-hidden="true" className="size-3.5" />
            Retry weak areas
          </button>
        </div>
      );
    }
    if (weakAreas.items.length === 0) {
      return (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--dim)]">
          Complete a few practice sessions to see weak areas here.
        </p>
      );
    }
    return (
      <ul className="flex flex-col gap-[0.65rem]">
        {weakAreas.items.map((area) => (
          <li key={area.topicId} className="flex items-center gap-3">
            <span className="min-w-[110px] truncate text-[0.825rem] font-medium text-[var(--text)]">
              {area.topicName}
            </span>
            <span
              role="progressbar"
              aria-label={`${area.topicName} average score`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(area.avgScore * 10)}
              className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]"
            >
              <span
                className={`block h-full rounded-full ${getBarTone(area.avgScore)}`}
                style={{ width: `${Math.max(0, Math.min(100, area.avgScore * 10))}%` }}
              />
            </span>
            <span
              className={`min-w-10 text-right text-[0.78rem] font-semibold tabular-nums ${getTextTone(area.avgScore)}`}
            >
              {Math.round(area.avgScore * 10)}%
            </span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="space-y-5">
      <div className="mb-5 flex items-start gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--blue-bg)] text-[var(--info-strong)]">
          <BarChart3 aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="text-[0.95rem] font-semibold text-[var(--text-h)]">
            AI will pick your weak topics
          </h2>
          <p className="mt-1 text-[0.85rem] leading-6 text-[var(--dim)]">
            Based on your session history, we&apos;ll focus on areas where you need the most
            improvement.
          </p>
        </div>
      </div>
      {renderAreas()}
      <p className="text-[0.8rem] text-[var(--faint)]">
        Topics below 70% score will be included in this session.
      </p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <span className="mr-0.5 text-[0.78rem] font-medium text-[var(--faint)]">Difficulty</span>
        <PracticeDifficultyPicker
          difficulty={difficulty}
          variant="pill"
          onChange={onDifficultyChange}
        />
      </div>
    </div>
  );
};
