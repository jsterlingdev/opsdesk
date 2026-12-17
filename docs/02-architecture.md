# System Architecture

## 1. Overview

OpsDesk is a single Next.js (App Router) application. Server Components read data directly through the service layer; browser interactions call versioned JSON route handlers under `/api/v1`. All business rules live in framework-independent TypeScript modules under `src/server`, so they can be unit-tested without Next.js.

```mermaid
flowchart LR
    subgraph Browser
        UI[React UI<br/>Server + Client Components]
    end
    subgraph Next.js["Next.js app (Vercel or Docker)"]
        Proxy[proxy.ts<br/>optimistic session check]
        Pages[Server Components]
        API["/api/v1 route handlers<br/>Zod validation · authz · rate limit"]
        subgraph Core["src/server (framework-free)"]
            Services[Services<br/>tickets · assets · kb · metrics]
            Engine[Automation engine<br/>conditions · steps · retries · approvals]
            AI[AI gateway<br/>providers · retrieval · guards]
            Authz[Permissions]
            Audit[Audit log]
        end
        Store[(DataStore interface)]
    end
    subgraph Backends
        Mem[(In-memory demo store<br/>seeded synthetic data)]
        SB[(Supabase Postgres<br/>RLS policies)]
    end
    LLM[Anthropic / OpenAI<br/>optional]
    Diag[Python diagnostic utility<br/>runs on the endpoint]

    UI --> Proxy --> Pages
    UI --> API
    Pages --> Services
    API --> Authz
    API --> Services
    API --> Engine
    API --> AI
    Services --> Store
    Engine --> Store
    Engine --> Audit
    AI -->|optional| LLM
    Store --> Mem
    Store --> SB
    Diag -->|JSON report, uploaded by a technician| API
```

## 2. Runtime modes

| Mode | Selected when | Auth | Data |
|---|---|---|---|
| **Demo** | `NEXT_PUBLIC_SUPABASE_URL` is not set | HMAC-signed session cookie for three built-in demo accounts | In-memory store seeded with deterministic synthetic data; resets on restart or via Admin → Reset demo |
| **Supabase** | Supabase env vars are set | Supabase Auth (email + password) via `@supabase/ssr` cookies | Postgres with row-level security; the server uses the signed-in user's JWT for reads and writes |

AI provider is selected independently: `AI_PROVIDER=anthropic|openai|demo` (default `demo`, and the app falls back to `demo` when the chosen provider has no key).

## 3. Layers

```
src/
  app/                 Next.js routes (pages + /api/v1 handlers). Thin: parse → authorize → call service → respond.
  components/          UI primitives (ui/) and feature components.
  lib/                 Client-safe helpers: formatting, enums, Zod schemas shared by client and server.
  server/
    auth/              Session handling, current-user resolution, permission matrix.
    data/              DataStore interface, memory implementation, Supabase implementation, seed data.
    services/          Tickets, KB, assets, diagnostics import, metrics, notifications, audit.
    automation/        Engine, condition evaluator, action registry (real + simulated), built-in workflows, scheduler.
    ai/                Provider interface, Anthropic/OpenAI/demo providers, retrieval (BM25), guards, task prompts.
    http/              Route-handler helpers: error mapping, rate limiter, request parsing.
diagnostics/           Standalone Python utility (stdlib + optional psutil) and its tests.
supabase/              SQL migrations: schema, RLS policies, seed.
```

Rules:
- Every mutation goes through `server/services` or `server/automation`, which validate, authorize and write the audit log. Server components may read the store directly through the request context (`ctx.store`) for listing pages; in Supabase mode that store carries the user's JWT, so RLS still applies.
- `server/*` imports from `next/*` only in `server/auth/session.ts`, `server/data/index.ts` (cookies for the Supabase client) and `server/http/*`.
- The client bundle never imports `server/*`: every server module starts with `import "server-only"`, which fails the build if a client component pulls it in.
- `supabase/` also contains `scripts/seed-supabase.ts`'s counterpart helper migration; tests live in `tests/unit`, `tests/api` (route handlers with a cookie-jar double for `next/headers`) and `tests/e2e` (Playwright).

## 4. Data access abstraction

`DataStore` exposes typed tables (`tickets`, `assets`, `workflowRuns`, …) with a small query language: equality and `in` filters, case-insensitive text search across named columns, ordering, limit/offset. Two implementations:

- `MemoryStore` — arrays held on `globalThis` so they survive hot reloads; seeded lazily on first access (nothing runs at import time).
- `SupabaseStore` — maps the same query shape to PostgREST (`eq`, `in`, `or(ilike)`, `order`, `range`). Column names are snake_case in Postgres and camelCase in TypeScript; the store converts at the boundary.

Analytics are computed in the metrics service from bounded queries (last 90 days). That is the right trade-off at the target scale (tens of thousands of tickets); the next step would be Postgres views or materialized aggregates, noted in the README.

## 5. Automation engine

```mermaid
sequenceDiagram
    participant T as Technician
    participant API as /api/v1/workflows/:id/runs
    participant E as Engine
    participant A as Admin
    participant R as Action registry
    T->>API: POST {dryRun:false, input}
    API->>E: requestRun(workflow, input, user)
    E->>E: validate input schema, evaluate trigger conditions
    alt requires approval
        E-->>API: run{status: pending_approval}
        A->>API: POST /runs/:id/approve
        API->>E: approve(run, admin) — rejects if admin == requester
    end
    E->>R: execute steps in order
    loop each step
        R->>R: evaluate step.when, render params from context
        R-->>E: result | error (retry with backoff up to step.retries)
        E->>E: append run log (simulated flag on every external action)
    end
    E-->>API: run{status: succeeded | failed}
    E->>E: on failure: notify admins + requester, audit
```

- **Triggers.** `manual` (run button), `event` (`ticket.created`, `ticket.updated`, `diagnostic.imported`, `asset.alert`), `schedule` (`interval` in minutes or `weekly` day/hour). Events are dispatched synchronously after the originating write. Schedules are evaluated by `POST /api/v1/cron/tick`, called by Vercel Cron (or the admin "Run scheduler" button in the demo).
- **Conditions.** JSON tree: `{ all: [...] } | { any: [...] } | { not: ... } | { field, op, value }` with ops `eq, neq, gt, gte, lt, lte, contains, in, exists, matches`. Fields are dot paths into the run context. Pure function, fully unit-tested.
- **Templating.** Step params can reference context with `{{input.email}}` or `{{ticket.number}}`. Rendering is plain path lookup — no expression evaluation, so a crafted value cannot execute code.
- **Actions.** Each action declares an id, a Zod params schema, `kind: "internal" | "simulated"`, and `execute(params, ctx)`. Dry runs call `preview()` instead, which returns the planned change without writing.
- **Retries.** Per-step `retries` with exponential backoff (capped, in-request). A whole failed run can be retried from the UI, which creates a new attempt linked to the original.

## 6. AI gateway

```mermaid
flowchart TD
    In[Request: task + context] --> Guard[Guards<br/>length limits · injection scan · rate limit]
    Guard --> Ret[Retrieve top-k KB articles<br/>BM25 over title, tags, body]
    Ret --> Prompt[Build prompt<br/>system rules + delimited untrusted content]
    Prompt --> P{Provider}
    P -->|anthropic| C[Claude via official SDK<br/>structured output]
    P -->|openai| O[OpenAI via official SDK<br/>JSON schema output]
    P -->|demo| D[Deterministic heuristics<br/>keyword rules + retrieval]
    C & O & D --> V[Zod validation]
    V --> Post[Post-processing<br/>drop citations not in retrieved set<br/>drop workflow keys not in allowlist]
    Post --> Out[Typed result + provenance]
```

- Every call has a timeout (`AI_TIMEOUT_MS`, default 20 s) and falls back to the demo provider with a visible notice if the remote provider fails.
- The model only returns data. Nothing in a model response is executed.

## 7. Deployment

- **Vercel + Supabase**: set env vars from `.env.example`, run the SQL migrations in `supabase/migrations`, deploy. `vercel.json` registers the hourly cron for `/api/v1/cron/tick` (authenticated by `CRON_SECRET`).
- **Docker**: multi-stage `Dockerfile` builds a standalone Next.js server; `docker-compose.yml` runs it in demo mode on port 3000.

## 8. Key decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| In-memory demo store instead of requiring Supabase | Recruiters and reviewers can run or open the app with zero setup | Demo data resets on restart and is per-instance on serverless |
| Synchronous event dispatch and in-request retries | No queue infrastructure needed; easy to reason about and test | Long-running workflows would need a durable queue (documented upgrade path) |
| BM25 retrieval instead of embeddings | Works offline, deterministic, no vector DB; KB is small | Weaker on paraphrased queries |
| Cache Components disabled | Every page is per-user and permission-dependent; classic dynamic rendering is simpler and correct | Loses static-shell prerendering |
| Simulated external connectors | Safe to demo, honest about scope | Real integrations require Graph/Intune credentials and connector code |
