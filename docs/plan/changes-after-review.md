# What changed after the review (28–30 Dec 2026)

The review of 28 Dec 2026 listed 38 items in four groups, and the first CodeQL scan added a 39th (S-12). All are
done. Each item, with its exact fix, is in
[review-2026-12-28.md](review-2026-12-28.md); how the work was planned is in [PLAN.md](PLAN.md), the reasoning behind
choices in [DECISIONS.md](DECISIONS.md), and each session's result in [PROGRESS.md](PROGRESS.md).

## How the work was done (P-01 to P-04)

The review said there was no plan, no context file, no branches or CI, and commits mixed topics. From then on:

- [CLAUDE.md](../../CLAUDE.md) gives the rules and commands; PLAN.md splits the work into phases 0–8, each with an
  acceptance check.
- Each phase is on its own branch (`phase-N/<slug>`) and merged by pull request (#1 to #32) only after CI passes:
  - lint and format;
  - typecheck and unit tests;
  - integration tests on PostgreSQL;
  - browser tests at desktop and phone size;
  - the production build;
  - a dependency audit, CodeQL and a commit-message check.
- Commits are one topic each, in Conventional Commits form, and name the review item they fix.
- Security alerts were fixed in code, never dismissed. The one exception is CodeQL #22, which is still open; see
  "Still waiting".

## What changed, by group

| Group | Why it mattered | What changed | Phase, PRs |
|---|---|---|---|
| **Security** (S-01 to S-12) | Anyone could act as anyone; personal data was open | Real sign-in (Google, server-side sessions, read-only guests), deny-by-default roles tested over every route, CSRF, rate limits, CSP and HSTS, safe uploads, outbound address checks, a document sandbox, TLS to the database, strict settings, dependencies upgraded | 1–2, #10–#15 |
| **Correctness** (C-01 to C-10) | Work could get stuck, the AI cap could be passed, edits could overwrite each other | No network or AI call inside a transaction; failed documents stop after 3 tries; the AI cost is reserved before the call and answers are schema-checked; scores update as deadlines near; every edit is version-checked, audited and 404s on a missing record; search and paging are safe under load; no hard-coded sources, no file over 500 lines | 3–4, #16–#21 |
| **Tests and integrations** (T-01 to T-06) | Edge cases and whole layers had no tests; accuracy was unproven | Every PRD edge case has a named test; API sweep, worker, messaging and browser tests; a labelled accuracy set in CI; SMTP, S3, ClamAV, alert mailbox and licensed feed written and off until set up; a trial-run plan with a daily report | 5–6, #22–#28 |
| **UI and UX** (U-01 to U-07) | No landing page, raw errors, links to localhost, closed tenders looked urgent, weak phone layout | A landing page; readable 404, error and loading pages, and an icon; links people can open; one "ended" rule for labels, lists and buttons; form errors summed up and rules stated before they are broken; every screen checked at 375 px and fixed | 7, #29–#32 |

One change came from running the hosted demo rather than from the review. The always-on worker used up Render's
free traffic allowance, so it was made quiet (#23, D-027): from about 86 MB an hour to the database down to about
3.7 MB.

## How to check it

- `npm run smoke -- <url>`: a read-only check of a running deployment (landing page, health, sign-in rules, the guest
  view, readable 404s), plus two steps by hand. The steps are in the README under "Hosted demo".
- `npm run e2e`: browser tests at 1440 and 375 px.
- `SHOTS=1 npm run e2e -- e2e/screenshots.spec.ts`: retakes the pictures in `docs/screenshots`.

## Still waiting

- **The live check.** Render suspended the free demo on 29 Dec when its monthly traffic ran out. The allowance resets on 1 January. Then the latest `main` deploys and the smoke test runs against
  it; the result goes in PROGRESS.md.
- **CodeQL alert #22** (a URL built from settings in the S3 store) is the intended behaviour and is left open for the
  owner to decide.
- **Outside the code**, these need permissions, accounts or real data:
  - the Phase 0 terms review before any live portal is read;
  - Meta verification for WhatsApp;
  - the 14-day trial with real tenders.
