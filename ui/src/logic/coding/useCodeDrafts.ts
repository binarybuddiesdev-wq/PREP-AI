import { useState } from 'react';

import type { CodingLanguage } from '@/core';
import { useSessionReader } from '../auth';

type TDrafts = Partial<Record<CodingLanguage, string>>;

const storageKey = (userId: string, problemId: string) =>
  `prepai:code-draft:${userId}:${problemId}`;

// Storage can be full, blocked or hold something else; a draft is never worth a crash.
const readDrafts = (key: string): TDrafts => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return {};
    return Object.fromEntries(
      Object.entries(stored).filter(([, code]) => typeof code === 'string')
    );
  } catch {
    return {};
  }
};

const writeDrafts = (key: string, drafts: TDrafts) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(drafts));
  } catch {
    // The editor keeps working; only surviving a reload is lost.
  }
};

/** The learner's unsent code per language, kept across reloads and separate per account. */
export const useCodeDrafts = (problemId: string) => {
  const { user } = useSessionReader();
  const key = storageKey(user?.id ?? 'anonymous', problemId);
  const [state, setState] = useState(() => ({ key, drafts: readDrafts(key) }));
  const drafts = state.key === key ? state.drafts : readDrafts(key);

  const setDraft = (language: CodingLanguage, code: string | undefined) => {
    const next: TDrafts = { ...drafts, [language]: code };
    writeDrafts(key, next);
    setState({ key, drafts: next });
  };

  return { drafts, setDraft };
};
