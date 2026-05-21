# CLAUDE.md — Hermes Web UI Development Guide

## Git Repository

- **Remote:** `git@gitee.com:turtle2026/hermes-web-ui.git`
- **Default branch:** `master`
- **Behavior:** Every meaningful change should be committed and pushed to this repository.

---

Hermes Web UI is a web dashboard for [Hermes Agent](https://github.com/EKKOLearnAI/hermes-web-ui), a multi-platform AI chat system. It provides session management, scheduled jobs, usage analytics, model configuration, channel management (Telegram, Discord, Slack, WhatsApp, etc.), an integrated terminal, and a streaming chat interface.

**Tech stack:**

- **Frontend:** React 19 (Hooks, TypeScript), Vite, Tailwind CSS, React Router v7, Socket.IO Client
- **Backend:** Koa 2, @koa/router v15+, node-pty (WebSocket terminal), reverse proxy to Hermes gateway, Socket.IO server
- **Language:** TypeScript (strict mode), single package (no workspaces)

---

## Development Commands

```bash
npm run dev           # Start both server (nodemon) and client (Vite) concurrently
npm run dev:client    # Vite dev server only (proxies API to backend on 9000)
npm run dev:server    # nodemon + ts-node for server only
npm run build         # Type-check (tsc) -> Vite build -> esbuild server bundle
npm run preview       # Preview production build with Vite
npm run test          # Run tests (vitest)
npm run test:watch    # Run tests in watch mode
npm run test:coverage # Run tests with coverage report
```

- **Client dev port:** 5173 (Vite dev server proxies `/api`, `/v1`, `/health`, `/upload`, `/webhook` to `http://127.0.0.1:9000`)
- **Server default port:** 9000
- **Prerequisite:** `hermes` CLI must be installed and on `$PATH` (the server wraps it via `child_process.execFile`)

---

## Project Structure

```
hermes-web-ui/
├── bin/                          # CLI entry point (bin/hermes-web-ui.mjs)
├── dist/                         # Build output
│   ├── client/                   # Vite frontend build
│   └── server/                   # esbuild server bundle
├── packages/
│   ├── client/src/               # React frontend
│   │   ├── components/           # React components
│   │   │   ├── Layout.tsx       # Main layout wrapper
│   │   │   ├── Sidebar.tsx      # Navigation sidebar
│   │   │   ├── TopBar.tsx        # Top navigation bar
│   │   │   ├── AIStaffCarousel.tsx  # AI employee carousel
│   │   │   ├── QuickChatInput.tsx   # Quick chat input component
│   │   │   ├── SearchableSelect.tsx # Searchable dropdown
│   │   │   └── ...
│   │   ├── lib/                  # Utilities and API
│   │   │   ├── api.ts           # API client, auth, Socket.IO connection
│   │   │   └── slashCommands.ts # Slash command definitions
│   │   ├── pages/                # Page components
│   │   │   ├── Login.tsx        # Login page
│   │   │   ├── Dashboard.tsx    # Dashboard with AI staff carousel
│   │   │   ├── Chat.tsx          # Main chat interface
│   │   │   ├── Sessions.tsx      # Session management
│   │   │   ├── EmployeeForm.tsx  # Employee form page
│   │   │   ├── Channels.tsx      # Channel configuration
│   │   │   ├── AIModels.tsx      # AI model settings
│   │   │   ├── CronJobs.tsx       # Scheduled jobs
│   │   │   ├── Terminal.tsx       # WebSocket terminal
│   │   │   └── ...
│   │   ├── store/                # Client state utilities
│   │   │   └── agents.ts         # Agent-related utilities (NOT a state management library)
│   │   ├── types/                # TypeScript type definitions
│   │   │   ├── agent.ts          # Agent types
│   │   │   └── aistaff.ts        # AI staff types
│   │   └── App.tsx               # Root component with routing
│   └── server/src/               # Koa BFF server
│       ├── controllers/          # Request handlers (thin routes delegate to controllers)
│       │   ├── health.ts         # Health check
│       │   └── hermes/           # Hermes-specific controllers
│       │       ├── sessions.ts   # Session CRUD
│       │       ├── profiles.ts   # Profile management
│       │       ├── config.ts     # App config read/write
│       │       ├── gateways.ts   # Gateway management
│       │       ├── memory.ts     # Memory CRUD
│       │       ├── employees.ts  # Employee management
│       │       ├── cron-history.ts  # Cron job history
│       │       ├── adapter.ts    # MCP adapter
│       │       ├── codex-auth.ts # Codex authentication
│       │       ├── copilot-auth.ts  # Copilot authentication
│       │       ├── download.ts   # File download
│       │       ├── group-chat.ts # Group chat Socket.IO
│       │       ├── dingtalk-webhook.ts  # DingTalk integration
│       │       └── mcp.ts        # MCP server stubs
│       ├── routes/               # Route modules
│       │   ├── index.ts          # Route registration
│       │   ├── health.ts         # Health route
│       │   └── hermes/           # Hermes-specific routes (thin wrappers)
│       │       ├── sessions.ts   # Session routes
│       │       ├── profiles.ts   # Profile routes
│       │       ├── gateways.ts   # Gateway routes
│       │       ├── terminal.ts   # WebSocket terminal (node-pty)
│       │       ├── proxy.ts      # Reverse proxy routes + middleware
│       │       ├── proxy-handler.ts  # Proxy forwarding logic
│       │       ├── employees.ts  # Employee routes
│       │       ├── cron-history.ts  # Cron history routes
│       │       ├── download.ts   # Download routes
│       │       ├── dingtalk.ts   # DingTalk routes
│       │       ├── codex-auth.ts # Codex auth routes
│       │       ├── copilot-auth.ts  # Copilot auth routes
│       │       └── mcp.ts        # MCP routes
│       ├── services/             # Business logic
│       │   ├── auth.ts           # Auth middleware & token management
│       │   ├── config.ts         # Server configuration
│       │   ├── logger.ts         # Pino logger
│       │   ├── shutdown.ts       # Graceful shutdown handler
│       │   └── hermes/           # Hermes-specific services
│       │       ├── hermes-cli.ts     # Hermes CLI wrapper
│       │       ├── hermes.ts         # Hermes gateway helpers
│       │       ├── gateway-manager.ts  # Gateway process management
│       │       ├── chat-run-socket.ts  # Socket.IO chat handler
│       │       └── sessions-db.ts    # SQLite-based session database
│       ├── shared/providers.ts   # Provider model catalogs
│       └── index.ts              # Bootstrap, middleware setup, SPA fallback
├── scripts/                      # Build scripts
│   ├── build-server.mjs          # esbuild server bundling
│   ├── generate-openapi.mjs      # OpenAPI spec generation
│   └── setup.sh                  # Setup script
├── tests/                        # Test files
│   ├── client/                   # Frontend tests
│   └── server/                   # Backend tests
├── package.json                  # Single package — no workspaces
├── vite.config.ts                # Vite config (port 5173, proxy to 9000)
├── vitest.config.ts              # Vitest test configuration
└── tsconfig.json                 # Root tsconfig
```

---

## Frontend Conventions

### React Components

All components use React 19 with Hooks and TypeScript:

```tsx
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

interface Props {
  title: string
}

export function MyComponent({ title }: Props) {
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    // effect
  }, [])

  return (
    <div className="p-4">
      <h1>{title}</h1>
    </div>
  )
}
```

Key patterns:
- Use `className` with Tailwind CSS for styling
- Toast notifications via `ToastProvider` context
- No built-in state management library — use React `useState`/`useReducer` directly

### Client State

The client uses plain React state (`useState`, `useReducer`) for local state management. There is no external state management library like Zustand, Redux, or Pinia.

```tsx
// Simple local state example
const [agents, setAgents] = useState<Agent[]>([])
```

### API Layer (`packages/client/src/lib/api.ts`)

Provides:
- `request<T>()` — typed fetch wrapper with auth headers
- `sendChatMessage()` — Socket.IO based chat with promise interface
- `connectChatSocket()` — Socket.IO connection management
- Auth token management via `localStorage`

### Socket.IO Chat Flow

1. `connectChatSocket(profile?)` — connects to Socket.IO server with profile routing
2. `sendChatMessage(sessionKey, message, profile, options?)` — sends message, returns Promise
3. Server `chat-run-socket.ts` handles `run` event, forwards to upstream Hermes gateway
4. Events stream back: `run.started`, `message.delta`, `run.completed`, `run.failed`, `run.error`

---

## Backend Conventions

### Architecture: Routes + Controllers

The backend follows a **thin-router, fat-controller** pattern:

- **Routes** (`routes/`) — define URL-to-handler mappings, delegate to controller functions
- **Controllers** (`controllers/`) — contain the actual request handling logic
- **Services** (`services/`) — reusable business logic, CLI wrappers, utilities

### Koa Server (`packages/server/src/index.ts`)

The server bootstraps in `bootstrap()`:
1. Creates data/upload directories
2. Gets auth token
3. Creates Koa app, initializes gateway manager
4. Registers CORS, body parser
5. Registers all routes via `registerRoutes()` (public routes → dingtalk routes → auth middleware → protected routes)
6. Registers proxy middleware (catch-all for unmatched `/api/hermes/*` and `/v1/*`)
7. Serves static SPA files with fallback to `index.html`
8. Starts server, sets up Socket.IO handler
9. Binds graceful shutdown handler

### Route Registration (`packages/server/src/routes/index.ts`)

All routes are registered in a specific order:
1. **Public routes** (no auth): health, webhook, dingtalk
2. **Auth middleware** (`requireAuth`)
3. **Protected routes**: upload, session, profile, skill, memory, model, provider, config, log, gateway, weixin, proxy, employees, cron-history, download, codex-auth, copilot-auth, mcp

### Reverse Proxy

Unmatched `/api/hermes/*` and `/v1/*` requests are forwarded to the upstream Hermes gateway. Path rewriting in `proxy-handler.ts`:

- `/api/hermes/v1/*` → `/v1/*` (upstream uses `/v1/` prefix)
- `/api/hermes/*` → `/api/*` (upstream uses `/api/` prefix)

### Hermes CLI Wrapper (`packages/server/src/services/hermes/hermes-cli.ts`)

All Hermes interactions go through `child_process.execFile('hermes', [...args])`. Each function wraps a CLI subcommand.

### Auth Middleware (`packages/server/src/services/auth.ts`)

- Token stored in `~/.hermes-web-ui/.token` (auto-generated on first run), or set via `AUTH_TOKEN` env var
- Auth disabled when `AUTH_DISABLED=1`
- Applied globally after public routes (health, webhook, dingtalk are registered before auth middleware)
- Accepts `Authorization: Bearer <token>` header or `?token=<token>` query param
- Supports user authentication tokens for additional security layers

---

## Build System

- **Vite** builds the frontend: root is project root, output goes to `dist/client`
- **esbuild** bundles the server via `scripts/build-server.mjs`: output goes to `dist/server`
- **tsc** type-checks both client and server
- Path alias: `@` maps to `packages/client/src`
- Build command: `tsc && vite build && node scripts/build-server.mjs`
- TypeScript strict mode enabled

---

## Environment Variables

| Variable | Description |
|---|---|
| `AUTH_DISABLED` | Set to `1` or `true` to disable auth |
| `AUTH_TOKEN` | Custom auth token (overrides auto-generated token) |
| `PORT` | Server listen port (default `9000`) |
| `UPSTREAM` | Hermes gateway URL (default `http://127.0.0.1:8642`) |
| `UPLOAD_DIR` | Custom upload directory path (default OS temp dir) |
| `CORS_ORIGINS` | CORS origin configuration (default `*`) |
| `HERMES_BIN` | Custom path to hermes CLI binary |

---

## Key Patterns

### Chat Streaming

Chat uses Socket.IO for bidirectional communication with server-side streaming to Hermes gateway:

- Client: `sendChatMessage()` in `api.ts` — emits `run` event, listens for `run.started`, `message.delta`, `run.completed`, `run.failed`, `run.error`
- Server: `chat-run-socket.ts` — receives `run`, calls Hermes gateway `/v1/runs`, streams events back via Socket.IO
- Upstream events from Hermes gateway arrive via EventSource, are forwarded to all connected Socket.IO clients

### WebSocket Terminal

Terminal uses a raw WebSocket at `/api/hermes/terminal` with JSON control messages. Uses `node-pty` for pseudo-terminal on server, `@xterm/xterm` for frontend rendering.

---

## Testing

Tests use **Vitest**:

```bash
npm run test          # Run all tests once
npm run test:watch    # Run tests in watch mode
npm run test:coverage # Run tests with coverage report
```

Test files live in `tests/client/` and `tests/server/`. Configuration is in root `vitest.config.ts`.
