import { describe, expect, it, vi } from 'vitest';
import { enqueueBestEffort } from './enqueue-best-effort.js';
import { JOB_QUEUE_NAMES } from './job-queue.constants.js';

const job = {
  queueName: JOB_QUEUE_NAMES.PDF_INGESTION,
  data: { idempotencyKey: 'pdf:1:1' },
  jobName: 'ingest',
  logContext: { sourceId: 'source-1' },
  failureMessage: 'dispatch failed',
};

describe('enqueueBestEffort', () => {
  it('should enqueue the job and report success', async () => {
    const enqueue = vi.fn().mockResolvedValue('job-1');
    const warn = vi.fn();

    await expect(enqueueBestEffort({ enqueue }, { warn }, job)).resolves.toBe(true);

    expect(enqueue).toHaveBeenCalledWith(job.queueName, job.data, 'ingest');
    expect(warn).not.toHaveBeenCalled();
  });

  it('should log a warning with the error name and report failure when enqueueing fails', async () => {
    const enqueue = vi.fn().mockRejectedValue(new TypeError('redis down'));
    const warn = vi.fn();

    await expect(enqueueBestEffort({ enqueue }, { warn }, job)).resolves.toBe(false);

    expect(warn).toHaveBeenCalledWith(
      { sourceId: 'source-1', errorName: 'TypeError' },
      'dispatch failed'
    );
  });
});
