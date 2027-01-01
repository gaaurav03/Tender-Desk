# Improvement plan

Goal: fix every item in the [28 Dec review](review-2026-12-28.md) in small, reviewed, tested steps, and keep a record of
how it was done. Each phase below is one branch and one pull request. A phase is done when every acceptance check passes
in CI or is shown in the pull request, and [PROGRESS.md](PROGRESS.md) says so.

Rules for every phase are in [CLAUDE.md](../../CLAUDE.md). Decisions are in [DECISIONS.md](DECISIONS.md).

## How the PRD's phases map to this work

The PRD (§14) builds in four phases. The first submission built Phase 1 and most of Phases 2 and 3 at once, without
the Phase 0 gate being recorded. This plan keeps the PRD order for what is left:

| PRD phase | What it covers | Where it stands |
|---|---|---|
| 0: Permission | Terms and robots.txt review for each portal; written yes before automated reading | Recorded per source (`Sources → Policy review`). Not granted for any live portal, so all portals stay simulated (D-003) |
| 1: GeM core | Collection, classification, documents with evidence, scoring, WhatsApp alerts, dashboard | Built. Hardened by phases 1 to 5 here |
| 2: More sources | Maharashtra NIC feed, Gujarat nProcure, change notices | Built on sample portals. Tests added in phase 5 |
| 3: Scale and trust | Reports, company sign-on, virus scanning, load test, labelled evaluation, alert mailbox, licensed feed | Phases 1 (sign-on), 4 (load test), 5 (labelled evaluation), 6 (virus scanning, mailbox, feed) |

## Phases

### Phase 0: Process and tooling (P-01 to P-04, C-09 long lines)

- CLAUDE.md with the project's rules, commands and workflow.
- Planning files: this plan, the review list, a decision log and progress notes.
- ESLint (errors fixed, not switched off), Prettier at 120 columns, Conventional Commit checks (husky, commitlint,
  lint-staged), a pull request template.
- GitHub Actions: lint, format check, typecheck, unit tests, integration tests on PostgreSQL, build.
- Dependency scan: `npm audit` in CI, Dependabot, CodeQL.
- Branch protection on `main`: changes only through pull requests with passing checks.

**Acceptance:** CI runs on the pull request and passes; a commit with a bad message is refused locally and in CI;
`npm run lint` and `npm run format:check` pass; `main` refuses a direct push.

### Phase 1: Sign-in and access control (S-01, S-02, S-03, S-05, C-10)

- Google sign-in (OpenID Connect) for invited emails (D-013). Sessions stored in the database, so signing out, removing a
  user or changing a role ends their sessions at once.
- A read-only **Guest** role for visitors without an invite: no personal data, no actions. The person picker is gone
  from the live site; it remains only for local development and tests (`DEMO_SIGN_IN`, refused when `NODE_ENV=production`).
- Every route checks the role and, for personal data, who owns it. The WhatsApp simulator shows and acts only as the
  signed-in person (admins can view everyone, read-only).
- `/auth/users` removed; `/users` returns only what each role needs.
- CSRF protection for every state-changing request; rate limits on sign-in, uploads and the webhook.
- `docker-compose.server.yml` and `render.yaml` cannot start with demo sign-in on.

**Acceptance:** API tests show, for each route: 401 without a session, 403 for the wrong role, 403 for another
person's data; a revoked session is refused; a POST without the CSRF token is refused; the 11th sign-in attempt in a
minute gets 429; the production start refuses `DEMO_SIGN_IN=true`.

### Phase 2: Hardening (S-04, S-06 to S-11)

- Dependency upgrades until `npm audit --omit=dev` reports no high or critical issue; the CI audit then blocks.
- Security headers on the API and the dashboard (CSP, HSTS, frame, referrer and permissions policies).
- Uploads streamed to disk with size limits that fit the host, type checked from the file's bytes (not its name), safe
  file names, and quarantined until read.
- Outbound downloads: only `http(s)`, only the portal's own hosts, no private or local addresses (checked after DNS),
  a redirect limit, size and time limits.
- Document sandbox: no secrets in its environment, Node's permission model limiting it to the one file, memory and time
  limits.
- Database: TLS with certificate checks where the host supports it, statement and idle timeouts, connection timeouts.
- Settings validated with a schema on every write; unknown keys refused.

**Acceptance:** tests for each check (a PDF renamed `.exe`, an EXE renamed `.pdf`, a link to `127.0.0.1` or
`169.254.169.254`, a redirect loop, an oversized file, a settings write with a bad value); the sandbox test shows no
`DATABASE_URL` and no file access outside the document; CI audit is blocking and green.

### Phase 3: Pipeline correctness (C-01 to C-07)

- No network or AI call inside a database transaction: read, call, then save in a short transaction.
- AI spend: the cost is reserved in the database before a call (atomic), so parallel calls cannot pass the cap.
- AI answers checked against a schema; an answer that fails is logged and the rule-based reader is used.
- AI on by default when a key is configured; the dashboard says which reader produced each fact.
- A document that fails for good is marked failed, the tender moves on with "Needs checking", and a sweeper finds any
  tender stuck in a stage for too long.
- Time-left points recalculated on a schedule, so alerts and labels follow the deadline.
- `expectedVersion`, a 404 for a missing record, and an audit entry on every state-changing route.

**Acceptance:** integration tests: a slow AI call holds no database connection; 20 parallel calls never exceed the cap;
an invalid AI answer falls back; a document that always fails leaves the tender assessed, not stuck; a score drops
when the deadline crosses a band; a stale `expectedVersion` gets 409 on every edit route.

### Phase 4: API and code quality (C-08, C-09)

- Search terms escaped for `LIKE`, length-limited, and matched with an index.
- Cursor pagination with a maximum page size on every list.
- A load test (autocannon) on the busiest routes with the results recorded.
- Source names come from the sources table, not from string literals.
- Files over 500 lines split by topic.

**Acceptance:** tests for `%` and `_` in search, page limits, and cursor stability; the load test report is committed;
no file over 500 lines; a search for a literal source name in code finds only the registry and tests.

### Phase 5: Tests and accuracy (T-01 to T-03)

- A traceability table: every PRD edge case (EC-01 to EC-50) and which test covers it. Missing tests written.
- API tests (every route: roles, validation, happy path), worker tests (job handlers, schedules), messaging tests
  (adapters, fallback), tests for the connector that has none, UI tests in a real browser (Playwright) at desktop and
  375 px.
- A labelled evaluation set (tender titles and sample documents with the correct answers) and a script that reports
  precision and recall for matching and accuracy for each extracted field. It is built from the sample data and says
  so; the PRD's 300-tender set needs real tenders labelled by the team (D-014).

**Acceptance:** CI runs all of it; the traceability table has no edge case without a test or a written reason;
the evaluation report is committed and linked from the README.

### Phase 6: Adapters for outside services (T-04, T-05)

- Email over SMTP, file storage on any S3-compatible service, virus scanning through ClamAV: each behind its interface,
  tested, switched off on the demo (D-015).
- An alert mailbox source (IMAP) and an interface for a licensed data feed, both tested on sample data.
- A trial-run plan and the tooling it needs (a daily trial report).
- Portals and WhatsApp stay simulated, with the reasons written down (D-003, D-004).

**Acceptance:** each adapter has tests against a local stand-in; the README says how to switch each on.

### Phase 7: UI and UX (U-01 to U-07)

- A public landing page at `/`; the dashboard moves to `/home`.
- Proper 404, error and loading pages; a favicon; error messages written for people, with the request ID for support.
- Forms: an error summary at the top, errors next to fields, and rules that match the text on screen.
- Closed, cancelled and awarded tenders lose urgent labels and actions.
- Message links built from the configured public address; production refuses to start without one.
- Layout fixes on the WhatsApp, sign-in, review queue and sources screens; a full pass at 375 px with screenshots.

**Acceptance:** Playwright checks for each page at desktop and 375 px (no horizontal scroll, no overlapping text);
screenshots committed; no message contains `localhost` when `WEB_URL` is set.

### Phase 8: Docs and release (T-06)

- README brought up to date, including the repository link question.
- Deploy, check the live site, and write down what changed and why.

**Acceptance:** README links checked; the live site passes the smoke test in the README.

### Phase 9: A 3D landing page and a polished dashboard (after the review, U-01, U-02)

Asked for after the release: the reviewers judge the UI through the landing page.

- **9a, landing:** a live 3D scene built in code (no model files): the tender dossier opens as the visitor scrolls,
  in four steps (watch, read, score, alert). Headlines, buttons and labels stay HTML. It loads after the page's
  text, and without WebGL, with reduced motion or on a slow connection the page reads the same without it.
- **9b, dashboard:** depth and motion in the existing screens (surfaces, cards, the score, page entry), no 3D inside
  the working screens, and nothing that slows them down.

**Acceptance:** the existing browser tests pass at 1440 and 375 px; new tests show the scene draws, the steps
appear in order as the page scrolls, and the page still reads with WebGL off; no console errors; no sideways
scroll; screenshots retaken and looked at; the extra download for a landing visit is stated (D-030).

### Phase 10: A cinematic landing page and the app in its style (after phase 9, U-01, U-02)

Asked for after phase 9: the 3D dossier read as clumsy, and the working screens looked the same as before. The
references were MotionSites' scroll films and walk-in flythroughs.

- **10a, landing:** a scroll-driven film of light fibres, drawn in WebGL2 code (MotionSites' "Energy Fibres" design,
  the one it gives for software, in our colours and story): a fan of listings ends in a wall of beads (watch), one
  line splits into a brush of facts (read), the strands twist into an hourglass (score), and a tube flies past the
  lens into an iris from which the Tender Desk dashboard rises (alert). The four text blocks stay HTML and come and go
  with the film. No video: there is no tool here to make it, and a film per visit would use the free host's monthly
  traffic (D-027). three.js is removed.
- **10b, the app:** every screen changes through the shared pieces: a dark navy frame (sidebar, top bar, bottom tabs)
  with the film's glow around light work areas, page headers with the landing's ring and a line of light, cards with
  depth, numbers that count up, score rings that fill, sections that rise in one after another, and lists that light
  up on hover.

**Acceptance:** the browser suite passes at 1440 and 375 px; tests show the film draws, the blocks come in order
and only one shows at a time, and the page reads the same without WebGL2 or with reduced motion; no console errors;
no sideways scroll; screenshots retaken and looked at; the landing's extra download is stated (D-031).
