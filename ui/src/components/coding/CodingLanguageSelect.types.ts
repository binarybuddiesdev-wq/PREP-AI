import type { CodingLanguage } from '@/core';

export interface ICodingLanguageSelectProps {
  language: CodingLanguage;
  className?: string;
  onLanguageChange: (language: CodingLanguage) => void;
}
