# Threat Model

Method: identify assets and trust boundaries, then walk STRIDE across each boundary. Scope is the OpsDesk web application, its database and the diagnostic utility.

## 1. Assets worth protecting

| Asset | Why it matters |
|---|---|
| Ticket contents | Contain employee names, emails, device details, sometimes error screenshots and descriptions of security incidents |
| Asset inventory and diagnostic reports | A map of the environment: hostnames, OS versions, installed software — useful reconnaissance for an attacker |
| Automation capability | Onboarding/offboarding/password reset workflows are privileged operations when connected to real systems |
| Credentials | Supabase service role key, AI provider keys, session secret, cron secret |
| Audit log | Evidence of who did what; must not be editable by the people it records |

## 2. Trust boundaries

```mermaid
flowchart LR
    U[Browser<br/>untrusted] -- "B1: HTTPS, session cookie" --> S[Next.js server<br/>trusted]
    S -- "B2: user JWT (RLS) or service key" --> DB[(Postgres)]
    S -- "B3: HTTPS, API key" --> LLM[AI provider]
    D[Diagnostic utility<br/>on endpoint] -- "B4: JSON file uploaded by a technician" --> S
    C[Vercel Cron] -- "B5: bearer CRON_SECRET" --> S
    LLM -. "B6: model output (untrusted data)" .-> S
```

Two things are deliberately treated as untrusted even though they come from "inside": **model output** (B6) and **ticket text** (it is written by end users and is fed to the model).

## 3. STRIDE analysis

| # | Threat | Boundary | Mitigation | Where |
|---|---|---|---|---|
| S1 | Session forgery | B1 | Demo sessions are HMAC-SHA256 signed with `SESSION_SECRET`, include expiry, compared in constant time; `HttpOnly`, `SameSite=Lax`, `Secure` in production. Supabase sessions are verified with `auth.getUser()` (server round-trip), never by trusting a decoded JWT. | `server/auth/session.ts` |
| S2 | Credential stuffing on login | B1 | 5 attempts/min per IP on `/auth/login`; generic error messages | `api/v1/auth/login` |
| T1 | Privilege escalation by editing role | B1/B2 | Role is read from `profiles` on the server, never from the request. RLS forbids users from updating their own `role`. | `0002_rls.sql` |
| T2 | Tampering with audit history | B2 | `audit_log` has insert-only policies; no update/delete policy exists for any role | `0002_rls.sql` |
| T3 | Malicious diagnostic file | B4 | 2 MB limit, strict Zod schema with bounded string/array lengths, unknown keys stripped, numbers range-checked; stored as data only, rendered as text | `services/diagnostics.ts` |
| T4 | CSV formula injection on export | B1 | Cells beginning with `= + - @ \t \r` are prefixed with `'` on export | `services/assets.ts` |
| R1 | User denies having run a workflow | – | Every state change writes an audit entry with actor, action, entity, metadata; runs record requester and approver | `services/audit.ts` |
| I1 | Reading data across roles | B1/B2 | Every route handler calls `requireRole()`; RLS repeats the check in the database (defense in depth) | `server/auth/permissions.ts` |
| I2 | Secret exposure to the browser | B1 | Only `NEXT_PUBLIC_SUPABASE_URL` and anon key are public; service key and AI keys are read only in server modules that import `server-only` guard | `import "server-only"` in every `src/server` module; `src/server/env.ts` |
| I3 | Sensitive data sent to AI provider | B3 | Only the ticket/diagnostic being asked about and retrieved KB text are sent. Emails, phone numbers, card numbers, JWTs, API-key-like strings and `password: …` values are redacted before prompting. Demo provider sends nothing off-box. | `src/server/ai/guards.ts` (`redact`) |
| D1 | AI cost abuse | B3 | Per-user token-bucket rate limit (20/min), input capped at 4,000 chars, `max_tokens` bounded, 20 s timeout | `server/http/rate-limit.ts` |
| D2 | Large payloads | B1 | Body size limits on import endpoints; pagination caps (`pageSize ≤ 100`) | route handlers |
| E1 | **Prompt injection leading to action** | B6 | The model has **no tools** and cannot execute anything. Output is schema-validated data. Suggested workflows are filtered against an allowlist and only rendered as buttons that a human must click, which then go through RBAC and, for consequential workflows, a second-person approval. Citations are filtered to articles actually retrieved. Untrusted text is wrapped in delimiters and the system prompt states it is data. A heuristic scanner flags injection-style text and the UI shows the warning. | `src/server/ai/guards.ts`, `src/server/ai/tasks.ts` |
| E2 | Template injection in workflow params | – | `{{path}}` templating does lookup only; no `eval`, no function calls; rendered values are passed to Zod-validated action params | `automation/template.ts` |
| E3 | Self-approval of privileged runs | – | Approver must be an admin and must differ from the requester | `automation/engine.ts` |
| E4 | Cron endpoint abuse | B5 | Requires `Authorization: Bearer $CRON_SECRET` (constant-time compare) or an admin session | `api/v1/cron/tick` |

## 4. Diagnostic utility

- Read-only by design: it calls OS query APIs (`platform`, `psutil`, `Get-CimInstance`, `lsblk`) and never writes outside its own output file.
- Requires interactive consent (or `--yes` for scripted use by an administrator) and prints exactly which categories it will collect.
- Never collects: passwords, browser data, tokens, environment variables, user file names, clipboard, keystrokes, Wi-Fi keys.
- Connectivity checks only target hosts listed in an allowlist (defaults: the org's DNS and a public resolver); no port scanning.
- Installed-software inventory is opt-in (`--include-software`).

## 5. Residual risks (accepted for a portfolio deployment)

- Rate limiter is in-memory per instance; a determined attacker across many serverless instances can exceed it. Production fix: Upstash/Redis-backed limiter (interface already isolated).
- Demo mode ships with a default `SESSION_SECRET` for zero-config local use; the server logs a warning and refuses to start in `NODE_ENV=production` with Supabase configured unless a real secret is set.
- Heuristic injection detection is a signal, not a guarantee. The real control is that model output cannot cause actions.
