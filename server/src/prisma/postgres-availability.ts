import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaClient as PostgresPrismaClient } from '../generated/postgresql-client/index.js';

export function requirePostgresClient(
  postgres: { client_: PostgresPrismaClient | undefined },
  unavailableMessage: string
): PostgresPrismaClient {
  const client = postgres.client_;
  if (!client) throw new ServiceUnavailableException(unavailableMessage);
  return client;
}
