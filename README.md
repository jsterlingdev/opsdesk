# OpsDesk

An IT operations platform for a small internal IT team: help desk with SLAs, knowledge base, asset inventory, device diagnostics, a workflow engine with approvals, and an AI assistant that cites its sources and cannot act on its own.

It runs with zero configuration. With no environment variables set, OpsDesk starts in demo mode with a seeded dataset for a fictional 300-person company (Northwind), demo sign-in for each role, and an offline AI model. Add Supabase keys for persistent Postgres storage with row-level security; add an Anthropic or OpenAI key for real language-model output.

![Dashboard](docs/screenshots/dashboard-light.png)

## What it does

**Help desk.** Tickets with priority-based SLA targets (response and resolution), at-risk and breached states, search, filters and sorting, an activity timeline with internal notes, and duplicate detection while a ticket is being written. Resolving a ticket requires resolution notes.

**AI assist on tickets.** Classify, summarize, suggest troubleshooting steps, and draft a reply. Every answer is schema-validated, cites the knowledge base articles it used, states its confidence and what it is unsure about, and is labeled with the model that produced it. Nothing the AI returns is applied without a person clicking.

**Knowledge base.** 19 original articles covering common internal IT problems (DNS, VPN, MFA, Outlook, printers, Windows Update and more), with a Markdown editor. Retrieval uses BM25, so the demo works without embeddings.

**Assets.** Device inventory with owners, warranty, health and maintenance history. CSV import with row-level validation and a preview, and CSV export with spreadsheet formula injection neutralized.

**Diagnostics.** A Python utility collects a read-only health snapshot of a Windows, macOS or Linux device after asking for consent. Importing the JSON scores the device, records findings, updates the asset and can trigger workflows. See [diagnostics/README.md](diagnostics/README.md).

**Automation.** A workflow engine with manual, event and schedule triggers, conditions, templated parameters, dry runs, approval by a second person, retries with backoff for transient failures, per-step logs and failure notifications. Nine workflows are built in:

| Workflow | Trigger | Approval |
| --- | --- | --- |
| New employee onboarding | Manual | Required |
| Employee offboarding | Manual | Required |
| Password reset request processing | Ticket created (account category, mentions a password reset, not a lockout) | Required |
| Software installation request | Ticket created (software category, an install request) | Not required; licensed or uncatalogued software goes to a person for review |
| Low disk space notification | Diagnostic imported (system drive under 15% free) | Not required |
| Unhealthy device alert | Diagnostic imported (health score under 60) | Not required |
| Account lockout resolution | Ticket created (account or security category, mentions a lockout) | Required |
| Automatic ticket escalation | Hourly | Not required |
| AI-generated weekly IT report | Mondays 08:00 UTC | Not required |

Steps that would touch an external system (directory, Microsoft 365, Intune, email) are **simulated**: they validate their input, log exactly what they would do, and are labeled `SIMULATED` everywhere they appear. Steps that change OpsDesk's own data (tickets, notifications, reports) are real. Each step lists its target system. The full list is in [docs/08-implemented-vs-simulated.md](docs/08-implemented-vs-simulated.md).

**AI assistant.** A chat for troubleshooting questions, optionally scoped to a ticket or a diagnostic report. Suggested workflows come only from the list of enabled workflows and open the normal run form, so approval rules still apply.

**Security.** Three roles (admin, technician, viewer) enforced in every API route and again by Postgres row-level security. Audit log of every change and every AI request. Zod validation on all input, rate limits, prompt-injection detection and secret redaction before text reaches a model, security headers, and no secrets in the browser. See the [threat model](docs/05-threat-model.md).

| | |
| --- | --- |
| ![Ticket with AI troubleshooting](docs/screenshots/ticket-detail.png) | ![Workflow dry run](docs/screenshots/workflow-dry-run.png) |
| ![Diagnostic import](docs/screenshots/diagnostics.png) | ![AI assistant](docs/screenshots/assistant.png) |
| ![Automation](docs/screenshots/automation.png) | ![Dark theme](docs/screenshots/dashboard-dark.png) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js pages<br/>React server + client components]
  end
  subgraph Server["Next.js server (Node)"]
    Proxy[proxy.ts<br/>session refresh, redirects]
    API["/api/v1 route handlers<br/>parse → authorize → service"]
    Services[Services<br/>tickets · KB · assets · diagnostics · metrics · audit]
    Engine[Automation engine<br/>conditions · templates · retries · approvals]
    AI[AI gateway<br/>guards · retrieval · structured output]
    Store[(DataStore interface)]
  end
  Diag[opsdesk_diag.py<br/>on the user's device] -- JSON report --> UI
  UI --> Proxy --> API --> Services --> Store
  API --> Engine --> Store
  Services -- events --> Engine
  API --> AI
  AI -- optional --> LLM[Anthropic / OpenAI]
  Store --> Mem[In-memory demo store]
  Store --> SB[(Supabase Postgres + RLS)]
  Cron[Vercel Cron / any scheduler] -- Bearer CRON_SECRET --> API
```

```mermaid
sequenceDiagram
  actor Tech as Technician
  actor Admin
  participant API
  participant Engine
  participant Store
  Tech->>API: POST /workflows/{id}/runs {dryRun: true}
  API->>Engine: validate input, render every step
  Engine-->>Tech: preview (nothing executed)
  Tech->>API: POST /workflows/{id}/runs {dryRun: false}
  Engine->>Store: run = pending_approval, requestedBy = Tech
  Admin->>API: POST /runs/{id}/approve
  API->>Engine: approver ≠ requester (also a DB CHECK)
  loop each step
    Engine->>Engine: execute, retry transient errors with backoff
    Engine->>Store: append step log
  end
  Engine->>Store: succeeded / failed + notification + audit entry
```

More detail: [architecture](docs/02-architecture.md), [data model](docs/03-data-model.md), [API](docs/04-api.md).

## Quick start

Requirements: Node.js 20.9+ (24 recommended), npm. Python 3.10+ only for the diagnostic utility.

```powershell
git clone https://github.com/jsterlingdev/opsdesk.git
cd opsdesk
npm install
npm run dev
```

Open http://localhost:3000 and pick a demo account. Admin can approve runs, read the audit log and reset the demo data; technician can work tickets and request runs; viewer is read-only.

Demo data lives in memory and resets when the server restarts (or from **System → Reset demo data**).

### Optional: real AI output

```powershell
Copy-Item .env.example .env.local
# then set AI_PROVIDER=anthropic and ANTHROPIC_API_KEY (or AI_PROVIDER=openai and OPENAI_API_KEY)
```

The Anthropic provider uses `claude-opus-5-5` with structured output and server-side model fallback enabled. Any provider error or timeout falls back to the offline demo model, and the response says so.

### Optional: Supabase

See [docs/07-deployment.md](docs/07-deployment.md) for the full setup: run the three migrations, set the keys, and run `npm run seed:supabase`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate Next.js route types, then `tsc --noEmit` |
| `npm test` | Vitest: unit tests and API route tests (91 tests) |
| `npm run test:e2e` | Playwright against the production build (run `npm run build` first) |
| `npm run test:py` | Python tests for the diagnostic utility |
| `npm run seed:supabase` | Create demo users and seed a Supabase project |
| `npm run screenshots` | Regenerate the README screenshots from a running instance |

## Project layout

```
src/app/            Pages and /api/v1 route handlers
src/components/     UI primitives, charts, app shell
src/lib/            Client-safe types, Zod schemas, SLA and formatting helpers
src/server/         Auth, data stores, services, automation engine, AI gateway
supabase/           SQL migrations: schema, RLS policies, seed helper
diagnostics/        Python diagnostic utility and its tests
scripts/            Supabase seed and screenshot scripts
tests/              Unit, API and end-to-end tests
docs/               Requirements, architecture, data model, API, threat model, guides
```

## Documentation

1. [Product requirements](docs/01-product-requirements.md)
2. [Architecture](docs/02-architecture.md)
3. [Data model](docs/03-data-model.md)
4. [API reference](docs/04-api.md)
5. [Threat model](docs/05-threat-model.md)
6. [Milestones and test plan](docs/06-milestones-and-testing.md)
7. [Deployment and troubleshooting](docs/07-deployment.md)
8. [Implemented vs. simulated](docs/08-implemented-vs-simulated.md)
9. [Interview guide](docs/09-interview-guide.md)

## Limitations

- Integrations with Entra ID, Microsoft 365, Intune and email are simulated. The action registry is the seam where real Microsoft Graph calls would go.
- The rate limiter is in memory per server instance. On multi-instance hosting it should move to Redis or Upstash; the interface would not change.
- Demo mode keeps data in memory, so it is shared by everyone using one server and lost on restart.
- The Docker image is defined but was not built in the original development environment; CI does not build it yet.

## License

[MIT](LICENSE)
