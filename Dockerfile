# ── Build stage ────────────────────────────────────────────
FROM node:23-alpine AS builder

WORKDIR /app

# Install build tools for node-pty (native module)
RUN apk add --no-cache python3 make g++

COPY package*.json ./

# Increase Node.js memory limit to prevent OOM during build
ENV NODE_OPTIONS=--max-old-space-size=4096
RUN npm install --ignore-scripts && npm rebuild node-pty

COPY . .

RUN npm run build && npm prune --omit=dev

# ── Runtime stage ─────────────────────────────────────────
FROM node:23-alpine

RUN apk add --no-cache dumb-init

WORKDIR /app

# Copy built artifacts and package.json
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./

# Runtime dependencies only
RUN apk add --no-cache node-pty \
    && npm install --omit=dev --ignore-scripts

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
