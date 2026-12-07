import type { TheoryDifficulty } from '@/core';
import type { IPracticeDifficultyPickerProps } from './PracticeDifficultyPicker.types';

const DIFFICULTIES: TheoryDifficulty[] = ['Junior', 'Mid', 'Senior'];

const PILL_BASE =
  'min-h-9 rounded-full border px-[0.9rem] text-[0.78rem] font-medium transition focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const PILL_ACTIVE = 'border-[var(--accent)] bg-[var(--accent)] text-zinc-950';
const PILL_IDLE =
  'border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:border-[var(--border2)] hover:text-[var(--text)]';

const COMPACT_BASE =
  'min-h-9 rounded-lg border px-3 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const COMPACT_ACTIVE =
  'border-[var(--accent-border)] bg-[var(--accent-bg)] text-[var(--accent-strong)]';
const COMPACT_IDLE =
  'border-[var(--border2)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]';

export const PracticeDifficultyPicker = (props: IPracticeDifficultyPickerProps) => {
  const { difficulty, variant, onChange } = props;
  const isPill = variant === 'pill';
  const base = isPill ? PILL_BASE : COMPACT_BASE;
  const active = isPill ? PILL_ACTIVE : COMPACT_ACTIVE;
  const idle = isPill ? PILL_IDLE : COMPACT_IDLE;

  return (
    <div
      role="group"
      aria-label="Difficulty"
      className={isPill ? 'flex flex-wrap gap-1' : 'flex gap-2'}
    >
      {DIFFICULTIES.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={difficulty === option}
          onClick={() => onChange(option)}
          className={`${base} ${difficulty === option ? active : idle}`}
        >
          {option}
        </button>
      ))}
    </div>
  );
};
