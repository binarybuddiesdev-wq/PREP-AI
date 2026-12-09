# syntax=docker/dockerfile:1.7
#
# One image for both the API and the BullMQ worker. The command decides which
# process runs (see docs/adr/0015-container-images-and-cd.md):
#   API    -> node dist/main.js           (default CMD)
#   Worker -> node dist/worker.main.js    (override CMD)
#
# Build from the server/ directory:  docker build -t prepai-server server

ARG NODE_VERSION=22

# ── build: full dependencies, Prisma clients, TypeScript compile ──────────
FROM node:${NODE_VERSION}-bookworm-slim AS build
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
  pnpm install --frozen-lockfile

COPY prisma ./prisma
RUN pnpm prisma:generate

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
# tsc emits only TypeScript output. The generated PostgreSQL client is plain JS
# plus a native query engine, so copy it next to the compiled code that imports
# it (../../generated/postgresql-client from dist/modules/*).
RUN pnpm build && cp -R src/generated dist/generated

# Drop devDependencies; the generated Prisma clients stay (they live inside
# the installed @prisma/client package and under src/generated -> dist).
RUN pnpm prune --prod

# ── runtime: no build tooling, non-root user ──────────────────────────────
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=3000
WORKDIR /app

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
# RLS and audit SQL are applied by the deploy pipeline, not at runtime, but
# shipping them keeps image and policy revisions together.
COPY --chown=node:node prisma ./prisma

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
