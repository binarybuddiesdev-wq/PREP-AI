import type { Prisma } from '../generated/postgresql-client/index.js';

export async function acquireUserAdvisoryLock(
  transaction: Pick<Prisma.TransactionClient, '$executeRaw'>,
  userId: string
): Promise<void> {
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
}
