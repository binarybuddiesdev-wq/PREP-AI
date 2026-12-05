import type { CodingLanguage } from './coding.types';

export interface ICodingLanguageOption {
  value: CodingLanguage;
  label: string;
  extension: string;
}

export const CODING_LANGUAGES: readonly ICodingLanguageOption[] = [
  { value: 'javascript', label: 'JavaScript', extension: 'js' },
  { value: 'typescript', label: 'TypeScript', extension: 'ts' },
  { value: 'python', label: 'Python', extension: 'py' },
];
