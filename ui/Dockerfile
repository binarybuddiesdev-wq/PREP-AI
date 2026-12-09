# syntax=docker/dockerfile:1.7
#
# Static SPA served by nginx. Vite inlines VITE_* values at build time, so the
# publishable Clerk key and API URL are build arguments (both are public).
#
# Build from the ui/ directory:
#   docker build -t prepai-ui \
#     --build-arg VITE_API_BASE_URL=https://api.example.com \
#     --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_live_xxx ui

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-alpine AS build
RUN corepack enable
WORKDIR /app/ui

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
  pnpm install --frozen-lockfile

COPY . .

ARG VITE_API_BASE_URL
ARG VITE_CLERK_PUBLISHABLE_KEY
# vite.config.ts reads envDir '..', so write the values where it looks.
RUN printf 'VITE_API_BASE_URL=%s\nVITE_CLERK_PUBLISHABLE_KEY=%s\n' \
  "$VITE_API_BASE_URL" "$VITE_CLERK_PUBLISHABLE_KEY" > /app/.env \
  && pnpm build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/ui/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/nginx-health >/dev/null || exit 1
