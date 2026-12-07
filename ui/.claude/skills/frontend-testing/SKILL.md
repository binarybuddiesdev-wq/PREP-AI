---
name: frontend-testing
description: Use when writing, changing or debugging a unit or component test in the PrepAI ui/ app — Vitest, Testing Library, jsdom, mocking Clerk, the API client or TanStack Query, test setup, or why pnpm test hangs or finds no tests. Frontend only; server specs use the testing skill.
---

# Frontend Testing

How `ui/` tests are written, and the traps in this repo's setup. The gate that runs them is `ui-verify-implementation`.

## The setup

- **Runner:** Vitest 4 with `environment: 'jsdom'` and `globals: true` (`ui/vitest.config.ts`); the alias `@` → `src`.
- **Libraries:** `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom` (matchers registered in `src/test/setup.ts`).
- **Discovery:** Vitest's default `**/*.{test,spec}.?(c|m)[jt]s?(x)`. Put a test **next to the code** as `Name.test.tsx` (`useThing.test.ts` for a hook); every layer already has colocated tests.
- **Not installed:** `msw`. Do not assume network interception exists; mock the API client (below). Adding a dependency goes through `ui-upgrade-packages`.

## Traps in this repo

1. **`pnpm test` is watch mode and never exits.** Always `pnpm test -- --run` (what CI runs), or `pnpm vitest run <file>` for one file.
2. **Import the test globals explicitly.** `globals: true` makes them exist at runtime, but `tsconfig.app.json` sets `"types": ["vite/client"]` and `include: ["src"]`, so `tsc -b` type-checks test files **without** the Vitest globals. Every test file starts with `import { describe, it, expect, vi } from 'vitest';` (only what it uses: `noUnusedLocals` is on).
3. **A test file is part of the production type-check,** so a type error in a test fails `tsc -b`.
4. **`verbatimModuleSyntax` is on:** import types with `import type`.

## Non-negotiable rules

1. **Test behaviour through the DOM,** the way a user experiences it. Never assert on component state, props passed to children, or hook internals.
2. **Query by accessible role and label first** (`getByRole('button', { name: /save/i })`, `getByLabelText`), then `getByText`, and `getByTestId` only as a last resort.
3. **Use `userEvent`, not `fireEvent`,** and `await` it: `const user = userEvent.setup(); await user.click(...)`.
4. **Await async UI with `findBy…` or `waitFor`,** never a fixed sleep.
5. **Arrange → Act → Assert,** one behaviour per test, named for what the user sees: `"shows an error message when the settings fail to load"`.
6. **Test the failure path,** not only success: the error state renders, and the loading state clears.
7. **Mock the boundary, not your own modules:** Clerk and the API client. Do not mock a component to make a test pass.
8. **Isolate:** no test depends on another's state. Create a fresh `QueryClient` per test and reset mocks with `vi.clearAllMocks()` in `beforeEach`.
9. **No snapshot of a whole page.** A snapshot asserts nothing about behaviour and breaks on every style change.

## Rendering with the app's providers

The app wraps everything in auth, Redux, TanStack Query and the router (`app/AppProviders.tsx`). Render with the shared helper instead of writing your own:

```tsx
import { renderWithProviders } from '@/test/renderWithProviders';

renderWithProviders(<SettingsForm />, ['/settings']);
```

It builds a fresh Redux store and a fresh `createQueryClient()` per call, sets `retry: false` (otherwise the app's retry policy turns an error-state test into a timeout), and wraps the element in a `MemoryRouter` at the given entries. Pass `{ includeToastViewport: true }` as the third argument to assert on global error toasts. Auth is not included: mock Clerk (below).

## Mocking Clerk and the API client

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';

const serviceMocks = vi.hoisted(() => ({ getSettings: vi.fn() }));

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: vi.fn(), signOut: vi.fn() }),
  useUser: () => ({ isLoaded: true, user: { id: 'user_1', firstName: 'Asha' } }),
}));

vi.mock('@/service/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/service/api')>()),
  getSettings: serviceMocks.getSettings,
}));

describe('SettingsForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows an error message when the settings fail to load', async () => {
    serviceMocks.getSettings.mockRejectedValue(new Error('boom'));
    renderWithProviders(<SettingsForm />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i);
  });
});
```

`vi.mock` calls are hoisted to the top of the file, so they must sit at the **top level**, never inside `describe` or `beforeEach`, and a factory can reference only variables created with `vi.hoisted`. Spreading `importOriginal` keeps the real `createApiClient` and `getHttpStatus` while replacing one endpoint function.

## Preferred for page tests: the shared fake API

A page test that mocks `@/logic` (or a whole `service/api` function) never runs the Reader, the query key, the envelope handling or the error mapping, so those can break while the test stays green. `src/test/fakeApi.ts` fakes only the network: a real `createApiClient` over a routable fake `fetch`.

```tsx
import { fakeApi } from '@/test/fakeApi';
import { renderWithProviders } from '@/test/renderWithProviders';

vi.mock('@/logic/api/useApiClient', async () =>
  (await import('@/test/fakeApi')).fakeApiClientModule()
);
vi.mock('@/logic/auth/useSessionReader', async () =>
  (await import('@/test/fakeApi')).fakeSessionReaderModule()
);

beforeEach(() => fakeApi.reset());

it('retries after a failed load', async () => {
  fakeApi.get('theory/sessions', () => fakeApi.fail(503, 'down'));
  renderWithProviders(<SessionHistoryPage />);
  expect(await screen.findByRole('alert')).toBeVisible();

  fakeApi.get('theory/sessions', { sessions: [], total: 0, page: 1, limit: 20 });
  await user.click(screen.getByRole('button', { name: 'Retry history' }));
  expect(await screen.findByRole('heading', { name: 'No sessions yet' })).toBeVisible();
});
```

- A handler (or a plain value) returns the envelope's `data`. `fakeApi.fail(status, message)` throws the way the server responds. Paths may use `:id`; read it from `request.params`, and `request.query` / `request.body` for the rest.
- An unstubbed route returns a 501 naming it, so a missing stub is loud.
- Assert on what the learner sees, and on `fakeApi.callsTo('GET', 'theory/sessions')` for what was requested. Fetch results are async: use `findBy*` / `waitFor`.
- The fake client has `retry: 0`, so a stubbed 5xx fails at once. Error copy is the real mapping (`getApiErrorMessage`), not the server message.
- `src/pages/SessionHistoryPage.test.tsx` is the reference example. Keep `vi.mock('@/logic', …)` for a test that must replace a layout-level hook (`AppRoutes`, `AuthenticatedLayoutPage`), not for data.

## Testing a hook

```ts
import { renderHook, waitFor } from '@testing-library/react';

// wrapper: a QueryClientProvider (and the Redux Provider if the hook reads it)
const { result } = renderHook(() => useSettingsReader(), { wrapper });
await waitFor(() => expect(result.current.isSuccess).toBe(true));
```

Test what the hook returns for a user (data, loading, error), not its internal calls. `logic/user/useUserReader.test.tsx` is the reference.

## Playwright is not unit testing

`e2e/ui/*.spec.ts` at the repo root is the Playwright smoke suite: `pnpm exec playwright test --project=ui` from the root (the root `pnpm test:ui` opens Playwright's interactive UI mode). It needs both dev servers running (`server/` has no `dev` script; start it with `start:dev`). Use it for a routed flow, not for component logic.

## Common mistakes

| Mistake                                     | Fix                                                        |
| ------------------------------------------- | ---------------------------------------------------------- |
| `pnpm test` in CI-like scripts              | `pnpm test -- --run`                                       |
| `describe`/`it` used without importing them | `import { … } from 'vitest'` (the build type-checks tests) |
| `getByTestId` for a button                  | `getByRole('button', { name })`                            |
| `fireEvent.click`                           | `await user.click`                                         |
| `setTimeout`/sleep to wait                  | `findBy…` or `waitFor`                                     |
| Error-state test times out                  | `renderWithProviders`, or `retry: false` on your client    |
| Shared `QueryClient` across tests           | A fresh one per test; its cache leaks otherwise            |
| `vi.mock` inside `describe`                 | Top level of the file                                      |
| Asserting `useState` values                 | Assert what the DOM shows                                  |
| Mocking the component under test            | Mock Clerk and the API client only                         |

## When in doubt

Render it as the app does, do what a user does, assert what a user sees.
