import { ChevronDown } from 'lucide-react';

import type { CodingLanguage } from '@/core';
import { CODING_LANGUAGES } from '@/core';
import { cn } from '@/utils';
import type { ICodingLanguageSelectProps } from './CodingLanguageSelect.types';

export const CodingLanguageSelect = (props: ICodingLanguageSelectProps) => {
  const { language, className, onLanguageChange } = props;

  return (
    <label className="relative inline-flex shrink-0 items-center">
      <span className="sr-only">Programming language</span>
      <select
        aria-label="Programming language"
        value={language}
        onChange={(event) => onLanguageChange(event.currentTarget.value as CodingLanguage)}
        className={cn(
          'coding-language-select h-8 min-w-[132px] appearance-none rounded-md border border-[var(--border2)] bg-[var(--surface)] py-1 pl-2.5 pr-8 text-xs font-medium text-[var(--text)]',
          className
        )}
      >
        {CODING_LANGUAGES.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--dim)]"
      />
    </label>
  );
};
