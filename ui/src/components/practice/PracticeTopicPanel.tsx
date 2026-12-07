import { RotateCw } from 'lucide-react';

import { PracticeDifficultyPicker } from './PracticeDifficultyPicker';
import type { IPracticeTopicPanelProps } from './PracticeTopicPanel.types';
import { RETRY_BUTTON_CLASS } from './practiceStyles';

const TOPIC_ACTIVE = 'border-[var(--accent)] bg-[var(--accent)] text-zinc-950';
const TOPIC_IDLE =
  'border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:border-[var(--border2)] hover:text-[var(--text)]';

export const PracticeTopicPanel = (props: IPracticeTopicPanelProps) => {
  const { topics, difficulty, onDifficultyChange } = props;

  const renderTopics = () => {
    if (topics.error) {
      return (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-[var(--danger-strong)]">{topics.error}</p>
          <button type="button" className={RETRY_BUTTON_CLASS} onClick={topics.onRetry}>
            <RotateCw aria-hidden="true" className="size-3.5" />
            Retry topics
          </button>
        </div>
      );
    }
    if (topics.items.length === 0 && !topics.isLoading) {
      return (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--dim)]">
          No practice topics are available yet.
        </p>
      );
    }
    return (
      <>
        <div role="group" aria-label="Topics" className="flex flex-wrap gap-1">
          {topics.items.map((topic) => (
            <button
              key={topic.id}
              type="button"
              aria-pressed={topic.id === topics.selectedId}
              disabled={topics.isLoading}
              onClick={() => topics.onSelect(topic.id)}
              className={`min-h-9 rounded-full border px-[0.9rem] text-[0.78rem] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-wait disabled:opacity-60 ${topic.id === topics.selectedId ? TOPIC_ACTIVE : TOPIC_IDLE}`}
            >
              {topic.name}
            </button>
          ))}
        </div>
        {topics.isLoading && (
          <p role="status" className="mt-2 text-xs text-[var(--dim)]">
            Loading topics…
          </p>
        )}
      </>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <span className="mr-0.5 text-[0.78rem] font-medium text-[var(--faint)]">Topics</span>
        {renderTopics()}
      </div>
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
