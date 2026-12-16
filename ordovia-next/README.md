# Ordovia Next

The process handbook that actually runs. Describe how the company works as simple step lists; everyone gets the right
task with the right form; every step is recorded in a tamper-evident audit trail – ready for ISO audits.

**Stack:** Cloudflare Worker + one SQLite Durable Object per company (EU) · Svelte 5 + TypeScript · no external services.

## Try it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # DATA_REGION=local
npm run dev                      # builds the app and starts http://localhost:8787
npm test                         # shared logic: formulas, forms, process checks, engine, audit chain
```

Create a company and tick *example company*. Example colleagues use password `demo1234`
(anna@, bram@, carla@, daan@, eva@example.com) – try a leave request as Bram and approve it as Anna.

## Deploy to Cloudflare (one command)

```bash
npx wrangler login
npm run deploy                   # builds and deploys; Durable Objects are created automatically
```

No database ids to configure: each company's database is created on first use, in the EU jurisdiction.
The Workers Paid plan (~$5/month) is recommended: more CPU time per request for password hashing, and higher Durable Object limits.

### Sign in with Microsoft 365 (optional)

1. Entra admin center → App registrations → New registration. Account type: *Accounts in any organizational directory*.
   Redirect URI (Web): `https://<your-worker>/api/auth/ms/callback`.
2. Certificates & secrets → New client secret.
3. `wrangler.jsonc` → `vars.MS_CLIENT_ID = "<application id>"`, then `npx wrangler secret put MS_CLIENT_SECRET`.
4. In Ordovia, an administrator opens *Settings → Microsoft 365 → Link my Microsoft account*. That links the company's
   Microsoft organisation; colleagues can then sign in with their work account (optionally joining by themselves).

Accounts are matched on Microsoft's tenant id + object id, never on e-mail alone; e-mail addresses are only trusted
inside the organisation an administrator linked.

## Architecture

```
shared/            pure TypeScript, used by both browser (instant feedback) and Worker (enforced)
  model.ts         the domain: organisation, form, process, case, record, event, definition lifecycle
  expr.ts          safe formula language (no eval)
  logic.ts         conditions (rule builder), form compute/validate/finalize, process checks, engine
  audit.ts         SHA-256 hash chain for the audit trail
worker/
  index.ts         sign-in (password, Microsoft), sign-up, routes each call to the company's Durable Object, cron
  directory.ts     which login belongs to which company (no business data)
  tenant.ts        one company: schema migrations, API, permissions, engine adapter, audit
  seed.ts          example company
web/src/           Svelte app: design system (app.css), screens (routes/), components (lib/ui/)
```

**Reliability by design**
- Each company is a Durable Object: requests are handled one at a time against its own SQLite database. A change and
  its audit event commit in one transaction; completing a task twice is impossible.
- The audit trail is append-only (database triggers refuse updates/deletes) and hash-chained; *Assurance & audit*
  re-verifies the whole chain and exports it as CSV.
- Forms and processes are versioned: publishing creates an immutable version; running cases keep the version they started with.
- Every calculation and rule is re-run on the server; the browser is never trusted.
- Publishing is blocked while a process has problems: unreachable steps, loops without exit, missing forms or fields.
