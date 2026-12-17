# OpsDesk — Product Requirements Document

## 1. Problem

Small and mid-sized IT teams (one to fifteen technicians supporting 50–1,500 employees) work across a help desk tool, a spreadsheet of assets, a folder of runbooks, and a handful of PowerShell scripts that only one person knows how to run safely. The result:

- Tickets are categorized inconsistently, so reporting is unreliable and SLA breaches are noticed late.
- The same issue is reported several times by different people, each ticket handled from scratch.
- Routine work (onboarding, offboarding, account unlocks, software requests) is repeated by hand, without approval records or a log of what changed.
- Device health is only discovered when a user complains.

## 2. Product goal

OpsDesk is a single workspace where an IT team can **receive, understand, resolve and automate** support work, with AI used to speed up triage and research but never to take consequential action on its own.

## 3. Users and roles

| Role | Who | Can |
|---|---|---|
| **Admin** | IT manager / lead | Everything a technician can, plus approve automation runs, enable/disable workflows, view the audit log, reset demo data, delete records |
| **Technician** | Help desk / desktop support | Create and work tickets, edit KB articles, manage assets, import diagnostics, run workflows (dry-run or request a real run), use the AI assistant |
| **Viewer** | Auditor, stakeholder, recruiter in demo mode | Read-only access to dashboards, tickets, assets, KB and run history |

Separation of duties: the person who requests an approval-gated run cannot approve it.

## 4. Functional requirements

### 4.1 Dashboard
- R-DASH-1: Show open tickets, tickets resolved in the last 30 days, open tickets by priority, average resolution time, SLA compliance, managed devices, device health distribution, open alerts, automation success rate, recent activity and a 30-day created-vs-resolved trend.
- R-DASH-2: Every figure is computed from stored records at request time. No hardcoded numbers.

### 4.2 Help desk
- R-TKT-1: Create, view, update, assign and comment on tickets (public replies and internal notes).
- R-TKT-2: Status lifecycle `new → open → in_progress → pending → resolved → closed`; resolving requires resolution notes.
- R-TKT-3: Priority-based SLA targets; due time computed on creation and recalculated when priority changes; breached tickets are flagged.
- R-TKT-4: Search (title, description, requester), filter (status, priority, category, assignee, SLA state) and sort.
- R-TKT-5: Activity timeline built from ticket events (created, status change, assignment, priority change, comment, automation action).
- R-TKT-6: Duplicate detection when creating a ticket and on the ticket page, based on text similarity against recent open tickets.
- R-TKT-7: AI classification (category, priority, confidence, rationale), AI summary, suggested troubleshooting steps and KB recommendations. All AI output is advisory; a technician applies it.

### 4.3 Automation engine
- R-AUTO-1: Workflows have a trigger (manual, event, schedule), conditions (nested all/any rules), and ordered steps with per-step conditions, retries and continue-on-error.
- R-AUTO-2: Dry-run produces a step-by-step preview with no side effects.
- R-AUTO-3: Workflows flagged `requires_approval` create a run in `pending_approval`; an admin other than the requester must approve before execution.
- R-AUTO-4: Every run stores status, attempts, timing, per-step logs and output. Failed runs notify admins and the requester.
- R-AUTO-5: Actions against external systems (directory, Microsoft 365, endpoint management, email) are **simulated** and labeled as such everywhere they appear. Actions against OpsDesk's own data (tickets, notifications, reports) are real.
- R-AUTO-6: The AI can suggest a workflow by key. It can never start, approve or parameterize a run.

### 4.4 Diagnostics
- R-DIAG-1: A standalone Python utility collects read-only hardware, OS and network information after explicit consent and writes a versioned JSON report.
- R-DIAG-2: OpsDesk validates the report against a schema, matches or creates the asset, updates specs and software inventory, scores health, raises alerts and fires the `diagnostic.imported` event.
- R-DIAG-3: The utility never collects passwords, tokens, browser data, personal files or file names from user folders.

### 4.5 Assets
- R-AST-1: Inventory with type, specs, OS, owner, location, health, warranty, maintenance history, software inventory, diagnostic history and related tickets.
- R-AST-2: CSV import (validated row by row, with an error report) and CSV export.

### 4.6 AI assistant
- R-AI-1: Chat-style assistant that answers using retrieved KB articles, optionally scoped to a ticket or a diagnostic report.
- R-AI-2: Responses are schema-validated and include citations (only to articles that were actually retrieved), a confidence level, stated uncertainty and optional workflow suggestions.
- R-AI-3: Provider-agnostic (Anthropic, OpenAI) with a deterministic offline **demo provider** so the app is fully usable without API keys.
- R-AI-4: Timeouts, per-user rate limits, input length limits, prompt-injection handling.

### 4.7 Knowledge base
- R-KB-1: Searchable articles with categories, tags, Markdown body, author and timestamps.
- R-KB-2: Create and edit (technician+), link articles to tickets.

### 4.8 Security
- R-SEC-1: Authentication (Supabase Auth in production mode; signed demo sessions in demo mode).
- R-SEC-2: Authorization enforced server-side on every route handler and server action, and by Postgres row-level security in Supabase mode.
- R-SEC-3: Audit log of every state-changing operation.
- R-SEC-4: Zod validation of every request body and query string.
- R-SEC-5: Rate limiting on authentication, AI and write endpoints.

## 5. Non-functional requirements

- Responsive from 360 px to wide desktop; light and dark themes; keyboard accessible; WCAG AA contrast.
- Dashboard renders in under 1 s on demo data.
- Strict TypeScript, lint clean, tests in CI.
- One-command local start with no external services (`npm run dev` in demo mode).

## 6. Out of scope (v1)

- Real connectors to Entra ID, Intune, Exchange or an RMM. The action interface is designed so a real connector can replace a simulated one.
- Email ingestion of tickets, customer-facing portal, multi-tenant organizations, SSO/SAML.
- Remote command execution on endpoints.

## 7. Success criteria

A reviewer can sign in to the demo as each role, follow a ticket from creation through AI triage to resolution, run a workflow as a dry run, request a real run as a technician, approve it as an admin, import a diagnostic report produced by the Python utility, and see the dashboard figures change as a result.
