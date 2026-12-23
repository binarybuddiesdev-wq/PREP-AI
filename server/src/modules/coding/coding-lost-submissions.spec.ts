import { beforeEach, describe, expect, it, vi } from 'vitest';
import { failLostSubmissions, LOST_EXECUTION_AFTER_MS } from './coding-lost-submissions.js';

const lost = {
  id: 'execution_1',
  quotaKey: 'quota',
  quotaItemKey: 'item',
  quotaTtlSeconds: 60,
  quotaReservationToken: 'execution_1',
};

describe('failLostSubmissions', () => {
  const codingExecution = { findMany: vi.fn(), updateMany: vi.fn() };
  const postgres = {
    withTenantContext: (_userId: string, work: (transaction: never) => Promise<unknown>) =>
      work({ codingExecution } as never),
  };
  const run = () =>
    failLostSubmissions({ postgres: postgres as never, userId: 'user_1', problemId: 'p1' });

  beforeEach(() => {
    codingExecution.findMany.mockReset().mockResolvedValue([lost]);
    codingExecution.updateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  it('should fail a submission running too long and hand back its reservation', async () => {
    const startedBefore = Date.now() - LOST_EXECUTION_AFTER_MS;

    await expect(run()).resolves.toEqual([
      { quotaKey: 'quota', itemKey: 'item', ttlSeconds: 60, reservationToken: 'execution_1' },
    ]);

    const [{ where }] = codingExecution.findMany.mock.calls[0] as [
      { where: { userId: string; status: string; startedAt: { lt: Date } } },
    ];
    expect(where).toMatchObject({ userId: 'user_1', status: 'running' });
    expect(where.startedAt.lt.getTime()).toBeGreaterThanOrEqual(startedBefore);
    expect(codingExecution.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'execution_1', userId: 'user_1', status: 'running' } })
    );
  });

  it('should keep the reservation when the result arrived first', async () => {
    codingExecution.updateMany.mockResolvedValue({ count: 0 });

    await expect(run()).resolves.toEqual([]);
  });
});
