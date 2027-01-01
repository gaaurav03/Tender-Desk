# Decision log

One entry per decision that shapes the code: what was decided, why, and what it costs. Newest last. Entries D-001 to
D-011 record decisions made during the first build, written down on 28 Dec 2026 so they are no longer only in the code.

Format: **context** (what forced a choice), **decision**, **consequences** (what we accept).

---

### D-001: One TypeScript codebase, two running programs, PostgreSQL
- **Context:** PRD §12 names the stack. A small team runs it.
- **Decision:** Next.js dashboard, NestJS API, NestJS worker, PostgreSQL; shared packages in one repository. No
  microservices.
- **Consequences:** one language and one deploy. Parts that need to scale alone (OCR) can be split out later because
  package boundaries are kept.

### D-002: The job queue lives in PostgreSQL (pg-boss)
- **Context:** each pipeline step saves a record and queues the next step. With a separate queue, a crash between the
  two loses work or runs it without its data.
- **Decision:** pg-boss, so the record and its next job are written in one transaction.
- **Consequences:** no extra system to run. Fine for thousands of jobs a day; at millions we would move to a queue
  service with an outbox table.

### D-003: Portals are simulated until the Phase 0 permission review allows automated reading
- **Context:** PRD Phase 0: read each portal's terms and robots.txt and get a written yes first. GeM's robots.txt could
  not be read. Failure drills also need a portal that fails on demand.
- **Decision:** a stand-in portal server (`apps/fake-gem`) serves pages in the real shapes. Connectors are tested on
  saved pages and point at the real site by configuration.
- **Consequences:** collection is proven on sample pages only. Each connector needs adjusting to the real pages once
  permission is given.

### D-004: WhatsApp delivery is simulated; the reply path is real
- **Context:** the WhatsApp Cloud API needs Meta business verification and approved templates (days, a business).
- **Decision:** a simulator records outgoing messages; button taps are signed and posted to the real webhook. The Cloud
  API adapter is written and switched off.
- **Consequences:** no real phone receives alerts in the demo.

### D-005: The score is calculated in code; AI only supplies facts with quotes
- **Context:** PRD §7 and §8. A score must be explainable, repeatable and safe from text inside documents.
- **Decision:** `packages/domain/src/scoring.ts` adds up the points table. Every fact needs a page and a quote that is
  found on that page, or it stays unknown.
- **Consequences:** a less flexible score, by design. Rules are versioned and can be previewed before saving.

### D-006: Rule-based document reader by default; Claude when a key is set
- **Context:** the demo had no AI key and must work without one.
- **Decision:** both readers sit behind one `AiReader` interface, with the same quote check.
- **Consequences:** reviewed on 28 Dec (C-04): AI should be on whenever a key is configured. See phase 3.

### D-007: Money in whole paise; unknown is not zero
- **Context:** PRD §8: a missing deposit is not "no deposit".
- **Decision:** `bigint` paise, original text kept, `null` for unknown, `0` only with a quote.
- **Consequences:** every reader of a money value handles `null`.

### D-008: Portal status and team status are separate; history cannot be edited
- **Context:** PRD §9.
- **Decision:** two columns; team moves through a state machine; database triggers refuse updates and deletes on
  versions, decisions and the audit log.
- **Consequences:** fixing a wrong decision means adding a new one, never editing.

### D-009: Free hosting on Render with a Supabase database
- **Context:** the demo must cost nothing. Neon's free compute hours run out mid-month with an always-on worker.
- **Decision:** one Render free web service running all four processes; Supabase free PostgreSQL through its session
  pooler.
- **Consequences:** 512 MB of memory, sleep after 15 idle minutes, no backups on the free database.

### D-010: Small-host mode
- **Context:** 512 MB and about 15 pooled connections. OCR ran out of memory; the worker deadlocked on connections.
- **Decision:** per-process heap caps, compact OCR models, small pools, and a worker that takes one job per free slot.
- **Consequences:** slower processing on the free host; the same code runs normally on a bigger one.

### D-011: Readings of gaps in the PRD
- **Context:** some PRD rules conflict or are silent.
- **Decision:** recorded in the README table "How I read the gaps in the PRD".
- **Consequences:** each reading is a product decision to confirm with the team.

---

### D-012: Earlier git history is kept as it is
- **Context:** the review found large and mixed commits (P-03).
- **Decision:** do not rewrite published history. From phase 0 on: one phase per branch and pull request, one topic per
  commit, Conventional Commit messages, CI on every pull request.
- **Consequences:** the first commits stay large. The record of how the fixes were made starts here, in the pull
  requests and in [PROGRESS.md](PROGRESS.md).

### D-013: Google sign-in for invited users, read-only Guest for visitors
- **Context:** the person picker let any visitor become an admin (S-03). SSO was missing (S-05). Decided with the
  owner on 28 Dec.
- **Decision:** OpenID Connect with Google; only invited emails become users. Visitors can enter as Guest: read-only,
  no personal data. The picker stays for local development and tests only and is refused in production.
- **Consequences:** the owner creates a free Google OAuth client and invites reviewers who need to try admin actions.
- **Refinement (phase 1):** guest access is a setting, off by default and on for the hosted demo. Guests may also
  publish held-back sample tenders on the stand-in portal (nothing else changes), because watching a tender go
  through the pipeline is the point of the demo. The cost is that visitors share one demo; the held-back list is
  short, so a guest cannot flood it, and drills that break a portal stay with signed-in admins.

### D-014: The labelled evaluation set is built from the sample data and says so
- **Context:** accuracy had no proof (T-03). The PRD's 300 tenders and 100 PDFs need real tenders and the team's time.
- **Decision:** a labelled set from the sample portals and fixtures, labelled by the developer, with a script that
  reports precision, recall and field accuracy. The README states that it is not real GeM data.
- **Consequences:** it proves the method and catches regressions, not real-world accuracy. The same script runs on a
  real labelled set when there is one.

### D-015: Outside services are built as adapters and switched off on the demo
- **Context:** real email, cloud storage and virus scanning need accounts and keys. Decided with the owner on 28 Dec.
- **Decision:** SMTP email, S3-compatible storage and ClamAV adapters, each tested against a local stand-in and switched
  on by settings.
- **Consequences:** the live demo keeps the simulated outbox and database file store.

### D-016: Pull requests are merged after CI passes, with merge commits
- **Context:** the history should show each step (P-03). Decided with the owner on 28 Dec.
- **Decision:** one pull request per phase; Claude reviews its own diff, waits for CI, then merges with a merge commit
  (not squash), so every small commit stays in `main`'s history.
- **Consequences:** a longer history, which is the point.

### D-017: Prettier at 120 columns, applied in one commit
- **Context:** very long lines (C-09).
- **Decision:** format the whole codebase once in a commit that changes nothing else, and list that commit in
  `.git-blame-ignore-revs` so `git blame` still shows who wrote each line.
- **Consequences:** one large but mechanical diff.

### D-018: The dependency audit reports first, then blocks
- **Context:** the new scan found 25 known vulnerabilities (S-11). Fixing them needs major upgrades (NestJS, zod,
  multer), which belong in the hardening phase with their own tests.
- **Decision:** in phase 0 the CI audit runs and reports without failing the build; phase 2 upgrades the dependencies
  and makes the audit blocking.
- **Consequences:** for phases 0 and 1, CI is green while known issues remain. They are listed in S-11.

### D-019: NestJS 11, not 12; cheerio replaced by a small reader
- **Context:** S-11 upgrades. NestJS 12 and the fixed HTML parsers are ES modules only; the apps build to CommonJS.
- **Decision:** NestJS 11.2.15 already ships the fixed multer, Express 5, body-parser 2 and file-type, so it is used
  instead of 12. cheerio's newest release still pins the vulnerable parsers, and forcing newer ones under it broke it,
  so `packages/connectors/src/html.ts` joins the fixed parsers directly with the same interface. Only that package
  loads ES modules through `require()` (TypeScript `module: node20`), which needs Node 22.12 or later.
- **Consequences:** Express 5 reads query strings without nested objects (`a[b]=1` stays a plain key); the dashboard
  sends filters as comma lists, so nothing changes for it. Moving to NestJS 12 later means moving the apps to ES
  modules, a separate piece of work.

### D-020: The outbound address check runs at connection time
- **Context:** S-08. Checking a host's address before the request leaves a gap: DNS can answer with a public address
  for the check and a private one for the connection (DNS rebinding).
- **Decision:** downloads go through an undici `Agent` whose `connect.lookup` resolves the name and refuses it if any
  address is private, local, link-local or IPv4 written as IPv6. The socket connects to the address that was checked.
  The stand-in portal on localhost is reached only with the explicit `allowPrivateHosts` option.
- **Consequences:** the connectors use undici's `fetch` rather than the global one, so the dispatcher can be passed.
  A proxy, if one is ever needed, must be added to the same agent.

### D-021: The document reader runs under Node's permission model, not a container
- **Context:** S-09. The reader parses files from strangers. A separate container per document is too heavy for the
  free hosting plan, which runs everything in one container.
- **Decision:** the reader stays a forked child process, started with `--permission`. It may read only the code and the
  OCR data folder, and write only the OCR cache. It may not start child processes. It has memory and time limits.
  This needs Node 22.13 or later, set in `engines`.
- **Consequences:** Node 22's permission model does not cover the network. The reader makes no network calls, but
  code that took it over could. A bug in the permission model or in a native add-on (the canvas used for OCR) could
  also escape. A container or a separate machine is the next step if the tool reads documents at scale.

### D-022: pg-boss 11 in its own schema; leases instead of advisory locks
- **Context:** pg-boss 10 depends on cron-parser 4, which has a known issue and no fixed release (S-11). pg-boss 12
  is ES modules only. pg-boss 11 cannot upgrade a version 10 schema in place. Separately, session advisory locks kept
  a pool connection for a whole document read or portal check (C-01).
- **Decision:** pg-boss 11 runs in a new schema, `pgboss_v11` (`QUEUE_SCHEMA` in `@tf/db`). On the first start after
  the upgrade the queue is empty: schedules are created again on start, and the sweeper (C-05) queues again any tender
  or document left mid-way. Runs that must not overlap hold a row in `job_leases`, renewed while they run.
- **Consequences:** jobs waiting in the old queue at the moment of the deploy are not carried over. Every job is safe
  to run twice and the sweeper finds stuck work, so the cost is a delay of a few minutes. The old `pgboss` schema is
  dropped by a migration in phase 3b, once no version 10 process can be running.

### D-023: Claude through the official SDK, with the cost reserved before each call
- **Context:** C-02, C-03, C-04. The old adapter called the HTTP API by hand, parsed the answer loosely and checked
  the spend cap after reading it, so parallel calls could all pass the cap.
- **Decision:** the reader uses `@anthropic-ai/sdk` with structured outputs (`output_config.format`) built from a zod
  schema, and checks the answer again with the same schema, so a bad answer still has its token use logged. Only an
  `end_turn` answer is used; `max_tokens`, `refusal` and `schema_enforcement_failed` fall back to the rule-based
  reader. Before a call, the worst-case cost (input from the text length, plus the full output allowance, at the
  prices in Settings) is reserved as an `ai_calls` row under a transaction-scoped lock; the call itself runs outside
  any transaction; the row is then settled with the real cost. The default model stays `claude-sonnet-5-5`.
- **Not done:** the API's server-side refusal fallback (`fallbacks`). It retries on another model with other prices,
  which the reservation does not cover, and the rule-based reader already handles a refusal. It can be added later
  with the reservation priced at the dearer of the two models.
- **Consequences:** a reservation is usually much larger than the real cost, so near the cap a call may be refused
  that would have fitted. That errs on the side of the cap. A reservation left by a process that died is marked
  abandoned after 15 minutes and still counts at its estimate for the rest of the day.

### D-024: One paging contract for every list
- **Context:** C-08. Lists had fixed caps and no way to read further; the tender list had its own cursor code, and
  ignored a cursor it could not read.
- **Decision:** every list takes `cursor` and `limit` (with a per-list maximum) and returns `{ items, nextCursor }`
  (`apps/api/src/paging.ts`). A cursor is base64url JSON of the last row's sort values in PostgreSQL's text form, cast
  back in the query, with a tie-breaking ID. Each value is checked against its kind before use, and a cursor that
  fails is a 400. A list whose order depends on the time (the review queue) puts that time in its cursor. The
  dashboard reads lists with `usePagedApi` and a "Load more" button.
- **Consequences:** the cursor is opaque, so its format can change; an old link to page two then gives a 400 and
  the person reloads. Totals are counted on the first page only. A chat-like view (the WhatsApp simulator) is not a
  list: it shows the latest messages with a capped `limit`.

### D-025: One source registry in code; files split by moving code, not rewriting it
- **Context:** C-09. Source IDs (`'gem'`, `'manual'`) were written in the scheduler, reports, seed, drills and manual
  entry, and 17 files were over 500 lines.
- **Decision:** `packages/core/src/sources.ts` holds every source: its row, its connector, and what it can do
  (keyword search, the quiet-portal alarm, a listed start time). Code asks `sourcesWith(capability)`; a test fails
  when code outside the registry, tests and the stand-in writes a portal ID as a string. Large files were split by
  moving whole declarations into topic files, checked statement by statement against the old file, so the split
  changes no behaviour. Where two parts would import each other, the shared helpers got their own file.
  `max-lines` is an ESLint error at 500, tests included.
- **Consequences:** a new portal is one registry entry plus its connector. The source rows stay in the database
  for history and status; the registry is what the code reads for behaviour. Two stand-in files stay over 500
  lines, named in the ESLint config with the reason: sample bid data, and one small server whose handlers share one
  mutable state object.

### D-026: Lines over 120: SQL and comments wrapped, product text left whole
- **Context:** C-09. Prettier (D-017) wraps code at 120 columns but never text inside a template literal or a
  comment, so SQL in template literals ran to 300 characters.
- **Decision:** SQL in template literals is broken before its keywords, only at spaces outside quoted values and
  never on a line that holds a `--` comment, by a script that refuses any file whose content changes with whitespace
  collapsed. Long comments are rewrapped. ESLint `max-len` 120 now fails lint for comments and code. Strings and
  template literals are exempt: messages, labels and class lists are not broken mid-sentence, and a short SQL string
  a few characters over stays as written.
- **Consequences:** 277 lines of strings remain over 120 (94 in the stand-in): product text, test names, CSS classes,
  sample data and XML. New SQL is wrapped by hand; review catches it, the linter does not.

### D-027: A quiet worker on a host that bills outbound traffic
- **Context:** On 29 Dec Render suspended the free demo for the rest of the month. Its free plan includes 5 GB of
  outbound traffic a month, and the database is at another provider (Supabase), so every query counts. The service
  sent about 9.7 GB in three days, around the clock with nobody visiting: about 150 MB an hour. Measured locally
  through a byte-counting proxy (`scripts/db-traffic.mjs`): each of the 2 small-host job slots fetched from all
  ~21 queues once a second, pg-boss's housekeeping ran a 4 KB statement per queue each minute, and every portal check
  rewrote and locked every listed tender, because the "unchanged" test compared jsonb text whose keys PostgreSQL
  reorders.
- **Decision:** In small-host mode a slot asks one short query which queues have a job ready (`readyQueues`, on
  pg-boss's own partial index) and fetches only from those. An idle slot waits 1, 2, 4 ... seconds up to
  `WORKER_IDLE_MAX_SECONDS` (10), and 1 second again once a job runs. pg-boss housekeeping runs every 5 minutes there,
  and its pool keeps connections for 2 minutes (each new one is a TLS handshake). A listing is compared with sorted
  keys; unchanged, it writes only its last-seen time and does not lock the tender. Normal mode is unchanged.
- **Consequences:** Measured for 5 minutes with the sample portal, API and worker running: to the database 85.8 → 3.7
  MB an hour (about 2.6 GB a month), from it 45 → 3.6 MB an hour. A new job waits up to 10 seconds when the worker
  has been idle, and a crashed job is retried up to 5 minutes later (a restart still retries it at once).
  `readyQueues` reads pg-boss's job table directly, as `recoverInterruptedJobs` already did, so a pg-boss upgrade
  must recheck it; its test fails if the table or states change.

### D-028: How the outside-service adapters behave
- **Context:** phase 6 adds SMTP email, S3-compatible storage and ClamAV scanning behind settings (D-015). Each needs
  a rule for what happens when the service is missing, slow or says no.
- **Decision:**
  - **S3** requests are signed in our own code (AWS Signature Version 4, about 60 lines) instead of the AWS SDK: one
    PUT and one GET is all we need. The signer is tested against AWS's published examples.
  - **Scanning fails closed.** While the scanner cannot answer, uploads are refused with a 503 and downloads fail
    their job and run again later. A file with a virus is never stored: an upload is refused by name, a download is
    recorded as failed and opens a Review item.
  - **SMTP email is "accepted", not "delivered"**: a mail server only takes the message. A busy or unreachable server
    is retried like WhatsApp (3 times); a refused address or a wrong password is not. Email has no "uncertain" state:
    the uncertain path re-sends WhatsApp only, and a duplicate email is better than a missing alert.
  - A service switched on without its settings stops the API and worker at start, in every environment.
- **Consequences:** a scanner outage stops uploads until it is back. Plain SMTP is allowed only to this machine or a
  private address outside production, for a local mail catcher. CodeQL (js/file-access-to-http) reports that file
  data reaches an outbound request in the S3 store: that is the store's purpose, the destination is only ever the
  configured S3_ENDPOINT, and the alert is left for the owner to review rather than worked around.

### D-029: Sources whose tenders arrive one by one
- **Context:** T-05 adds two sources that are not lists: alert emails in our own inbox (CPPP's lists need a captcha,
  which we never solve) and a licensed provider's feed. The list rules (EC-06 "zero rows is a failure", the nightly
  disappearance check, gap counting) would raise false alarms on them.
- **Decision:**
  - A third listing kind, `stream`, beside `paged` and `feed`. A stream check that finds nothing succeeds; a tender
    absent from a stream check keeps its status (only its own recheck changes it); no nightly reconciliation.
  - **The mailbox is read-only** (`EXAMINE`, `BODY.PEEK`), counts only allow-listed sender domains, and ignores mail
    that fails DMARC. An alert's link is never followed: downloading from a portal is that portal's connector's job,
    under its own permission review.
  - **The feed's key goes only to its own host**, and documents are downloaded only from that host.
  - Both start off. The mailbox's review is recorded as allowed (our inbox); the feed's waits for a signed licence.
- **Consequences:** alert tenders have no value or documents until an allowed portal connector reads the same
  tender. The alert formats follow the PRD's description, not real emails; the trial run checks real ones.

### D-030: A 3D landing page with three.js
- **Context:** phase 9a. The landing page should show what the tool does, in a way people remember, without
  making the dashboard slower or the free host's monthly traffic (D-027) run out.
- **Decision:**
  - **three.js** (MIT), pinned to one version, used only on the landing page. It is loaded with a dynamic import
    after the page has drawn, so the dashboard's bundle does not change.
  - **Everything is built in code**: the dossier, its pages, the score dial, the light. No model files, images or
    videos, so nothing new to host and nothing from another origin (the CSP stays as it is).
  - **One smoothed scroll value drives the scene.** The scene's moves are plain functions of that value in
    `src/lib/motion.ts`, with unit tests, so scrolling back plays it in reverse.
  - **The text never depends on the scene.** Headlines, buttons and the quote and score labels are HTML. The scene
    is not loaded when WebGL is missing, the visitor asks for reduced motion or data saving is on; the page then
    shows the same steps as plain sections.
  - The structure follows the "Auvane" design from the MotionSites 3D skill (a product that opens on scroll); the
    object, copy and colours are ours.
- **Consequences:** a landing visit downloads 144 KB more (three.js and the scene, gzip, measured on the production
  build), in its own chunk, only when the scene runs.
  Headless browsers draw WebGL in software, so the browser tests check that the scene draws, not how it looks; the
  screenshots are looked at by eye.
- **Superseded** by D-031 (phase 10): the dossier was replaced by a film of light fibres, and three.js removed.

### D-031: The landing page as a film of light fibres, in WebGL2 code
- **Context:** phase 10. The phase 9 dossier (D-030) looked clumsy next to the references the team pointed to:
  MotionSites' scroll films and walk-in flythroughs. Those are made from generated video. There is no image or
  video generator here, and about 15 MB of film per visit would use up the free host's 5 GB a month (D-027) within a
  few hundred visits.
- **Decision:**
  - **A film made of code:** MotionSites' "Energy Fibres" design, which its skill gives for software and data
    products, rebuilt for our story and colours. Thousands of glowing strands are instanced ribbons whose paths
    are worked out on the graphics card; light adds up in a half-float picture, two blurred copies give the glow,
    and a soft curve keeps bright overlaps from clipping. No images, video or fonts to download.
  - **Plain WebGL2, no library.** The film needs a handful of draw calls; three.js (D-030) is removed.
  - **One smoothed scroll value drives everything**, as in D-030: the fibres' keyframe tracks
    (`components/landing/film/tracks.ts`) and the text blocks' windows (`src/lib/film.ts`, unit-tested) read the same
    value, so a headline shows exactly while its part plays, and scrolling back plays it in reverse.
  - **The text never depends on the film.** The four blocks and the closing dashboard are HTML. Without WebGL2, with
    reduced motion or with data saving on, `<html>` gets `no-3d` and they read as plain sections.
  - **The app follows in CSS and shared components only** (`app.css`): a dark navy frame around light work areas,
    so long tender text stays easy to read. Motion explains a change (a page arriving, a number moving, a score
    filling) and reduced motion turns it all off.
- **Consequences:** the film's engine loads in its own chunk, only when it runs: 9 KB gzip, measured on the
  production build, against 144 KB for three.js and the old scene. It draws only while on screen and the tab is
  visible.
  Headless browsers draw WebGL in software, so the tests check that the film draws and the blocks move in order,
  and the screenshots are looked at by eye.
