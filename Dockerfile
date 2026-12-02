# syntax=docker/dockerfile:1
# ded-cms: one image for development (target "dev") and production (target "prod").

FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

# ---------- development: source is bind-mounted, see docker-compose.yml ----------
FROM base AS dev
ENV NEXT_TELEMETRY_DISABLED=1
CMD ["sh", "-c", "pnpm install --frozen-lockfile && pnpm dev"]

# ---------- production build ----------
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/core/package.json packages/core/
COPY apps/example/package.json apps/example/
RUN pnpm install --frozen-lockfile
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Only `next build`: the image build has no database. Migrations run in the "migrate" service of
# docker-compose.prod.yml, before the app starts (`ded-cms migrate`, from this stage).
RUN pnpm --filter example exec next build

# ---------- production runtime ----------
FROM node:22-alpine AS prod
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 MEDIA_DIR=/data/uploads
RUN addgroup -S app && adduser -S app -G app && mkdir -p /data/uploads && chown -R app:app /data
COPY --from=build --chown=app:app /app/apps/example/.next/standalone ./
COPY --from=build --chown=app:app /app/apps/example/.next/static ./apps/example/.next/static
COPY --from=build --chown=app:app /app/apps/example/public ./apps/example/public
USER app
EXPOSE 3000
CMD ["node", "apps/example/server.js"]
