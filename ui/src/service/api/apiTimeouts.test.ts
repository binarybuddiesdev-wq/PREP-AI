import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from './apiClient';
import { uploadPdfSource } from './pdf.api';
import { sendStudyChatMessage } from './studyChat.api';
import { getMe } from './user.api';

const ok = () => Response.json({ success: true, message: 'ok', data: null });

const clientFor = (fetchImplementation: typeof fetch) =>
  createApiClient({
    baseUrl: 'http://api.test',
    getToken: async () => null,
    fetchImplementation,
  });

const answersAfter = (milliseconds: number) =>
  vi.fn(
    () => new Promise<Response>((resolve) => setTimeout(() => resolve(ok()), milliseconds))
  ) as unknown as typeof fetch;

describe('API timeouts and retries', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    [
      'a chat reply',
      (api: ReturnType<typeof clientFor>) =>
        sendStudyChatMessage(api, 'c1', { message: 'Hi' }, 'key-1'),
    ],
    [
      'a PDF upload',
      (api: ReturnType<typeof clientFor>) =>
        uploadPdfSource(api, new File(['x'], 'a.pdf'), 'key-2'),
    ],
  ])('waits longer than the server may take for %s', async (_name, send) => {
    const reply = send(clientFor(answersAfter(95_000)));

    await vi.advanceTimersByTimeAsync(95_000);

    await expect(reply).resolves.toMatchObject({ success: true });
  });

  it('leaves retrying to the query client', async () => {
    const fetchImplementation = vi.fn(async () => new Response(null, { status: 503 }));

    const request = expect(
      getMe(clientFor(fetchImplementation as unknown as typeof fetch))
    ).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5_000);

    await request;
    expect(fetchImplementation).toHaveBeenCalledOnce();
  });
});
