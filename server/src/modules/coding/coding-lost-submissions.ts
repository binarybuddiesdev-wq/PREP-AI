import type { PrismaPostgresqlService } from '@/prisma/prisma.service.js';

// Far beyond the execution time limit and its retries. Matches when the UI offers "again".
export const LOST_EXECUTION_AFTER_MS = 120_000;

interface ILostSubmission {
  quotaKey: string;
  itemKey: string;
  ttlSeconds: number;
  reservationToken: string;
}

/**
 * Fail submissions of a problem whose runner never reported back, and return the solve
 * reservations they still hold. A late result is refused once the row is failed.
 */
export async function failLostSubmissions(input: {
  postgres: Pick<PrismaPostgresqlService, 'withTenantContext'>;
  userId: string;
  problemId: string;
}): Promise<ILostSubmission[]> {
  const { postgres, userId, problemId } = input;
  return postgres.withTenantContext(userId, async (transaction) => {
    const stale = await transaction.codingExecution.findMany({
      where: {
        userId,
        problemId,
        operation: 'submit',
        status: 'running',
        startedAt: { lt: new Date(Date.now() - LOST_EXECUTION_AFTER_MS) },
      },
    });
    const released: ILostSubmission[] = [];
    for (const execution of stale) {
      const { count } = await transaction.codingExecution.updateMany({
        where: { id: execution.id, userId, status: 'running' },
        data: {
          status: 'failed',
          failureMessage: 'The code runner stopped before returning a result',
          completedAt: new Date(),
        },
      });
      const { quotaKey, quotaItemKey, quotaTtlSeconds, quotaReservationToken } = execution;
      if (count === 1 && quotaKey && quotaItemKey && quotaTtlSeconds && quotaReservationToken) {
        released.push({
          quotaKey,
          itemKey: quotaItemKey,
          ttlSeconds: quotaTtlSeconds,
          reservationToken: quotaReservationToken,
        });
      }
    }
    return released;
  });
}
