# Contributing to OpsDesk

Thanks for taking a look. Issues and pull requests are welcome.

## Setup

```powershell
npm install
npm run dev
```

No environment variables are needed: the app starts in demo mode. See [docs/07-deployment.md](docs/07-deployment.md) for Supabase and AI provider setup.

## Before opening a pull request

Run the same checks as CI:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run test:py
```

`test:e2e` uses the production build, so run `npm run build` first. Set `E2E_CHANNEL=chrome` to use an installed Chrome instead of Playwright's Chromium.

## Guidelines

- **Server-side checks come first.** Every route handler calls `requirePermission` before doing anything, and every mutation goes through a service in `src/server/services` or the automation engine so validation and audit logging happen in one place. If a change needs a new permission, add it to `src/server/auth/permissions.ts` and the matching RLS policy in a new migration.
- **Validate at the edge.** Request bodies and query strings are parsed with Zod schemas in `src/lib/schemas.ts`. Never trust a value because the UI only lets users pick valid ones.
- **Simulated means simulated.** A new action that stands in for an external system must have `kind: "simulated"`, must not make network calls, and must describe what it would do in `preview()`. Real integrations need their own design review and a note in [docs/08-implemented-vs-simulated.md](docs/08-implemented-vs-simulated.md).
- **The AI suggests, people decide.** Model output is data. Don't add code paths where model output triggers an action without a person clicking and the usual permission and approval checks.
- **Never commit secrets.** `.env*` files are ignored except `.env.example`. Use placeholder values in docs and tests.
- **Schema changes** go in a new numbered file in `supabase/migrations`. Update both data stores and `docs/03-data-model.md`.
- **The diagnostic utility stays read-only** and standard-library only. Any new data it collects must be listed in the consent text and the README table.

## Commit messages

Use the imperative mood ("Add asset warranty filter"), keep the subject under 72 characters, and explain the why in the body when it isn't obvious.

## Reporting security issues

Please don't open a public issue for a vulnerability. Contact the maintainer privately through the contact details on their GitHub profile.
