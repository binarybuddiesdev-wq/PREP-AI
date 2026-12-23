import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { RedisService } from './redis.service.js';
import { JOB_QUEUE_NAMES } from '../jobs/job-queue.constants.js';

const redisMocks = vi.hoisted(() => ({
  client: {
    eval: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    on: vi.fn(),
    disconnect: vi.fn(),
    ping: vi.fn(),
    incr: vi.fn(),
    info: vi.fn(),
    hgetall: vi.fn(),
    connect: vi.fn(),
  },
  constructor: vi.fn(),
}));

vi.mock('ioredis', () => ({
  Redis: vi.fn(function RedisMock() {
    return redisMocks.client;
  }),
}));

describe('RedisService unique quota reservations', () => {
  let service: RedisService;
  let logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  const quotaKey = 'coding-solved:user_001:2026-11-02';
  const itemKey = 'coding-problem:user_001:problem_001';
  const reservationToken = 'execution_001';
  const limit = 5;
  const ttlSeconds = 3_600;

  it('reads a missing quota counter as zero', async () => {
    redisMocks.client.get.mockResolvedValueOnce(null);
    await expect(service.getQuotaUsage(quotaKey)).resolves.toBe(0);
  });

  it.each(['0', '5', String(Number.MAX_SAFE_INTEGER)])(
    'reads a valid quota counter value %s',
    async (usage) => {
      redisMocks.client.get.mockResolvedValueOnce(usage);
      await expect(service.getQuotaUsage(quotaKey)).resolves.toBe(Number(usage));
    }
  );

  it.each(['-1', '1.5', 'NaN', '', ' ', '1e2', '9007199254740992'])(
    'rejects an invalid quota counter value %s',
    async (usage) => {
      redisMocks.client.get.mockResolvedValueOnce(usage);
      await expect(service.getQuotaUsage(quotaKey)).rejects.toThrow(
        'invalid quota usage counter value'
      );
    }
  );

  it('preserves Redis errors when reading a quota counter', async () => {
    redisMocks.client.get.mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(service.getQuotaUsage(quotaKey)).rejects.toThrow('Redis unavailable');
  });

  beforeEach(async () => {
    redisMocks.client.eval.mockReset();
    redisMocks.client.get.mockReset();
    redisMocks.client.set.mockReset();
    redisMocks.client.del.mockReset();
    redisMocks.client.on.mockReset();
    redisMocks.client.disconnect.mockReset();
    redisMocks.client.ping.mockReset();
    redisMocks.client.incr.mockReset();
    redisMocks.client.info.mockReset();
    redisMocks.client.hgetall.mockReset();

    const config = {
      get: vi.fn((key: string) => (key === 'REDIS_HOST' ? '127.0.0.1' : 6379)),
    };
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RedisService,
        { provide: ConfigService, useValue: config },
        { provide: 'PinoLogger:RedisService', useValue: logger },
      ],
    }).compile();

    service = module.get<RedisService>(RedisService);
  });

  it('exposes the managed Redis connection for shared Fastify rate limiting', () => {
    expect(service.getRateLimitClient()).toBe(redisMocks.client);
  });

  it.each([
    [[1, 2], { allowed: true, count: 2 }],
    [[0, 5], { allowed: false, count: 5 }],
  ])('maps quota reservation result %j', async (result, expected) => {
    redisMocks.client.eval.mockResolvedValueOnce(result);

    await expect(service.reserveQuota(quotaKey, limit, ttlSeconds)).resolves.toEqual(expected);

    expect(redisMocks.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('INCR', KEYS[1])"),
      1,
      quotaKey,
      String(limit),
      String(ttlSeconds)
    );
  });

  it('rejects a malformed quota reservation result', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1]);

    await expect(service.reserveQuota(quotaKey, limit, ttlSeconds)).rejects.toThrow(
      'Redis returned an invalid quota reservation result'
    );
  });

  it('reads a cache value from Redis', async () => {
    redisMocks.client.get.mockResolvedValueOnce('{"items":[]}');

    await expect(service.getCacheValue('prepai:cache:topics:v1:list:all')).resolves.toBe(
      '{"items":[]}'
    );
    expect(redisMocks.client.get).toHaveBeenCalledWith('prepai:cache:topics:v1:list:all');
  });

  it('reads validated Redis used and maximum memory bytes from INFO', async () => {
    redisMocks.client.info.mockResolvedValueOnce(
      '# Memory\r\nused_memory:4096\r\nmaxmemory:1048576\r\n'
    );

    await expect(service.getMemoryStats()).resolves.toEqual({
      usedMemoryBytes: 4096,
      maxMemoryBytes: 1_048_576,
    });
    expect(redisMocks.client.info).toHaveBeenCalledWith('memory');
  });

  it('records worker outcomes and fixed histogram buckets atomically in Redis', async () => {
    redisMocks.client.eval.mockResolvedValueOnce(1);

    await service.recordWorkerJobAttempt('theory-eval-queue', 'error', 0.25, [0.1, 0.5, 1]);

    expect(redisMocks.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("HINCRBYFLOAT', KEYS[1], 'duration_sum'"),
      1,
      'prepai:metrics:worker-job:{theory-eval-queue}:error',
      '0.25',
      '0.1',
      '0.5',
      '1'
    );
  });

  it('ignores unknown worker labels and invalid durations', async () => {
    await service.recordWorkerJobAttempt('private-queue', 'error', 0.2, [1]);
    await service.recordWorkerJobAttempt('theory-eval-queue', 'secret', 0.2, [1]);
    await service.recordWorkerJobAttempt('theory-eval-queue', 'success', Number.NaN, [1]);

    expect(redisMocks.client.eval).not.toHaveBeenCalled();
  });

  it('reads aggregate metrics for the registered worker queues and outcomes', async () => {
    redisMocks.client.hgetall.mockImplementation(async (key: string) =>
      key.endsWith(':success')
        ? { attempts: '2', duration_sum: '0.75', bucket_1: '0', bucket_11: '2' }
        : {}
    );

    const metrics = await service.getWorkerJobMetrics();

    expect(metrics).toHaveLength(Object.keys(JOB_QUEUE_NAMES).length * 2);
    expect(
      metrics.find((metric) => metric.queue === 'theory-eval-queue' && metric.result === 'success')
    ).toMatchObject({ count: 2, sum: 0.75, buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2] });
    expect(redisMocks.client.hgetall).toHaveBeenCalledWith(
      'prepai:metrics:worker-job:{theory-eval-queue}:success'
    );
  });

  it.each([
    '# Memory\r\nused_memory:4096\r\n',
    '# Memory\r\nused_memory:-1\r\nmaxmemory:0\r\n',
    '# Memory\r\nused_memory:1.5\r\nmaxmemory:0\r\n',
  ])('rejects malformed Redis memory INFO output', async (info) => {
    redisMocks.client.info.mockResolvedValueOnce(info);

    await expect(service.getMemoryStats()).rejects.toThrow('invalid Redis memory INFO response');
  });

  it('increments and reads a shared metrics counter in Redis', async () => {
    redisMocks.client.incr.mockResolvedValueOnce(3);
    redisMocks.client.get.mockResolvedValueOnce('3');

    await expect(
      service.incrementMetricCounter('prepai:metrics:provider-failover:nvidia:groq')
    ).resolves.toBe(3);
    await expect(
      service.getMetricCounter('prepai:metrics:provider-failover:nvidia:groq')
    ).resolves.toBe(3);
    expect(redisMocks.client.incr).toHaveBeenCalledWith(
      'prepai:metrics:provider-failover:nvidia:groq'
    );
    expect(redisMocks.client.get).toHaveBeenCalledWith(
      'prepai:metrics:provider-failover:nvidia:groq'
    );
  });

  it('returns zero for a shared counter not yet created', async () => {
    redisMocks.client.get.mockResolvedValueOnce(null);
    await expect(
      service.getMetricCounter('prepai:metrics:provider-failover:nvidia:groq')
    ).resolves.toBe(0);
  });

  it('writes a cache value with the requested expiration', async () => {
    redisMocks.client.set.mockResolvedValueOnce('OK');

    await service.setCacheValue('prepai:cache:topics:v1:list:all', '[]', 60);

    expect(redisMocks.client.set).toHaveBeenCalledWith(
      'prepai:cache:topics:v1:list:all',
      '[]',
      'EX',
      60
    );
  });

  it('deletes the exact cache keys supplied by the caller', async () => {
    redisMocks.client.del.mockResolvedValueOnce(3);

    await service.deleteCacheValues('topic:list:all', 'topic:list:coding', 'topic:slug:react');

    expect(redisMocks.client.del).toHaveBeenCalledWith(
      'topic:list:all',
      'topic:list:coding',
      'topic:slug:react'
    );
  });

  it('atomically reserves estimated tokens against a daily token cap', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1, 12_000]);

    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:attempt_1`, 2_000, 20_000, ttlSeconds)
    ).resolves.toEqual({ allowed: true, count: 12_000 });
    expect(redisMocks.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('INCRBY', KEYS[1], requested)"),
      2,
      quotaKey,
      `${quotaKey}:attempt_1`,
      '2000',
      '20000',
      String(ttlSeconds)
    );
  });

  it('denies token reservations that exceed the daily cap', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([0, 19_000]);
    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:attempt_2`, 2_000, 20_000, ttlSeconds)
    ).resolves.toEqual({ allowed: false, count: 19_000 });
  });

  it('settles a reservation to actual token usage only once', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1, 10_640]);
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:attempt_1`, 640, ttlSeconds)
    ).resolves.toEqual({ settled: true, count: 10_640 });
    expect(redisMocks.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('INCRBY', KEYS[1], actual - reserved)"),
      2,
      quotaKey,
      `${quotaKey}:attempt_1`,
      '640',
      String(ttlSeconds)
    );
  });

  it('treats an already settled token reservation as idempotent', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([2, 10_640]);
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:attempt_1`, 640, ttlSeconds)
    ).resolves.toEqual({ settled: true, count: 10_640 });
  });

  it('rejects malformed token reservation and settlement responses', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1]);
    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:attempt_3`, 100, 1_000, ttlSeconds)
    ).rejects.toThrow('invalid token quota reservation result');
    redisMocks.client.eval.mockResolvedValueOnce('invalid');
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:attempt_3`, 50, ttlSeconds)
    ).rejects.toThrow('invalid token quota settlement result');
  });

  it.each([
    [0, 100, 60],
    [100, 0, 60],
    [100, 100, 0],
  ])('rejects invalid weighted reservation parameters %j', async (tokens, limit, ttl) => {
    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:invalid`, tokens, limit, ttl)
    ).rejects.toThrow('invalid token quota reservation parameters');
  });

  it('rejects out-of-range weighted reservation responses', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([3, 1]);
    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:invalid`, 100, 1000, ttlSeconds)
    ).rejects.toThrow('invalid token quota reservation result');
    redisMocks.client.eval.mockResolvedValueOnce([1, -1]);
    await expect(
      service.reserveTokenQuota(quotaKey, `${quotaKey}:invalid`, 100, 1000, ttlSeconds)
    ).rejects.toThrow('invalid token quota reservation result');
  });

  it('rejects out-of-range settlement responses', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([3, 1]);
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:invalid`, 100, ttlSeconds)
    ).rejects.toThrow('invalid token quota settlement result');
    redisMocks.client.eval.mockResolvedValueOnce([1, -1]);
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:invalid`, 100, ttlSeconds)
    ).rejects.toThrow('invalid token quota settlement result');
  });

  it.each([
    [-1, 60],
    [0, 0],
  ])('rejects invalid weighted settlement parameters %j', async (tokens, ttl) => {
    await expect(
      service.settleTokenQuota(quotaKey, `${quotaKey}:invalid`, tokens, ttl)
    ).rejects.toThrow('invalid token quota settlement parameters');
  });

  it('releases quota, pings Redis, and disconnects on shutdown', async () => {
    redisMocks.client.eval.mockResolvedValueOnce(1);
    redisMocks.client.ping.mockResolvedValueOnce('PONG');

    await service.releaseQuota(quotaKey);
    await expect(service.ping()).resolves.toBe('PONG');
    service.onModuleDestroy();

    expect(redisMocks.client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('DECR', KEYS[1])"),
      1,
      quotaKey
    );
    expect(redisMocks.client.disconnect).toHaveBeenCalledOnce();
  });

  it('logs only the first Redis error until the client becomes ready again', () => {
    const onError = redisMocks.client.on.mock.calls.find(([event]) => event === 'error')?.[1] as (
      error: Error
    ) => void;
    const onReady = redisMocks.client.on.mock.calls.find(
      ([event]) => event === 'ready'
    )?.[1] as () => void;

    onError(new Error('first failure'));
    onError(new Error('repeated failure'));
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith({ error: 'first failure' }, 'Redis is unavailable');

    onReady();
    onError(new Error('failure after recovery'));
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1, { status: 'reserved', count: 2 }],
    [2, { status: 'already_solved', count: 2 }],
    [3, { status: 'in_progress', count: 2 }],
    [0, { status: 'limit', count: 5 }],
  ])('maps Lua reservation response %i into its explicit outcome', async (luaStatus, expected) => {
    redisMocks.client.eval.mockResolvedValueOnce([luaStatus, expected.count]);

    await expect(
      service.reserveUniqueQuota(quotaKey, itemKey, limit, ttlSeconds, reservationToken)
    ).resolves.toEqual(expected);

    const [script, keyCount, receivedQuotaKey, receivedItemKey, receivedLimit, receivedTtl] =
      redisMocks.client.eval.mock.calls[0];
    expect(script).toContain("redis.call('GET', KEYS[2])");
    expect(script).toContain("redis.call('INCR', KEYS[1])");
    expect(keyCount).toBe(2);
    expect(receivedQuotaKey).toBe(quotaKey);
    expect(receivedItemKey).toBe(itemKey);
    expect(receivedLimit).toBe(String(limit));
    expect(receivedTtl).toBe(String(ttlSeconds));
  });

  it('stores reservation ownership so a retry cannot finalize a newer reservation', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1, 2]);

    await service.reserveUniqueQuota(quotaKey, itemKey, limit, ttlSeconds, reservationToken);

    const [reserveScript, , , , , , receivedToken] = redisMocks.client.eval.mock.calls[0];
    expect(reserveScript).toContain("'reserved:' .. ARGV[3]");
    expect(receivedToken).toBe(reservationToken);

    redisMocks.client.eval.mockResolvedValueOnce(0);
    await service.finalizeUniqueQuota(quotaKey, itemKey, 'release', ttlSeconds, 'older_execution');

    const [finalizeScript, , , , , , receivedFinalizeToken] = redisMocks.client.eval.mock.calls[1];
    expect(finalizeScript).toContain("'reserved:' .. ARGV[3]");
    expect(receivedFinalizeToken).toBe('older_execution');
  });

  it('rejects malformed Lua reservation results instead of granting a quota slot', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([1]);

    await expect(
      service.reserveUniqueQuota(quotaKey, itemKey, limit, ttlSeconds, reservationToken)
    ).rejects.toThrow('invalid unique quota reservation result');
  });

  it('rejects unknown Lua reservation statuses and invalid counters', async () => {
    redisMocks.client.eval.mockResolvedValueOnce([99, 2]);
    await expect(
      service.reserveUniqueQuota(quotaKey, itemKey, limit, ttlSeconds, reservationToken)
    ).rejects.toThrow('invalid unique quota reservation result');
    redisMocks.client.eval.mockResolvedValueOnce([1, Number.NaN]);
    await expect(
      service.reserveUniqueQuota(quotaKey, itemKey, limit, ttlSeconds, reservationToken)
    ).rejects.toThrow('invalid unique quota reservation result');
  });

  it.each(['solved', 'release'] as const)(
    'dispatches the %s finalization outcome to the atomic two-key Lua script',
    async (outcome) => {
      redisMocks.client.eval.mockResolvedValueOnce(1);

      await expect(
        service.finalizeUniqueQuota(quotaKey, itemKey, outcome, ttlSeconds, reservationToken)
      ).resolves.toBeUndefined();

      const [
        script,
        keyCount,
        receivedQuotaKey,
        receivedItemKey,
        receivedOutcome,
        receivedTtl,
        receivedToken,
      ] = redisMocks.client.eval.mock.calls[0];
      expect(script).toContain("'reserved:' .. ARGV[3]");
      expect(keyCount).toBe(2);
      expect(receivedQuotaKey).toBe(quotaKey);
      expect(receivedItemKey).toBe(itemKey);
      expect(receivedOutcome).toBe(outcome);
      expect(receivedTtl).toBe(String(ttlSeconds));
      expect(receivedToken).toBe(reservationToken);
    }
  );

  it('should open the connection at startup, before any command can be rejected', async () => {
    redisMocks.client.connect.mockReset().mockResolvedValue(undefined);

    await service.onModuleInit();

    expect(redisMocks.client.connect).toHaveBeenCalledOnce();
  });

  it('should start anyway and warn when Redis is down', async () => {
    redisMocks.client.connect.mockReset().mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalled();
  });

  it('should not hold startup for an unreachable Redis', async () => {
    vi.useFakeTimers();
    redisMocks.client.connect.mockReset().mockReturnValue(new Promise(() => undefined));

    const started = service.onModuleInit();
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(started).resolves.toBeUndefined();
    vi.useRealTimers();
  });

  it('should give up on a command a stalled Redis never answers', () => {
    expect(vi.mocked(Redis)).toHaveBeenCalledWith(
      expect.objectContaining({ commandTimeout: 2_000 })
    );
  });
});
