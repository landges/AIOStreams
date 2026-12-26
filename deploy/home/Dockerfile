FROM node:24.18.1-slim AS web
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY patches ./patches
COPY packages/core/package.json ./packages/core/
COPY packages/ui/package.json ./packages/ui/
COPY packages/web/package.json ./packages/web/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @aiostreams/web --filter @aiostreams/ui
COPY tsconfig.*json ./
COPY packages/core/src ./packages/core/src
COPY packages/ui ./packages/ui
COPY packages/web ./packages/web
COPY packages/frontend/public ./packages/frontend/public
COPY resources ./resources
ARG SOURCE_COMMIT
RUN pnpm --config.verify-deps-before-run=false -F @aiostreams/web build && test -s packages/web/dist/index.html

FROM ghcr.io/viren070/aiostreams:v2.39.3@sha256:64e22915c03535155aae11b11f8b9cd9e2560d8278a3854f5ca639f0836cced5
ARG SOURCE_COMMIT
LABEL org.opencontainers.image.revision=$SOURCE_COMMIT
COPY deploy/home/patch-images.cjs /tmp/patch-images.cjs
RUN ["/nodejs/bin/node", "/tmp/patch-images.cjs"]
RUN ["/nodejs/bin/node", "--check", "/app/packages/server/dist/routes/jellyfin/images.js"]
COPY deploy/home/invitations/ /app/packages/server/dist/invitations/
RUN ["/nodejs/bin/node", "/app/packages/server/dist/invitations/install.mjs"]
COPY deploy/home/collect-search.mjs /app/packages/core/dist/builtins/prowlarr/collect-search.mjs
COPY deploy/home/patch-search.cjs /tmp/patch-search.cjs
RUN ["/nodejs/bin/node", "/tmp/patch-search.cjs"]
RUN ["/nodejs/bin/node", "--check", "/app/packages/core/dist/builtins/prowlarr/addon.js"]
COPY --from=web /build/packages/web/dist/ /app/packages/web/dist/
