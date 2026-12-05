import { describe, expect, it, vi } from 'vitest';
import { runWithUserLock } from './payment-user-lock.js';

const setup = () => {
  const transaction = { $executeRaw: vi.fn() };
  const postgres = {
    withTenantContext: vi.fn(async (_u: string, op: (t: never) => unknown) =>
      op(transaction as never)
    ),
    withWorkerTenantContext: vi.fn(async (_u: string, _o: string, op: (t: never) => unknown) =>
      op(transaction as never)
    ),
  };
  return { transaction, postgres };
};

describe('runWithUserLock', () => {
  it('should lock the user inside a tenant transaction', async () => {
    const { transaction, postgres } = setup();
    const options = { timeout: 1 };

    const result = await runWithUserLock(
      postgres as never,
      { userId: 'user_1', transactionOptions: options },
      async () => 'done'
    );

    expect(result).toBe('done');
    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    expect(postgres.withTenantContext).toHaveBeenCalledWith(
      'user_1',
      expect.any(Function),
      options
    );
    expect(postgres.withWorkerTenantContext).not.toHaveBeenCalled();
  });

  it('should use the worker context when an operation id is given', async () => {
    const { transaction, postgres } = setup();

    await runWithUserLock(
      postgres as never,
      { userId: 'user_1', workerOperationId: 'op_1' },
      async () => undefined
    );

    expect(postgres.withWorkerTenantContext).toHaveBeenCalledWith(
      'user_1',
      'op_1',
      expect.any(Function)
    );
    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    expect(postgres.withTenantContext).not.toHaveBeenCalled();
  });
});
