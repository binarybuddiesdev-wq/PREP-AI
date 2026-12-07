import { ServiceUnavailableException } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import { CODING_DATABASE_UNAVAILABLE } from '@/common/constants/api.constants.js';
import type { PrismaPostgresqlService } from '@/prisma/prisma.service.js';
import { requirePostgresClient } from '@/prisma/postgres-availability.js';
import type { PrismaClient as PostgresPrismaClient } from '../../generated/postgresql-client/index.js';

/** The PostgreSQL client, or a 503 when the coding database is not available. */
export const requireCodingDatabase = (postgres: PrismaPostgresqlService): PostgresPrismaClient =>
  requirePostgresClient(postgres, CODING_DATABASE_UNAVAILABLE);

/** Logs a failed coding query and maps it to the 503 clients receive. */
export const toCodingDatabaseError = (logger: PinoLogger, error: unknown) => {
  logger.error({ err: error }, 'Coding PostgreSQL operation failed');
  return new ServiceUnavailableException(CODING_DATABASE_UNAVAILABLE, { cause: error });
};
