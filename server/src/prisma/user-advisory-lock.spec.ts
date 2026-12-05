import { describe, expect, it, vi } from 'vitest';
import { acquireUserAdvisoryLock } from './user-advisory-lock.js';

describe('acquireUserAdvisoryLock', () => {
  it('should lock on the hashed user id inside the transaction', async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);

    await acquireUserAdvisoryLock({ $executeRaw: executeRaw } as never, 'user-1');

    expect(executeRaw).toHaveBeenCalledOnce();
    const [strings, userId] = executeRaw.mock.calls[0] as [TemplateStringsArray, string];
    expect(strings.join('?')).toContain('pg_advisory_xact_lock(hashtextextended(?, 0))');
    expect(userId).toBe('user-1');
  });
});
