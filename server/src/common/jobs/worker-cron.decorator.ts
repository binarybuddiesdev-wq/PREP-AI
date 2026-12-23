import { Cron } from '@nestjs/schedule';

/**
 * A scheduled job that runs only in a process allowed to do background work, so API
 * replicas started with `JOBS_WORKER_ENABLED=false` do not repeat it.
 */
export const WorkerCron =
  (expression: string): MethodDecorator =>
  (target, propertyKey, descriptor: PropertyDescriptor) => {
    const run = descriptor.value as (...args: unknown[]) => unknown;
    descriptor.value = function (this: unknown, ...args: unknown[]) {
      // Read at call time: decorators are applied before ConfigModule loads the environment.
      if (process.env['JOBS_WORKER_ENABLED'] === 'false') return Promise.resolve();
      return run.apply(this, args);
    };
    Cron(expression)(target, propertyKey, descriptor);
  };
