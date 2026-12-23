import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCodeDrafts } from './useCodeDrafts';

const session = vi.hoisted(() => ({ userId: 'user_a' }));

vi.mock('../auth', () => ({
  useSessionReader: () => ({ user: { id: session.userId } }),
}));

describe('useCodeDrafts', () => {
  beforeEach(() => {
    window.localStorage.clear();
    session.userId = 'user_a';
  });

  const open = () => renderHook(() => useCodeDrafts('problem_1'));

  it('should restore the code after the screen is opened again', () => {
    const first = open();
    act(() => first.result.current.setDraft('python', 'print(1)'));
    first.unmount();

    expect(open().result.current.drafts.python).toBe('print(1)');
  });

  it('should forget a draft that was reset', () => {
    const { result } = open();
    act(() => result.current.setDraft('python', 'print(1)'));
    act(() => result.current.setDraft('python', undefined));

    expect(open().result.current.drafts.python).toBeUndefined();
  });

  it('should not show one account the draft of another', () => {
    const first = open();
    act(() => first.result.current.setDraft('python', 'secret'));
    session.userId = 'user_b';

    expect(open().result.current.drafts.python).toBeUndefined();
  });

  it('should ignore stored text it cannot read', () => {
    window.localStorage.setItem('prepai:code-draft:user_a:problem_1', '{broken');

    expect(open().result.current.drafts).toEqual({});
  });

  it('should ignore a stored value that is not code', () => {
    window.localStorage.setItem(
      'prepai:code-draft:user_a:problem_1',
      JSON.stringify({ javascript: 5, python: 'print(1)' })
    );

    expect(open().result.current.drafts).toEqual({ python: 'print(1)' });
  });
});
