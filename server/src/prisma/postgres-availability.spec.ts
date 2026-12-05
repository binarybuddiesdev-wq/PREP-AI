import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '../generated/postgresql-client/index.js';
import { requirePostgresClient } from './postgres-availability.js';

describe('requirePostgresClient', () => {
  it('should return the client when PostgreSQL is connected', () => {
    const client = {} as PrismaClient;

    expect(requirePostgresClient({ client_: client }, 'unavailable')).toBe(client);
  });

  it('should throw ServiceUnavailableException with the supplied message when no client exists', () => {
    expect(() => requirePostgresClient({ client_: undefined }, 'Theory unavailable')).toThrow(
      new ServiceUnavailableException('Theory unavailable')
    );
  });
});
