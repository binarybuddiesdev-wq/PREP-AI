import { createApiClient, type ApiClient } from '@/service/api';

/**
 * An in-memory stand-in for the PrepAI HTTP API.
 *
 * It is a real `createApiClient` (ky, auth hooks, error mapping) over a fake `fetch`, so a
 * test exercises the page, the Reader/Command hooks, TanStack Query and the `service/api`
 * functions together. Stub only the endpoints a test cares about:
 *
 *   const api = createFakeApi();
 *   api.get('theory/sessions', ({ query }) => ({ sessions: [], total: 0, page: Number(query.page), limit: 20 }));
 *   api.post('theory/session/start', () => api.fail(409, 'Daily limit reached'));
 *
 * A handler returns the envelope's `data`. An unstubbed request fails with a 501 that names
 * the route, so a missing stub is obvious instead of hanging.
 */

type FakeMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface IFakeApiRequest {
  method: FakeMethod;
  /** Path below `/api/v1`, without a leading slash or query string. */
  path: string;
  /** Values for `:name` segments of the stubbed path. */
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  headers: Headers;
}

class FakeApiFailure {
  readonly status: number;
  readonly message: string;

  constructor(status: number, message: string) {
    this.status = status;
    this.message = message;
  }
}

type FakeHandler = (request: IFakeApiRequest) => unknown | Promise<unknown>;

interface IFakeRoute {
  method: FakeMethod;
  pattern: RegExp;
  handler: FakeHandler;
}

const toPattern = (path: string) => new RegExp(`^${path.replace(/:[A-Za-z]+/g, '([^/]+)')}$`);

const paramNames = (path: string) => [...path.matchAll(/:([A-Za-z]+)/g)].map((match) => match[1]!);

const BASE_URL = 'http://fake-api.test';
const API_PREFIX = '/api/v1/';

export const createFakeApi = () => {
  const routes = new Map<string, IFakeRoute & { names: string[] }>();
  const calls: IFakeApiRequest[] = [];

  const routeKey = (method: FakeMethod, path: string) => `${method} ${path}`;

  const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const fetchImplementation: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.startsWith(API_PREFIX)
      ? url.pathname.slice(API_PREFIX.length)
      : url.pathname.replace(/^\//, '');
    const text = await request.clone().text();
    const method = request.method.toUpperCase() as FakeMethod;
    const route = [...routes.values()].find(
      (candidate) => candidate.method === method && candidate.pattern.test(path)
    );
    const matched = route ? path.match(route.pattern) : null;
    const recorded: IFakeApiRequest = {
      method,
      path,
      params: Object.fromEntries(
        (route?.names ?? []).map((name, index) => [
          name,
          decodeURIComponent(matched?.[index + 1] ?? ''),
        ])
      ),
      query: Object.fromEntries(url.searchParams),
      body: text ? (JSON.parse(text) as unknown) : undefined,
      headers: request.headers,
    };
    calls.push(recorded);

    if (!route) {
      return respond(501, {
        success: false,
        message: `Fake API has no stub for ${recorded.method} ${path}`,
      });
    }
    try {
      const data = await route.handler(recorded);
      return respond(200, { success: true, message: 'ok', data });
    } catch (error) {
      if (error instanceof FakeApiFailure) {
        return respond(error.status, { success: false, message: error.message });
      }
      throw error;
    }
  };

  // ky retries 5xx responses with a back-off; a test that stubs a failure wants it at once.
  const client: ApiClient = createApiClient({
    baseUrl: BASE_URL,
    getToken: async () => 'fake-token',
    fetchImplementation,
  }).extend({ retry: 0 });

  const stub =
    (method: FakeMethod) =>
    (path: string, response: FakeHandler | object): void => {
      routes.set(routeKey(method, path), {
        method,
        pattern: toPattern(path),
        names: paramNames(path),
        handler: typeof response === 'function' ? (response as FakeHandler) : () => response,
      });
    };

  return {
    client,
    get: stub('GET'),
    post: stub('POST'),
    put: stub('PUT'),
    patch: stub('PATCH'),
    delete: stub('DELETE'),
    /** Make a handler fail the way the server does: an HTTP status with a message. */
    fail: (status: number, message: string): never => {
      throw new FakeApiFailure(status, message);
    },
    /** Every request seen so far, oldest first. */
    calls,
    /** Calls whose real path matches `path`, which may use `:name` segments. */
    callsTo: (method: FakeMethod, path: string) =>
      calls.filter((call) => call.method === method && toPattern(path).test(call.path)),
    reset: () => {
      routes.clear();
      calls.length = 0;
    },
  };
};

export type FakeApi = ReturnType<typeof createFakeApi>;

/** The one fake shared by a test file; `vi.mock` factories and tests both reach it here. */
export const fakeApi: FakeApi = createFakeApi();

/** Use inside `vi.mock('@/logic/api/useApiClient', ...)` so every Reader and Command hits `fakeApi`. */
export const fakeApiClientModule = () => ({ useApiClient: () => fakeApi.client });

/** Use inside `vi.mock('@/logic/auth/useSessionReader', ...)` for a signed-in learner. */
export const fakeSessionReaderModule = (userId = 'user-1') => ({
  useSessionReader: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: { id: userId },
    updateProfile: async () => {},
  }),
});
