import './telemetry/instrumentation.js';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingMessage } from 'node:http';
import type { Http2ServerRequest } from 'node:http2';
import { AppModule } from './app.module.js';
import { configureApp } from './config/configure-app.js';
import { trustProxyHopsSchema } from './config/env.validation.js';
import { createTrustProxyPolicy } from './config/trust-proxy.js';
import { assignRequestId } from './config/request-id.js';
import { captureUnhandledException } from './telemetry/sentry.js';

const REQUEST_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      bodyLimit: REQUEST_BODY_LIMIT_BYTES,
      // Trust only the configured number of proxy hops so rate limiting sees real client IPs.
      trustProxy: createTrustProxyPolicy(trustProxyHopsSchema.parse(process.env.TRUST_PROXY_HOPS)),
      genReqId: (request: IncomingMessage | Http2ServerRequest) => assignRequestId(request),
    }),
    { bufferLogs: true, rawBody: true }
  );

  await configureApp(app);

  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT') ?? 3000;
  const host = configService.get<string>('HOST') ?? '0.0.0.0';

  await app.listen(port, host);
  Logger.log(`Server listening on port ${port}`, 'Bootstrap');
}

void bootstrap().catch((error: unknown) => {
  return captureUnhandledException(error).finally(() => {
    Logger.error(error, 'Application failed to start', 'Bootstrap');
    process.exitCode = 1;
  });
});
