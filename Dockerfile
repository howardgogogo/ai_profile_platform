# ── Build stage ────────────────────────────────────────────
FROM node:23-bookworm AS builder

WORKDIR /app

# Install build tools for node-pty (native module)
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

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
FROM node:23-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends dumb-init wget \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy built artifacts and package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./

# Runtime dependencies only (build node-pty native module from source)
RUN NPM_CONFIG_REGISTRY=https://registry.npmmirror.com npm install --omit=dev

# Non-root user for security
RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs -m hermes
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
