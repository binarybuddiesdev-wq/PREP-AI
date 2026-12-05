import type { Prisma } from '@/generated/postgresql-client/index.js';
import type { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { acquireUserAdvisoryLock } from '@/prisma/user-advisory-lock.js';

interface IUserLockScope {
  userId: string;
  workerOperationId?: string;
  transactionOptions?: { maxWait?: number; timeout?: number };
}

export function runWithUserLock<T>(
  postgres: Pick<PrismaPostgresqlService, 'withTenantContext' | 'withWorkerTenantContext'>,
  { userId, workerOperationId, transactionOptions }: IUserLockScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  const lockedOperation = async (transaction: Prisma.TransactionClient) => {
    await acquireUserAdvisoryLock(transaction, userId);
    return operation(transaction);
  };
  return workerOperationId
    ? postgres.withWorkerTenantContext(userId, workerOperationId, lockedOperation)
    : postgres.withTenantContext(userId, lockedOperation, transactionOptions);
}
