# 7. Deployment and troubleshooting

OpsDesk can be deployed three ways:

| Mode | Storage | Sign-in | Good for |
| --- | --- | --- | --- |
| Demo (no env vars) | In memory, reseeded on start | Demo role picker | A public demo, local development |
| Vercel + Supabase | Postgres with row-level security | Supabase email/password | Persistent use |
| Docker | Either of the above | Either | Self-hosting |

## Vercel + Supabase

### 1. Create the Supabase project

1. Create a project at supabase.com. Note the **Project URL**, the **anon** key and the **service_role** key (Project Settings → API).
2. In the SQL editor, run the migrations in order:
   - `supabase/migrations/0001_schema.sql`: tables, enums, indexes, ticket number sequence, profile trigger
   - `supabase/migrations/0002_rls.sql`: row-level security policies for the three roles
   - `supabase/migrations/0003_seed_helpers.sql`: a function the seed script uses to set the ticket sequence. Only the service role can execute it.

   With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.
3. Authentication → Providers: keep Email enabled. Turn off public sign-ups if only seeded accounts should exist. New sign-ups get the `viewer` role from the `handle_new_user` trigger; an admin promotes them by updating `profiles.role`.

### 2. Seed demo data (optional)

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = "https://<ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service_role key>"
$env:SEED_DEMO_PASSWORD = "<a password of 12+ characters>"
npm run seed:supabase
```

This creates `admin@`, `tech@` and `viewer@northwind.example` (plus the other demo staff) with that password, and inserts the same dataset as demo mode. Run it once on an empty database.

### 3. Deploy to Vercel

1. Import the repository in Vercel. The framework preset is detected; no build settings need changing.
2. Set environment variables (Production and Preview):

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (server only, used by the scheduler) |
   | `SESSION_SECRET` | 32+ random characters |
   | `CRON_SECRET` | 32+ random characters |
   | `AI_PROVIDER` | `anthropic`, `openai` or `demo` |
   | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | if using that provider |

   Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
3. Deploy. `vercel.json` registers an hourly cron job that calls `GET /api/v1/cron/tick`; Vercel sends `Authorization: Bearer $CRON_SECRET` automatically. The tick runs due scheduled workflows (SLA escalation hourly, the weekly report on Mondays at 08:00 UTC).
4. In Supabase → Authentication → URL Configuration, set the Site URL to the Vercel domain.

Hobby plans limit cron frequency. If hourly is not available, change the schedule in `vercel.json` to daily, or call the endpoint from any external scheduler with the same bearer token. Admins can also run the scheduler from **Automation → Run scheduler now**.

### Public demo on Vercel without Supabase

Leave the Supabase variables unset. Each serverless instance holds its own in-memory dataset, so data can differ between requests that land on different instances and disappears on cold starts. That is acceptable for a demo and is why the UI labels the data mode in the sidebar.

## Docker

```powershell
docker compose up --build
```

The image uses Next.js standalone output, runs as a non-root user and has a health check on `/api/v1/health`. Pass Supabase and AI variables through a `.env` file next to `docker-compose.yml`. For scheduled workflows, point a host cron or scheduler at `http://<host>:3000/api/v1/cron/tick` with the bearer token.

## Security checklist for a real deployment

- [ ] `SESSION_SECRET` and `CRON_SECRET` set to long random values
- [ ] Service role key only in server-side environment variables, never prefixed `NEXT_PUBLIC_`
- [ ] Supabase public sign-ups disabled, or new users reviewed before promotion
- [ ] RLS confirmed on every table (`select tablename, rowsecurity from pg_tables where schemaname = 'public';`)
- [ ] Rate limiter moved to a shared store if running more than one instance
- [ ] Simulated actions replaced with real integrations only after their own review (see [08](08-implemented-vs-simulated.md))

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Login page shows email/password but sign-in fails | Supabase mode is on. Check the user exists in Authentication → Users and has a row in `profiles`. Run the seed script, or create the user and insert the profile. |
| Every page redirects to /login after signing in | Site URL in Supabase does not match the deployed domain, or third-party cookies are blocked for a preview domain. |
| `/api/v1/cron/tick` returns 401 | `CRON_SECRET` not set in that environment, or the scheduler is not sending `Authorization: Bearer <secret>`. |
| Scheduled workflows never run in Supabase mode | `SUPABASE_SERVICE_ROLE_KEY` is missing; the scheduler needs it because there is no user session. The System page shows the scheduler state. |
| AI answers say "Offline demo model" though a key is set | `AI_PROVIDER` does not match the key (`anthropic` needs `ANTHROPIC_API_KEY`). The System page flags this. If it is set correctly, the provider call failed or timed out and the response's footer gives the reason. |
| Diagnostic import says "Report was not collected with consent" | The file was edited or produced by another tool. Re-run `opsdesk_diag.py` and accept the prompt. |
| Diagnostic import rejects an old report | Reports older than 30 days, or dated in the future, are rejected so stale data does not drive alerts. |
| CSV import shows row errors | The preview lists each row and field. Fix those rows or import only the valid ones. |
| `tsc` cannot find `PageProps` | Route types are generated. Run `npm run typecheck`, which runs `next typegen` first. |
| Playwright cannot find a browser | Run `npx playwright install chromium`, or set `E2E_CHANNEL=chrome` to use an installed Chrome. |
| Demo data looks wrong after experimenting | System → Reset demo data (admin), or restart the server. |
