---
name: frontend-data-fetching
description: Use when fetching, caching or mutating server data in the PrepAI ui/ app — useApiClient, the ky client and Clerk token, service/api/ endpoint functions, Reader and Command hooks in logic/, TanStack Query useQuery/useMutation, query keys, retries, loading/error/empty states, or replacing a direct fetch call. Frontend only; the endpoints themselves are designed with api-design.
---

# Frontend Data Fetching

How `ui/` talks to the backend: one client, one cache, one place per concern. Component and file conventions are `react-developer`; testing a fetching component is `frontend-testing`. Endpoint shapes come from `routes/<name>-api-spec.md`.

## The moving parts

Per ADR-0009 and `docs/architecture/frontend-refactor.md`:

- **`service/api/`** holds `createApiClient()` (`apiClient.ts`): a `ky` instance prefixed with `${API_BASE_URL}/api/v1` (`API_BASE_URL` is `VITE_API_BASE_URL` from `@/core`, default `http://localhost:3000`). Its `beforeRequest` hook sets `Authorization: Bearer …` from the session token; `throwHttpErrors` is on, so a non-2xx response **throws** a ky `HTTPError`, and `getHttpStatus(error)` reads its status. Endpoint functions live beside it, one `<resource>.api.ts` per resource (`getMe`, `getSettings`, `updateSettings`, …); they take the client as their first argument and return the parsed `IApiEnvelope<TData>` (`success`, `message`, `data`).
- **`logic/api/useApiClient()`** builds that client with the token getter from `@/service/auth`. It is the only way a hook gets a client.
- **`logic/<resource>/`** holds the Readers (`use<Thing>Reader`, a `useQuery` wrapper) and Commands (`use<Thing>Command`, a `useMutation` wrapper), each returning the TanStack result unchanged, plus the key factory `<resource>.keys.ts`.
- **Pages** call Readers and Commands only, never `service/api`; **components** never fetch.
- **Providers** (`app/AppProviders.tsx`, outermost first): `AuthProvider` (Clerk, from `@/service/auth`) → Redux `Provider` → `QueryClientProvider` (`createQueryClient()` in `logic/queryClient.ts`) → `BrowserRouter`.

## Non-negotiable rules

1. **Every server call goes through `useApiClient()`** and a `service/api` endpoint function. Never `fetch` or `ky` directly in a component, page or hook.
2. **Server data is TanStack Query**, not `useEffect` + `useState`: reads are Readers (`useQuery`), writes are Commands (`useMutation`).
3. **Never touch the token.** No `getToken()` in a page, no hand-built `Authorization` header, nothing in Redux or `localStorage`. The client attaches it.
4. **Query keys come from one factory per resource**: hierarchical arrays that include every parameter, including the Clerk user ID for user-owned data (so cached data never survives an account switch). No inline key arrays.
5. **Gate queries on the session.** `enabled: isLoaded && isSignedIn` (from `useSessionReader()`), so no request is sent before the token exists.
6. **A mutation refreshes what it changed.** In `onSuccess`, `invalidateQueries({ queryKey })` for every key the write affects. Use an optimistic update only with a rollback in `onError`.
7. **Every request renders three states:** loading (`isPending`), error (`isError`) and empty. A screen with only the happy path is incomplete.
8. **Branch on status, not message text.** Use `getHttpStatus(error)`; show the server's `message` as display text. A 401 is handled by the Clerk gating (`ProtectedRoute`); do not retry it.
9. **Do not copy server data into Redux.** Redux is for client-owned state (sidebar, modal, theme, toasts). The query cache is the store for server state.
10. **No `console.log` of responses or tokens.** Surface a failure to the user (`ui-developer` § Failure handling), not to the console.
11. **Type the response.** Use `IApiEnvelope<T>` with a per-resource type from the route spec, declared in `@/core`. Do not scatter casts at call sites.

## The pattern

```ts
// logic/user/user.keys.ts
const ROOT_KEY = ['prepai', 'users'] as const;

export const userKeys = {
  all: ROOT_KEY,
  me: (userId: string) => [...ROOT_KEY, userId, 'me'] as const,
  settings: (userId: string) => [...ROOT_KEY, userId, 'settings'] as const,
};
```

```ts
// logic/user/useSettingsReader.ts
export const useSettingsReader = (): UseQueryResult<IUserSettings | null, Error> => {
  const api = useApiClient();
  const { isLoaded, isSignedIn, user } = useSessionReader();
  const userId = user?.id ?? '';

  return useQuery<IUserSettings | null, Error>({
    queryKey: userKeys.settings(userId),
    queryFn: async () => (await getSettings(api)).data,
    enabled: isLoaded && isSignedIn && Boolean(userId),
  });
};
```

```ts
// logic/user/useUpdateSettingsCommand.ts
export const useUpdateSettingsCommand = (): UseMutationResult<
  IUserSettings,
  Error,
  IUpdateSettingsBody
> => {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const { user } = useSessionReader();
  const userId = user?.id ?? '';

  return useMutation<IUserSettings, Error, IUpdateSettingsBody>({
    mutationFn: async (body) => (await updateSettings(api, body)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userKeys.settings(userId) }),
  });
};
```

The page renders the Reader's `isPending`, `isError` and data, and calls the Command's `mutate(body)`.

## Retries and global errors

`createQueryClient()` retries server errors and network failures up to two times and never retries a 4xx. It also reports query errors (when no cached data is on screen) and every mutation error through the app's toast. Keep both policies central; set `retry: false` only on a query where repeating the request is specifically undesirable. Server error details are mapped centrally (the `beforeError` hook in `apiClient.ts`, then `utils/apiErrorMessage.ts`), with a safe fallback when the response body is malformed; extend those rather than parsing errors at a call site.

## Common mistakes

| Mistake                                                | Fix                                               |
| ------------------------------------------------------ | ------------------------------------------------- |
| `fetch(url, { headers: { Authorization } })` in a page | A Reader or Command over a `service/api` function |
| `useEffect(() => { load() }, [])` for server data      | A Reader (`useQuery`)                             |
| A page importing from `@/service/api`                  | Call a Reader or Command from `@/logic`           |
| A query that fires before Clerk is ready               | `enabled: isLoaded && isSignedIn`                 |
| `queryKey: ['me']` typed in three files                | One key factory                                   |
| A mutation that leaves a stale list on screen          | `invalidateQueries` the affected keys             |
| `catch (e) { console.error(e) }`                       | Show an inline error; clear the loading state     |
| Branching on `error.message === 'Not found'`           | Branch on `getHttpStatus(error)`                  |
| Copying the fetched user into Redux                    | Read it from the query cache                      |

## When in doubt

Read with a Reader, write with a Command, name the key once, and render all three states. `logic/user/` is the reference.
