# ── Build stage ────────────────────────────────────────────
FROM node:23-alpine AS builder

WORKDIR /app

# Use domestic mirrors to speed up downloads (China network)
RUN sed -i 's#dl-cdn.alpinelinux.org#mirrors.ustc.edu.cn#g' /etc/apk/repositories

# Install build tools for node-pty (native module)
RUN apk add --no-cache python3 make g++

COPY package*.json ./

# Increase Node.js memory limit to prevent OOM during build
ENV NODE_OPTIONS=--max-old-space-size=4096
ENV NPM_CONFIG_REGISTRY=https://registry.npmmirror.com
RUN npm install --ignore-scripts && npm rebuild node-pty

COPY . .

# Dev/debug: set --build-arg VITE_AUTH_DISABLED=1 to bake an auth-free SPA
# (pair with runtime AUTH_DISABLED=1). Defaults to off for production builds.
ARG VITE_AUTH_DISABLED=""
ENV VITE_AUTH_DISABLED=${VITE_AUTH_DISABLED}

RUN npm run build && npm prune --omit=dev

# ── Runtime stage ─────────────────────────────────────────
FROM node:23-alpine

RUN sed -i 's#dl-cdn.alpinelinux.org#mirrors.ustc.edu.cn#g' /etc/apk/repositories

RUN apk add --no-cache dumb-init

WORKDIR /app

# Copy built artifacts and package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./

# Runtime dependencies only (build node-pty native module from source)
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
    && NPM_CONFIG_REGISTRY=https://registry.npmmirror.com npm install --omit=dev \
    && apk del .build-deps

# Non-root user for security
RUN addgroup -g 1001 -S nodejs && adduser -S hermes -u 1001
USER hermes

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:9000/health || exit 1

# Environment defaults (runtime ENV — can override at docker run)
ENV NODE_ENV=production \
    PORT=9000 \
    UPSTREAM=http://127.0.0.1:8653 \
    HOME=/home/hermes \
    HERMES_HOME=/home/hermes/.hermes

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server/index.js"]
