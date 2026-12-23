import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import { registerFastifyPlugins } from './fastify.config.js';

describe('registerFastifyPlugins', () => {
  it('records exceeded limits by bounded auth/general route class', async () => {
    const app = {
      register: vi.fn().mockResolvedValue(undefined),
    } as unknown as NestFastifyApplication;
    const metrics = { recordRateLimitExceeded: vi.fn() };

    await registerFastifyPlugins(app, { status: 'ready' } as never, metrics as never);

    const rateLimitOptions = vi
      .mocked(app.register)
      .mock.calls.find(([plugin]) => plugin === fastifyRateLimit)?.[1] as
      { onExceeded?: (request: { url: string }, key: string) => void } | undefined;
    rateLimitOptions?.onExceeded?.({ url: '/api/v1/auth/sign-in' }, 'private-key-1');
    rateLimitOptions?.onExceeded?.({ url: '/api/v1/users/me' }, 'private-key-2');

    expect(metrics.recordRateLimitExceeded).toHaveBeenNthCalledWith(1, 'auth');
    expect(metrics.recordRateLimitExceeded).toHaveBeenNthCalledWith(2, 'general');
  });

  it('exposes the request correlation ID header to browser clients', async () => {
    const app = {
      register: vi.fn().mockResolvedValue(undefined),
    } as unknown as NestFastifyApplication;
    const redisClient = { status: 'ready' };

    await registerFastifyPlugins(app, redisClient as never);

    expect(app.register).toHaveBeenCalledWith(
      fastifyCors,
      expect.objectContaining({ exposedHeaders: ['X-Request-Id'] })
    );
    expect(app.register).toHaveBeenCalledWith(fastifyHelmet, expect.any(Object));
    const rateLimitOptions = vi
      .mocked(app.register)
      .mock.calls.find(([plugin]) => plugin === fastifyRateLimit)?.[1] as
      | {
          max: (request: { url: string }) => number;
          timeWindow: string;
          redis?: unknown;
          skipOnError?: boolean;
        }
      | undefined;

    expect(rateLimitOptions).toEqual(
      expect.objectContaining({
        redis: redisClient,
        skipOnError: false,
        timeWindow: '1 minute',
      })
    );
    expect(rateLimitOptions?.max({ url: '/api/v1/auth/sign-in' })).toBe(10);
    expect(rateLimitOptions?.max({ url: '/api/v1/topics' })).toBe(100);
    expect(app.register).toHaveBeenCalledWith(multipart, expect.any(Object));
  });

  it('allows only the trimmed configured origins in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ORIGIN', ' https://app.example.test , https://admin.example.test ,');
    const app = {
      register: vi.fn().mockResolvedValue(undefined),
    } as unknown as NestFastifyApplication;

    try {
      await registerFastifyPlugins(app, { status: 'ready' } as never);
    } finally {
      vi.unstubAllEnvs();
    }

    expect(app.register).toHaveBeenCalledWith(
      fastifyCors,
      expect.objectContaining({
        origin: ['https://app.example.test', 'https://admin.example.test'],
      })
    );
  });
});

describe('health probes and the rate limit', () => {
  it('should keep answering probes after an address has used up its limit', async () => {
    const server = Fastify();
    await registerFastifyPlugins(server as unknown as NestFastifyApplication, undefined as never);
    for (const url of ['/healthz', '/api/v1/topics']) {
      server.get(url, async () => 'ok');
    }

    const call = (url: string) => server.inject({ method: 'GET', url });
    for (let count = 0; count < 150; count += 1) await call('/api/v1/topics');

    expect((await call('/api/v1/topics')).statusCode).toBe(429);
    for (let count = 0; count < 150; count += 1) await call('/healthz');
    expect((await call('/healthz?probe=1')).statusCode).toBe(200);

    await server.close();
  });
});
