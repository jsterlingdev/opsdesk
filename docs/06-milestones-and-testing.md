# Implementation Milestones and Testing Strategy

## Milestones

| # | Milestone | Exit criteria |
|---|---|---|
| M1 | Planning docs | PRD, architecture, data model, API, threat model, this plan |
| M2 | Foundation | Types, Zod schemas, DataStore (memory + Supabase), seed data, SQL migrations with RLS, auth (demo + Supabase), permissions, audit, app shell with theme and navigation |
| M3 | Help desk + KB | Ticket list/detail/create with filters, SLA, comments, timeline, duplicates; KB list/detail/editor; ticket–article links |
| M4 | Assets + diagnostics | Asset inventory, detail, CSV import/export, maintenance; diagnostic import with health scoring and alerts; Python utility |
| M5 | Automation | Engine, conditions, templating, action registry, nine built-in workflows, approvals, retries, scheduler, notifications, run history UI |
| M6 | AI | Provider interface (Anthropic, OpenAI, demo), retrieval, guards, ticket AI actions, assistant page |
| M7 | Dashboard | Metrics service and charts |
| M8 | Quality | Unit + API + E2E tests, lint, typecheck, production build, CI, Docker, README and supporting docs |

## Testing strategy

**Pyramid.** Most logic lives in pure functions and services that run against the in-memory store, so the bulk of coverage is fast unit tests. Route handlers get request-level tests (they are plain `(Request) => Response` functions). A small Playwright suite proves the critical paths work in a real browser.

| Layer | Tool | What is covered |
|---|---|---|
| Unit | Vitest | Condition evaluator (every operator, nesting, missing fields), template rendering, SLA calculation and breach logic, permission matrix, duplicate scoring, BM25 retrieval ranking, injection heuristics, CSV parsing/escaping, diagnostic schema validation and health scoring |
| Service | Vitest + MemoryStore | Ticket lifecycle (create → assign → resolve requires notes → SLA flag), event dispatch, automation runs (dry run has no side effects, approval gate, self-approval blocked, retries then success, failure notification), diagnostic import updates asset and raises alerts |
| API | Vitest calling route handlers with constructed `Request`s | 401 without session, 403 for viewer on writes, 400 with issue paths on bad input, 201 on valid create, 409 on approving a non-pending run |
| AI | Vitest | Demo provider outputs validate against schemas; citations outside the retrieved set are dropped; unknown workflow keys are dropped; provider failure falls back to demo |
| E2E | Playwright (Chromium) | Demo login per role; create a ticket and see it in the list; viewer cannot see write controls; technician requests onboarding run, admin approves, run succeeds |
| Python | pytest | Report schema shape, consent enforcement, allowlist enforcement, redaction (no user paths), CLI exit codes |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit/API tests, production build, Playwright, and pytest on every push and pull request.
