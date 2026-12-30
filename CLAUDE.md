# CLAUDE.md

Instructions for Claude (and any developer) working in this repository. Read this first, then
[docs/plan/PLAN.md](docs/plan/PLAN.md) for the current phase and [docs/plan/PROGRESS.md](docs/plan/PROGRESS.md) for
where the last session stopped.

## What this is

Tender Desk: an internal tool that watches Indian government tender portals (GeM first), picks out software work,
reads tender documents with page-and-quote evidence, scores fit out of 100 in code, alerts the bid team on WhatsApp
and tracks each tender until a person decides. It never submits a bid. Built from the *Software Tender Finder PRD*;
`§N` in code and docs refers to its sections, `EC-NN` to its edge cases.

## Layout

```
apps/web        Next.js dashboard (App Router, Tailwind). Calls the API through /api (rewritten to the API)
apps/api        NestJS HTTP API and WhatsApp webhook
apps/worker     NestJS standalone: pg-boss job handlers and schedules
apps/fake-gem   stand-in portals (GeM, Maharashtra NIC, Gujarat nProcure) for development and drills
packages/domain pure business rules: scoring, eligibility, status moves, money, dates. No I/O
packages/core   use cases joining the rest: ingest, pipeline, workflow, notify, scheduler, seed, drills
packages/connectors, documents, messaging, db, config   one concern each
docs/plan       plan, review items, decisions, progress
```

Dependencies point one way: `apps → core → domain, db, connectors, documents, messaging, config`. `domain` imports
nothing with I/O.

## Commands

```bash
npm run db:up && npm run build && npm run db:migrate   # first time (PostgreSQL in Docker on port 5433)
npm run dev                  # portal :4100, API :4300, worker, dashboard :3000
npm run db:seed              # demo data, with `npm run dev` running
npm run lint                 # ESLint, must have 0 errors
npm run format               # Prettier; `format:check` in CI
npm run typecheck            # builds packages, then type-checks the web app
npm test                     # unit tests
npm run test:integration     # needs PostgreSQL; uses a separate _test database
npm run drill -- <name>      # failure drills against the fake portal
npm run e2e                  # browser tests at 1440 and 375 px (ports 3000, 4100, 4300 free)
npm run trial:report         # one trial day's report (docs/plan/trial-run.md)
npm run smoke -- <url>       # read-only check of a running deployment, after every deploy
```

## Rules that must not be broken

Product (from the PRD):
- Never read a live portal without its Phase 0 permission review recorded as allowed. Never solve or bypass a captcha.
- The score is arithmetic in `packages/domain`. AI supplies facts and a work type only.
- Every extracted fact has a page and a quote that is found on that page, or it stays unknown. Unknown is never zero.
- History tables (`tender_versions`, `decisions`, `audit_log`) are append-only.

Security:
- Every route needs a session and a minimum role unless it is explicitly public, and public routes return no personal
  data. Personal data (phone, email, messages) is shown only to its owner and to admins.
- Every state-changing route: zod-validated body, 404 for a missing record, `expectedVersion` for a versioned record,
  an `audit_log` entry, and CSRF protection.
- No network, AI or file-system call inside a database transaction: read, call, then write in a short transaction.
- No secrets in code, logs or error messages. Errors shown to people are written for people and carry the request ID.
- Outbound requests go only to allowed hosts, never to private or local addresses.

Code:
- TypeScript strict. No `any`. Lines up to 120 characters (Prettier). Files under 500 lines; split by topic.
- No hard-coded source names or IDs outside the source registry and tests.
- Every job handler is safe to run twice: lock the row, check the stage, do the step, move the stage, queue the next
  job, all in one transaction.
- A behaviour change comes with a test. Name tests after the PRD rule or edge case they prove (`EC-44 …`).

## Workflow

1. Work on the current phase from PLAN.md, on its branch `phase-N/<slug>`. Never commit to `main` directly.
2. Before coding a change, say what will change and how it will be checked. For a decision that shapes the code, add
   an entry to DECISIONS.md.
3. Commit small: one topic per commit, each commit builds and passes tests. Messages follow Conventional Commits:
   `fix(api): refuse uploads over 25 MB`. Refer to review items by ID in the body (`Fixes S-04`).
4. Before opening the pull request: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, and
   `npm run test:integration` when the database is touched. Review your own diff.
5. Open the pull request with the template. Merge only when CI passes, with a merge commit (D-016).
6. Update PROGRESS.md and the status column in the review file in the same pull request.

## Environment notes

- Windows with Git Bash and PowerShell. In Git Bash, set `MSYS_NO_PATHCONV=1` before passing `/paths` to programs.
- Run tests through `npm test` / `npm run test:integration`, not bare `npx vitest`: `scripts/vitest.mjs` starts Vitest
  from the folder's real spelling, because a lower-case drive letter (`d:\`) makes every test file fail to load.
- The C: drive is nearly full. Keep temporary files and browser profiles under `var/` on D:.
- Ports: API 4300 (4000 is used by another project), portal 4100, PostgreSQL 5433.
- Do not touch other projects' Docker containers.
- Hosted demo: Render free plan + Supabase (see README "Hosted demo"). It deploys from `main` on push.
