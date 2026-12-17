# 8. Implemented vs. simulated

OpsDesk is a portfolio project. It does not connect to a real directory, Microsoft 365 tenant, device management system or mail server. This page lists exactly what is real and what stands in for an external system, so nobody (including an interviewer) has to guess.

## Fully implemented

| Area | What is real |
| --- | --- |
| Data | Two interchangeable stores behind one interface: an in-memory store for demo mode and a Supabase Postgres store. Schema, indexes, constraints and RLS policies are in `supabase/migrations`. |
| Authentication | Demo mode: HMAC-signed, HTTP-only session cookie. Supabase mode: Supabase Auth email/password with session refresh in `src/proxy.ts`. |
| Authorization | Role permission matrix checked in every route handler, plus RLS in Postgres. Self-approval of workflow runs is blocked in code and by a `CHECK` constraint. |
| Tickets | Create, update, comment, internal notes, assignment, SLA computation, at-risk and breach states, search, filters, sorting, pagination, duplicate detection (TF-IDF cosine similarity), KB linking, timeline. |
| Knowledge base | 19 original articles, Markdown editor, safe renderer (no raw HTML), BM25 search. |
| Assets | CRUD, maintenance history, CSV import with per-row validation and preview, CSV export with formula-injection protection. |
| Diagnostics | Python collector (read-only, consent prompt, allowlisted network checks), schema-validated import, health scoring, findings, alerts, asset updates. |
| Automation engine | Triggers (manual, event, schedule), conditions, templated parameters, dry runs, approvals, per-step logs, retries with exponential backoff for transient errors, failure notifications, scheduler endpoint for cron. |
| Workflow steps that change OpsDesk data | Creating, commenting on, updating and escalating tickets; notifications; the weekly report. |
| AI | Anthropic (structured output, server-side model fallback) and OpenAI providers; offline demo provider; KB retrieval; citations filtered to retrieved articles; workflow suggestions filtered to an allowlist; prompt-injection detection; secret redaction; timeouts; rate limits; audit of every request. |
| Audit and notifications | Append-only audit log (no update or delete policy in Postgres), in-app notifications with read state. |
| Dashboard | Every figure is computed from the current data: open tickets, SLA compliance with period comparison, breaches, resolution and response times, device health, automation success rate, charts. |

## Simulated

Each simulated step validates its parameters exactly as a real integration would, logs a precise description of what it would have done, and is labeled `SIMULATED` in the run log, the dry-run preview and the workflow page. It changes nothing outside OpsDesk.

| Action | Stands in for | Used by |
| --- | --- | --- |
| `directory.create_user` | Entra ID / AD account creation (Microsoft Graph `POST /users`) | Onboarding |
| `directory.add_to_groups` | Group membership | Onboarding |
| `directory.disable_user` | Account disable | Offboarding |
| `directory.revoke_sessions` | Sign-in session revocation | Offboarding |
| `directory.verify_identity` | Help desk identity verification (callback, manager confirmation) | Password reset |
| `directory.reset_password` | Temporary password issue | Password reset |
| `directory.unlock_account` | Account unlock | Account lockout |
| `m365.assign_license` / `m365.remove_licenses` | Microsoft 365 licensing | Onboarding, offboarding |
| `m365.convert_mailbox_shared` | Exchange Online mailbox conversion | Offboarding |
| `endpoint.install_software` | Intune / Company Portal deployment from an approved catalog | Software request |
| `endpoint.disk_cleanup` | Intune remediation script | Low disk space |
| `email.send` | SMTP / Graph mail | Several |

Simulated failures exist so retries and failure handling can be demonstrated: an email address containing `+flaky` makes the first attempt fail with a retryable HTTP 503; `+nolicense` makes license assignment fail permanently.

## What would change for production

- Replace each simulated action's `execute` with a Microsoft Graph or Intune call using an app registration with the narrowest permissions, and keep its dry-run description.
- Store integration credentials in a secret manager, never in the database.
- Move the rate limiter and the event bus to shared infrastructure (Redis, a queue) for multiple instances.
- Add email delivery for notifications.
- Run the scheduler from a queue with locking instead of a single cron tick.
