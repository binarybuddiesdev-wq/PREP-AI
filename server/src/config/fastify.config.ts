import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Redis } from 'ioredis';
import { PDF_LIMIT_DEFAULTS } from '@/common/utils/pdf-limits.js';
import type { MetricsService } from '@/modules/metrics/metrics.service.js';
import { parseCorsOrigins } from './cors-origins.js';

const UNLIMITED_PATHS = new Set(['/health', '/healthz', '/readyz', '/metrics']);

export const registerFastifyPlugins = async (
  app: NestFastifyApplication,
  redis: Redis,
  metrics?: Pick<MetricsService, 'recordRateLimitExceeded'>
) => {
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  // Security Headers via Helmet
  await app.register(fastifyHelmet, {
    global: true,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
      },
    },
  });

  // CORS Configuration (supports CSV production origins)
  await app.register(fastifyCors, {
    origin: nodeEnv === 'production' ? parseCorsOrigins(process.env.CORS_ORIGIN) : '*',
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    exposedHeaders: ['X-Request-Id'],
  });

  // Rate Limiting (Stricter controls on auth endpoints)
  await app.register(fastifyRateLimit, {
    redis,
    skipOnError: false,
    // A load balancer that gets 429 would restart a healthy server. Metrics has its own token.
    allowList: (req: { url: string }) => UNLIMITED_PATHS.has(req.url.split('?')[0] ?? ''),
    max: (req) => {
      if (req.url.startsWith('/api/v1/auth/')) {
        return 10;
      }
      return 100;
    },
    timeWindow: '1 minute',
    onExceeded: (request) => {
      const routeClass = request.url.startsWith('/api/v1/auth/') ? 'auth' : 'general';
      metrics?.recordRateLimitExceeded(routeClass);
    },
  });

  // Fastify native multipart parsing
  await app.register(multipart, {
    limits: {
      fileSize: Number(process.env.PDF_MAX_FILE_BYTES ?? PDF_LIMIT_DEFAULTS.maxFileBytes),
      files: 1,
      fields: 4,
      parts: 5,
    },
  });
};
