# API Specification (`/api/v1`)

All endpoints:
- Accept and return JSON (`application/json`) unless noted.
- Require a session cookie, except `GET /health`, `POST /auth/*` and `POST /cron/tick` (which uses a bearer secret).
- Validate input with Zod. Validation failures return `400` with `{ error: { code: "validation_error", message, issues: [{ path, message }] } }`.
- Return errors as `{ error: { code, message } }` with codes `unauthenticated` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `rate_limited` (429, with `Retry-After`), `internal` (500).

Minimum role is shown per endpoint: **V** viewer, **T** technician, **A** admin.

## Auth

| Method | Path | Role | Body | Notes |
|---|---|---|---|---|
| POST | `/auth/login` | – | `{ email, password }` | Supabase mode. Rate limited (5/min per IP). |
| POST | `/auth/demo-login` | – | `{ account: "admin" \| "technician" \| "viewer" }` | Demo mode only; 404 otherwise. |
| POST | `/auth/logout` | – | – | Clears the session. |

## Tickets

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/tickets` | V | Query: `q, status[], priority[], category[], assignee (id \| "me" \| "unassigned"), sla ("breached" \| "at_risk" \| "ok"), sort (created_desc, created_asc, priority, sla), page, pageSize` → `{ items, total, page, pageSize }` |
| POST | `/tickets` | T | `{ title, description, priority?, category?, requesterName, requesterEmail, assetId?, assigneeId? }` → `201 Ticket`. Fires `ticket.created`. |
| GET | `/tickets/:id` | V | Ticket with comments, events, linked KB articles, related asset. |
| PATCH | `/tickets/:id` | T | Any of `{ status, priority, category, assigneeId, title, description, resolutionNotes }`. Resolving requires `resolutionNotes`. Fires `ticket.updated`. |
| POST | `/tickets/:id/comments` | T | `{ body, internal }` |
| POST | `/tickets/:id/kb-links` | T | `{ articleId }` |
| DELETE | `/tickets/:id/kb-links/:articleId` | T | |
| POST | `/tickets/duplicates` | T | `{ title, description, excludeId? }` → `{ candidates: [{ ticket, score }] }` |
| POST | `/tickets/:id/ai` | T | `{ task: "classify" \| "summarize" \| "troubleshoot" \| "draft_reply" }` → task-specific typed result + `provider`, `citations`. Rate limited. |

Example:

```http
POST /api/v1/tickets
{
  "title": "Cannot reach intranet — DNS_PROBE_FINISHED_NXDOMAIN",
  "description": "Since this morning intranet.corp.local does not load on my laptop. Google works.",
  "requesterName": "Priya Shah",
  "requesterEmail": "priya.shah@northwind.example"
}
```

```json
{
  "id": "6f3c…",
  "number": 1061,
  "status": "new",
  "priority": "medium",
  "category": "network",
  "slaDueAt": "2026-12-18T14:02:11.000Z",
  "aiTriage": { "category": "network", "priority": "medium", "confidence": 0.82, "provider": "demo" }
}
```

## Knowledge base

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/kb` | V | Query: `q, category, tag` |
| POST | `/kb` | T | `{ title, category, tags[], summary, body }` |
| GET | `/kb/:id` | V | |
| PATCH | `/kb/:id` | T | Partial update |
| DELETE | `/kb/:id` | A | |

## Assets and diagnostics

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/assets` | V | Query: `q, type, health, status` |
| POST | `/assets` | T | Create asset |
| GET | `/assets/:id` | V | Asset + software, maintenance, diagnostics, alerts, tickets |
| PATCH | `/assets/:id` | T | Partial update |
| POST | `/assets/:id/maintenance` | T | `{ kind, notes, performedAt }` |
| GET | `/assets/export` | V | `text/csv` |
| POST | `/assets/import` | T | `text/csv` body (≤ 1 MB). Returns `{ created, updated, errors: [{ row, message }] }`. Rows with errors are skipped; valid rows are applied. |
| POST | `/diagnostics/import` | T | Diagnostic report JSON (schema `opsdesk.diagnostic/v1`, ≤ 2 MB) → `{ report, asset, findings, alertsRaised }`. Fires `diagnostic.imported`. |

## Automation

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/workflows` | V | All workflows with last run summary |
| PATCH | `/workflows/:id` | A | `{ enabled }` |
| POST | `/workflows/:id/runs` | T | `{ dryRun: boolean, input: object }`. Dry run → `200 { preview }`. Real run → `201 Run` (status `pending_approval` or final status). |
| GET | `/runs` | V | Query: `workflowId, status` |
| GET | `/runs/:id` | V | Run with logs |
| POST | `/runs/:id/approve` | A | Fails with `409` if not pending, `403` if approver is the requester. |
| POST | `/runs/:id/reject` | A | `{ reason }` |
| POST | `/runs/:id/retry` | T | Only for `failed` runs; creates a new run with `retryOf`. |
| POST | `/cron/tick` | bearer `CRON_SECRET` or A | Evaluates due scheduled workflows. |

## Assistant, metrics, notifications, audit

| Method | Path | Role | Description |
|---|---|---|---|
| POST | `/assistant` | T | `{ message (≤ 4000 chars), ticketId?, diagnosticId? }` → `{ answer, steps[], citations[{id,title,slug}], confidence, uncertainty, suggestedWorkflows[], injectionDetected, provider }` |
| GET | `/metrics` | V | Dashboard metrics (same object the dashboard renders) |
| GET | `/notifications` | V | Current user's notifications |
| POST | `/notifications/read` | V | `{ ids[] }` or `{ all: true }` |
| GET | `/audit` | A | Query: `action, entityType, page` |
| POST | `/admin/reset-demo` | A | Demo mode only |
| GET | `/health` | – | `{ status: "ok", mode, aiProvider }` |
