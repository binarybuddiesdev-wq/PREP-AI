import { HTTPError } from 'ky';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from './apiClient';
import { getHttpStatus } from './getHttpStatus';
import { getMe, getSettings, setupComplete, updateSettings } from './user.api';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const bodies: string[] = [];

const setup = (getToken: () => Promise<string | null>, response: Response) => {
  const fetchImplementation = vi.fn(async (request: Request) => {
    bodies.push(await request.clone().text());
    return response.clone();
  });
  const api = createApiClient({
    baseUrl: 'http://api.test',
    getToken,
    fetchImplementation: fetchImplementation as unknown as typeof fetch,
  });
  return { api, fetchImplementation };
};

const sentRequest = (fetchImplementation: ReturnType<typeof vi.fn>): Request =>
  fetchImplementation.mock.calls[0][0] as Request;

beforeEach(() => {
  bodies.length = 0;
});

describe('createApiClient', () => {
  it('prefixes /api/v1 and attaches the bearer token', async () => {
    const envelope = { success: true, message: 'ok', data: { id: 'u1' } };
    const { api, fetchImplementation } = setup(async () => 'tok', jsonResponse(envelope));

    await expect(getMe(api)).resolves.toEqual(envelope);

    const request = sentRequest(fetchImplementation);
    expect(request.url).toBe('http://api.test/api/v1/users/me');
    expect(request.headers.get('Authorization')).toBe('Bearer tok');
  });

  it('omits Authorization when there is no token', async () => {
    const { api, fetchImplementation } = setup(async () => null, jsonResponse({ data: {} }));

    await getMe(api);

    expect(sentRequest(fetchImplementation).headers.has('Authorization')).toBe(false);
  });

  it('sends the local test mode header only when explicitly enabled', async () => {
    let sentRequest: Request | undefined;
    const fetchImplementation = vi.fn(async (request: Request) => {
      sentRequest = request;
      return jsonResponse({ data: {} });
    });
    const api = createApiClient({
      baseUrl: 'http://api.test',
      getToken: async () => 'tok',
      localTestMode: true,
      fetchImplementation: fetchImplementation as unknown as typeof fetch,
    });

    await getMe(api);

    expect(sentRequest?.headers.get('X-PrepAI-Test-Mode')).toBe('true');
  });

  it('does not send the local test mode header in normal mode', async () => {
    const { api, fetchImplementation } = setup(async () => 'tok', jsonResponse({ data: {} }));

    await getMe(api);

    expect(sentRequest(fetchImplementation).headers.has('X-PrepAI-Test-Mode')).toBe(false);
  });

  it('throws an HTTPError on a non-2xx response', async () => {
    const { api } = setup(async () => 'tok', jsonResponse({ message: 'no' }, 404));

    const error = await getMe(api).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HTTPError);
    expect(getHttpStatus(error)).toBe(404);
  });

  it('uses the server message for non-2xx responses', async () => {
    const { api } = setup(
      async () => 'tok',
      jsonResponse({ message: 'The profile database is unavailable.' }, 503)
    );

    const error = await getMe(api).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HTTPError);
    expect((error as HTTPError).data).toEqual({ message: 'The profile database is unavailable.' });
    expect((error as Error).message).toBe('The profile database is unavailable.');
    expect(getHttpStatus(error)).toBe(503);
  });
});

describe('updateSettings', () => {
  it('PATCHes the body as JSON', async () => {
    const { api, fetchImplementation } = setup(async () => 'tok', jsonResponse({ data: {} }));

    await updateSettings(api, { profile: { targetRole: 'Backend' } });

    const request = sentRequest(fetchImplementation);
    expect(request.method).toBe('PATCH');
    expect(request.url).toBe('http://api.test/api/v1/users/settings');
    expect(JSON.parse(bodies[0])).toEqual({ profile: { targetRole: 'Backend' } });
  });
});

describe('remaining user endpoints', () => {
  it('reads persisted settings from the settings resource', async () => {
    const envelope = { success: true, message: 'ok', data: null };
    const { api, fetchImplementation } = setup(async () => 'tok', jsonResponse(envelope));

    await expect(getSettings(api)).resolves.toEqual(envelope);
    expect(sentRequest(fetchImplementation).url).toBe('http://api.test/api/v1/users/settings');
    expect(sentRequest(fetchImplementation).method).toBe('GET');
  });

  it('marks onboarding complete through the dedicated setup endpoint', async () => {
    const { api, fetchImplementation } = setup(async () => 'tok', jsonResponse({ data: {} }));

    await setupComplete(api);

    expect(sentRequest(fetchImplementation).url).toBe(
      'http://api.test/api/v1/users/setup-complete'
    );
    expect(sentRequest(fetchImplementation).method).toBe('PATCH');
  });
});

describe('getHttpStatus', () => {
  it('returns undefined for non-HTTP errors', () => {
    expect(getHttpStatus(new Error('boom'))).toBeUndefined();
  });
});
