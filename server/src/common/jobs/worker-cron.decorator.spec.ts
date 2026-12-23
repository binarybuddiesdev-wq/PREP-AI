import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerCron } from './worker-cron.decorator.js';

const work = vi.fn();

class Job {
  @WorkerCron('* * * * *')
  async run() {
    work();
  }
}

describe('WorkerCron', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    work.mockReset();
  });

  it.each([
    ['true', 1],
    ['false', 0],
  ])('should run %s-flag processes %i time(s)', async (flag, runs) => {
    vi.stubEnv('JOBS_WORKER_ENABLED', flag);

    await new Job().run();

    expect(work).toHaveBeenCalledTimes(runs);
  });

  it('should keep the schedule the scheduler reads', () => {
    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', Job.prototype.run)).toBeDefined();
  });
});
