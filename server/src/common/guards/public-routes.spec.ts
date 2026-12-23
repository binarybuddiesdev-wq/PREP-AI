/// <reference types="vite/client" />
import { APP_GUARD } from '@nestjs/core';
import { describe, expect, it } from 'vitest';

import { AppModule } from '@/app.module.js';
import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorator.js';
import { ClerkAuthGuard } from './clerk-auth.guard.js';

// Every route that may be called without a session. Adding one is a security decision.
const PUBLIC_ROUTES = [
  'HealthController.check',
  'HealthController.liveness',
  'HealthController.readiness',
  // Authenticates with its own bearer token.
  'MetricsController.scrape',
  // Both webhooks verify the provider's signature.
  'RazorpayWebhookController.receiveRazorpayWebhook',
  'WebhookController.handleClerkWebhook',
];

const controllerModules = import.meta.glob<Record<string, unknown>>(
  '../../modules/**/*.controller.ts',
  { eager: true }
);

const publicRoutes = Object.values(controllerModules)
  .flatMap((exports) => Object.values(exports))
  .filter(
    (value): value is new () => object =>
      typeof value === 'function' && value.name.endsWith('Controller')
  )
  .flatMap((controller) =>
    Object.getOwnPropertyNames(controller.prototype)
      .filter((name) => {
        const handler = controller.prototype[name as keyof object] as unknown;
        if (typeof handler !== 'function' || !Reflect.hasMetadata('path', handler)) return false;
        return Boolean(
          Reflect.getMetadata(IS_PUBLIC_KEY, handler) ??
          Reflect.getMetadata(IS_PUBLIC_KEY, controller)
        );
      })
      .map((name) => `${controller.name}.${name}`)
  )
  .sort();

describe('route authentication', () => {
  it('should protect every route by default', () => {
    expect(Reflect.getMetadata('providers', AppModule)).toContainEqual({
      provide: APP_GUARD,
      useClass: ClerkAuthGuard,
    });
  });

  it('should allow anonymous calls only on the listed routes', () => {
    expect(publicRoutes).toEqual(PUBLIC_ROUTES);
  });
});
