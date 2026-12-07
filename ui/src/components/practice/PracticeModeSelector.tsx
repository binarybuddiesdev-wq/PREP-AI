import { BarChart3, FileText, Zap } from 'lucide-react';

import type { IPracticeModeSelectorProps } from './PracticeModeSelector.types';
import type { PracticeMode } from './PracticeSetup.types';

export const PRACTICE_MODES: Array<{
  value: PracticeMode;
  label: string;
  description: string;
  icon: typeof Zap;
}> = [
  {
    value: 'topic',
    label: 'Topic Practice',
    description: 'Pick topics you want to focus on and start practicing.',
    icon: Zap,
  },
  {
    value: 'weak',
    label: 'Weak Areas',
    description: 'AI picks topics where you scored lowest and helps you improve.',
    icon: BarChart3,
  },
  {
    value: 'pdf',
    label: 'PDF Study',
    description: 'Get quizzed on content from your uploaded PDF documents.',
    icon: FileText,
  },
];

const MODE_ICON_TONES: Record<PracticeMode, string> = {
  topic: 'bg-[var(--accent-bg)] text-[var(--accent-strong)]',
  weak: 'bg-[var(--blue-bg)] text-[var(--info-strong)]',
  pdf: 'bg-[var(--red-bg)] text-[var(--danger-strong)]',
};

export const PracticeModeSelector = (props: IPracticeModeSelectorProps) => {
  const { mode, onModeChange } = props;

  return (
    <section aria-label="Practice mode" className="grid grid-cols-1 gap-4 min-[1025px]:grid-cols-3">
      {PRACTICE_MODES.map(({ value, label, description, icon: Icon }) => {
        const isSelected = value === mode;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={isSelected}
            onClick={() => onModeChange(value)}
            className={`rounded-[14px] border p-6 text-center transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_30px_rgba(0,0,0,0.15)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
              isSelected
                ? 'border-[var(--accent)] bg-[rgba(245,158,11,0.04)] shadow-[0_0_0_1px_var(--accent)]'
                : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--border2)]'
            }`}
          >
            <span
              className={`mx-auto mb-3 flex size-12 items-center justify-center rounded-xl text-[1.3rem] ${MODE_ICON_TONES[value]}`}
            >
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <span className="mb-[0.35rem] block text-[0.95rem] font-semibold text-[var(--text-h)]">
              {label}
            </span>
            <span className="block text-[0.8rem] leading-[1.5] text-[var(--dim)]">
              {description}
            </span>
          </button>
        );
      })}
    </section>
  );
};
