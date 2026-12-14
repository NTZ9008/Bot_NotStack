# ==========================================
# 🐳 Multi-stage Production Dockerfile — Bot_NotStack (NestJS API + Discord Bot + Built React SPA)
# ==========================================

FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache ca-certificates openssl fontconfig libstdc++ \
    && corepack enable \
    && corepack prepare pnpm@10.34.9 --activate

# ------------------------------------------
# 1) Builder: install full workspace deps & compile shared + backend + frontend
# ------------------------------------------
FROM base AS builder
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/frontend/package.json apps/frontend/package.json
COPY apps/backend/package.json apps/backend/prisma.config.ts ./apps/backend/
COPY apps/backend/scripts/generate-prisma.mjs ./apps/backend/scripts/generate-prisma.mjs
COPY apps/backend/prisma/schema.prisma ./apps/backend/prisma/schema.prisma

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/backend ./apps/backend
COPY apps/frontend ./apps/frontend

RUN pnpm build

# ------------------------------------------
# 2) Prod-deps: install production-only dependencies for @notstack/backend & @notstack/shared
# ------------------------------------------
FROM base AS prod-deps
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/frontend/package.json apps/frontend/package.json
COPY apps/backend/package.json apps/backend/prisma.config.ts ./apps/backend/
COPY apps/backend/scripts/generate-prisma.mjs ./apps/backend/scripts/generate-prisma.mjs
COPY apps/backend/prisma/schema.prisma ./apps/backend/prisma/schema.prisma

RUN pnpm --filter '@notstack/backend...' install --frozen-lockfile --prod \
    && mkdir -p apps/backend/node_modules packages/shared/node_modules \
    && rm -rf apps/backend/src

# ------------------------------------------
# 3) Runtime: minimal hardened non-root image with tini PID 1 & native HTTP HEALTHCHECK
# ------------------------------------------
FROM node:24-alpine AS runtime
RUN apk add --no-cache ca-certificates openssl fontconfig libstdc++ tini

WORKDIR /app

COPY --from=prod-deps /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=prod-deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=prod-deps /app/apps/backend/package.json /app/apps/backend/prisma.config.ts ./apps/backend/
COPY --from=prod-deps /app/apps/backend/node_modules ./apps/backend/node_modules

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/backend/prisma ./apps/backend/prisma
COPY --from=builder /app/apps/backend/dist ./apps/backend/dist
COPY --from=builder /app/apps/frontend/dist ./apps/frontend/dist

RUN mkdir -p /app/logs && chown -R node:node /app/logs

ENV NODE_ENV=production \
    PORT=3035 \
    LOG_DIR=/app/logs \
    FRONTEND_DIST=/app/apps/frontend/dist

USER node
WORKDIR /app/apps/backend
EXPOSE 3035

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
    CMD node -e "const p=process.env.PORT||3035;fetch('http://127.0.0.1:'+p+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
