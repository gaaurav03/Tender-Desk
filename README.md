# Tender Desk: software tender finder

**Live demo: [tender-finder-xrgj.onrender.com](https://tender-finder-xrgj.onrender.com)**  ·  Source: [github.com/gaaurav03/Tender-Desk](https://github.com/gaaurav03/Tender-Desk)

An internal tool for a software company that bids on government work. It watches Indian government tender portals (GeM, plus Maharashtra's NIC feed and Gujarat's nProcure) and picks out software engineering tenders. It reads each tender's documents and backs every fact with the page and sentence it came from, and scores the fit out of 100 with plain arithmetic in code. The team gets a WhatsApp alert with **Interested / Skip / Not relevant** buttons, and the tool tracks each tender until a person decides. It never submits a bid.

Built from the *Software Tender Finder PRD* (24 Dec 2026). Section numbers like §7 refer to that document. What changed after the review of 28 Dec, and why: [docs/plan/changes-after-review.md](docs/plan/changes-after-review.md).

| Landing page: a film of light fibres that plays as you scroll | One tender opened into its facts |
|---|---|
| ![Landing page: the headline beside a fan of glowing fibres that ends in a wall of beads](docs/screenshots/landing.png) | ![Landing page, step 2: one line of light splits into a brush, beside the quote from page 4](docs/screenshots/landing-read.png) |
| **Its score, in plain arithmetic** | **Home** |
| ![Landing page, step 3: the strands twist into an hourglass above the score broken into parts, 82 of 100](docs/screenshots/landing-score.png) | ![Home: counters, what needs action, source health](docs/screenshots/home.png) |
| **Tender page** | **Sources** |
| ![Tender page: score parts, eligibility with evidence, decision panel](docs/screenshots/tender.png) | ![Sources: health, policy review and runs for each portal](docs/screenshots/sources.png) |
| **WhatsApp simulator** | **On a phone (375 px)** |
| ![WhatsApp alert with Interested, Skip and Not relevant](docs/screenshots/whatsapp.png) | <img src="docs/screenshots/mobile-tender.png" alt="Tender page at 375 px" width="300"> |

More screens: [the landing page's last step, the dashboard rising out of the film](docs/screenshots/landing-alert.png), [sign-in](docs/screenshots/login.png), [tenders list](docs/screenshots/tenders.png), [review queue](docs/screenshots/review.png), [reports](docs/screenshots/reports.png), [add a tender](docs/screenshots/add.png), [settings](docs/screenshots/settings.png), [profile](docs/screenshots/profile.png), [not found](docs/screenshots/not-found.png).

On a phone: [landing](docs/screenshots/mobile-landing.png), [home](docs/screenshots/mobile-home.png), [tenders](docs/screenshots/mobile-tenders.png), [review queue](docs/screenshots/mobile-review.png), [sources](docs/screenshots/mobile-sources.png), [WhatsApp](docs/screenshots/mobile-whatsapp.png), [sign-in](docs/screenshots/mobile-login.png).

Retake them with `SHOTS=1 npm run e2e -- e2e/screenshots.spec.ts`. They are taken on a local copy, so links inside the
WhatsApp messages read `localhost:3000`; the live demo builds them from its public address (`WEB_URL`), and a
production start refuses a local one.

---

## Try the live demo

Open **[tender-finder-xrgj.onrender.com](https://tender-finder-xrgj.onrender.com)**: the landing page says what the tool does. Press **Try the demo**, then **Look around as a guest**. The guest view is read-only: every tender, score, piece of evidence, source and report is open, while team members' names, phone numbers and messages stay hidden. Invited people sign in with Google and get their own role. The site runs on free hosting: if nobody has used it for a while, the first page can take up to a minute to load. Everyone shares one demo, so you may see other visitors' changes.

> **If the link says the service is suspended:** the free host's monthly traffic allowance has run out (this happened
> once, on 29 Dec 2026; the cause is fixed, see D-027). It resets at the start of the month. Until then,
> [run it locally](#run-it).

A guest can publish sample tenders and watch them come through. The other drills below change the demo for everyone, so they need a signed-in admin, or run the app locally (two commands, under [Run it](#run-it)) where the development sign-in lets you be anyone.

The portals are stand-ins (see [What is real and what is simulated](#what-is-real-and-what-is-simulated)). The system treats them exactly like real portals, and **Sources → Demo controls** lets you change what they return:

| To see | Do this | What happens |
|---|---|---|
| A new tender found and alerted (guests too) | Sources → **Publish next GeM bid** | Within about a minute it shows on Home (`/home`), with its documents read and a score, and an alert arrives on the **WhatsApp** screen |
| A decision from WhatsApp | WhatsApp → open a reviewer → tap **Interested** or **Skip** | The tender's status changes on the dashboard. A second reviewer tapping later is told who already decided |
| A broken portal raising the alarm | Sources → pick a portal and **Captcha page** → **Make … return this**, then **Run now** on that source | The source pauses with a red banner on Home, and the admin is alerted. Set it back to **Normal**, then **Resume** it with a reason |
| Zero rows treated as a failure | Same, with **Empty page (zero rows)** | The run fails and no tender is closed, because an empty page is never treated as a quiet day |
| A changed closing date | Sources → **Issue change notice** with a bid number | The next check saves a new version, replaces the reminders and tells the people following it |
| Email when WhatsApp is down | WhatsApp → **Simulate outage** | Alerts fail, and after the fallback time (10 minutes, set in Settings) the same alert goes by email. No duplicates arrive when WhatsApp returns |
| Evidence for every fact | Open **GEM/2026/B/7704518** | Score 78, built from its parts. Each eligibility check links to the quote on the page it came from |
| Scoring you can change | Settings → **Scoring and terms** → **Preview on last 200 tenders** | Shows what moves up, down or out before you save a new rules version |

---

## What it does

| Area | Built |
|---|---|
| **Collect** | Checks GeM, Maharashtra and Gujarat on a schedule, one request at a time with pauses, and an honest User-Agent. A captcha or login page pauses the source and alerts the admin. Zero rows, a sudden drop in the portal's total or too many bad rows fail the run instead of looking like a quiet day. A nightly check catches tenders that disappear |
| **Classify** | Rules decide whether a tender is software work and what kind. Unclear ones (such as "Custom Bid for Services") wait in a **review queue** with keyboard shortcuts |
| **Read documents** | PDF text page by page, OCR for scanned or rotated pages (English and Hindi), Word, Excel and ZIP, each file opened in a separate sandboxed process. Every extracted fact keeps its page number and the exact quote; a value not in the document stays "Not stated" |
| **Score and check eligibility** | A score out of 100 from the PRD's points table, worked out in code and never by AI. Turnover, experience, deposit and similar conditions are each shown as Pass, Fail or Needs checking against the company profile |
| **Alert** | WhatsApp alerts with Interested, Skip and Not relevant buttons, going through a signed webhook. Email when WhatsApp is down, a daily digest, closing-date reminders (1 day and 4 hours), change-notice alerts, and a catch-up summary after downtime. Each message has a unique send key, so nobody gets the same one twice |
| **Team workflow** | Separate portal status and team status, with a state machine that explains disabled buttons. Assigning, comments, following, a pre-bid checklist, correcting facts, joining and splitting duplicates, and roles (Admin, Reviewer, Member). An audit log that cannot be edited |
| **Measure** | Reports on the PRD's targets (discovery delay, precision, closing-date accuracy, silent failures), a weekly blind recall sample and a feedback review. A health endpoint for an uptime monitor, and backups with a restore drill |

## Run it

You need Node 22+ and Docker.

```bash
npm install
npm run db:up             # PostgreSQL 16 in Docker, on port 5433
npm run build             # compile the TypeScript workspace packages
npm run db:migrate
npm run dev               # fake portals :4100, API :4300, worker, dashboard :3000
```

In a second terminal, once `npm run dev` is up:

```bash
npm run db:seed           # demo company, users, first quiet GeM import, a few decisions
```

Open **http://localhost:3000** (the landing page; the dashboard is at `/home`). Outside production the sign-in page also offers a development picker, so you can be anyone (production refuses it):

| Person | Role | What to try |
|---|---|---|
| Asha Rao | Admin | Sources, Settings, approving a bid |
| Vikram Iyer, Rohan Mehta | Reviewer | Deciding on tenders, the review queue, correcting facts |
| Neha Kulkarni | Member | Adding a tender by hand, checklist items |

Every value has a local default. Copy `.env.example` to `.env` only to change something.

To put the demo back to its starting state, for example after running the drills: `npm run demo:reset` (with `npm run dev` running). It resets the fake portal, then the database, then runs the seed again. The worker keeps running through it.

### Hosted demo

The live demo above runs this way, on Render's free plan with a free Supabase database.

The `Dockerfile` builds one image that runs the sample portal server, the API, the worker and the dashboard together (`scripts/start-production.mjs`). Only the dashboard is public, on `$PORT`; it forwards `/api` to the API inside the container. PostgreSQL is a separate managed database.

On first boot the container runs the migrations and, when the database is empty, imports the demo data (about a minute). A redeploy keeps the data. If any process stops, the container stops so the host restarts it.

| Setting | Value |
|---|---|
| `DATABASE_URL` | the managed PostgreSQL connection string. It must use TLS (`?sslmode=require`, or `no-verify` for Supabase's pooler) or the app refuses to start |
| `DATABASE_SSL`, `DATABASE_CA_CERT` | optional: `verify` with the provider's CA certificate also checks who the server is |
| `SESSION_SECRET` | 32 or more random characters |
| `WEB_URL` | the public `https://` address, used in links and sign-in cookies. Production refuses plain http |
| `GUEST_ACCESS` | `true` for a public demo: the read-only guest view. Leave it out for a real team |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in for invited people (below). `GOOGLE_ALLOWED_DOMAIN` limits it to a company domain |
| `UPLOAD_MAX_MB`, `DB_STATEMENT_TIMEOUT_MS` | optional: the upload size cap (25 MB) and the longest a query may run (30 s) |

Production refuses to start with `DEMO_SIGN_IN` set, the development `SESSION_SECRET`, a secret under 32 characters, or an http `WEB_URL`, and says which in one line.

### Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project, then **APIs & Services → OAuth consent screen**: user type External (or Internal for a Workspace company), app name, support email. Scopes: `openid`, `email`, `profile` only.
2. **Credentials → Create credentials → OAuth client ID**, type **Web application**. Authorised redirect URI: `https://<your address>/api/auth/google/callback` (locally `http://localhost:3000/api/auth/google/callback`).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the server. The sign-in page shows **Continue with Google** once both are set.
4. Invite people in **Settings → Users** with the email of their Google account. Only invited, active people get in, with the role the admin gave them; Google must have verified the email.

The flow is OpenID Connect with PKCE, a one-time state and nonce, and the ID token's signature, issuer, audience and expiry checked against Google's keys (`apps/api/src/google.ts`).

Optional: a volume at `/app/var` keeps raw portal pages across restarts. `ANTHROPIC_API_KEY` switches document reading to Claude.

**Free hosting (Render + Supabase + an uptime monitor).** `render.yaml` sets it up with everything working as it does locally, OCR included. A free Render instance has 512 MB, sleeps after 15 minutes without visitors, and loses its disk on every restart. Each limit has a setting:

| Limit | Setting | What it does |
|---|---|---|
| Disk wiped on restart | `FILE_STORE=db`, `FAKE_PORTAL_STATE=db` | Documents, uploads and the sample portal's state (demo calendar, published bids, change notices) live in PostgreSQL. Without the second, every restart would shift every sample date and look like a change notice on every tender |
| 512 MB | `MEMORY_LIMIT_MB=512` | Heap caps per process. OCR uses the compact `best_int` language models. Measured under a hard 512 MB cap with OCR on: peak about 450 MB |
| About 15 pooled connections | `DB_POOL_MAX=5`, `PGBOSS_POOL_MAX=2`, `WORKER_SLOTS=2` | The worker runs two jobs at a time and takes a job only when a slot is free, so a small pool never starves |
| Sleeps after 15 minutes | a free uptime monitor on `/api/health` every 5 minutes | Keeps it awake, so the worker collects all day. `/api/health` also fails when the worker stops checking in, so the monitor emails you |
| 5 GB of outbound traffic a month, and the database is elsewhere | `WORKER_SLOTS` (small-host mode), `WORKER_IDLE_MAX_SECONDS=10` | The worker asks once which queues have work and waits longer while idle; pg-boss housekeeping runs every 5 minutes. Measured: about 3.7 MB an hour to the database with the demo running, about 2.6 GB a month (it was 86 MB an hour, and the demo was suspended on 29 Dec). Measure your own with `node scripts/db-traffic.mjs` (D-027) |
| No terminal on the free plan | Sources page, **Demo controls** (admins) | Publish a sample tender, break or fix a portal, issue a change notice: the drills, from the browser |

Supabase is the database because its free plan has no hourly compute limit; an always-on worker would use up Neon's free compute hours by mid-month. One free web service uses about 744 of Render's 750 free hours a month, so do not add a second free service to the same Render workspace. Supabase's free plan has no automatic backups.

**Smoke test after a deploy.** `npm run smoke -- https://<your address>` checks the site from outside, read-only:
the landing and sign-in pages, `/api/health` (database and worker), HTTPS headers, that the development sign-in is
off and that pages and the API need a session. Then, as a guest: home and tenders load, no tender links to a private
or local address, unknown addresses give a readable 404, and a guest cannot list the team. Then by hand: open
**GEM/2026/B/7704518** (score 78, each check linked to its quote), and **Sources → Publish next GeM bid**, which should
reach Home within about a minute, and the WhatsApp screen for a signed-in person (guests cannot read messages).

Test the image locally against an empty database with `docker build -t tender-finder .`, then `docker run -p 3000:3000 -e DATABASE_URL=... -e SESSION_SECRET=<32+ characters> -e WEB_URL=https://... -e GUEST_ACCESS=true tender-finder`.

---

## Five-minute walkthrough

1. **Home** answers three questions: what is new, what needs a decision, and what is about to close. A source that is failing shows a red banner, so an empty list never looks the same as a broken scraper.
2. Open **GEM/2026/B/7704518**, the PRD's worked example. It scores **78**, built from the parts of the score. Each eligibility check shows what the tender asks, our figure and the result, with a link to the quote on the page it came from. Values that are unknown say "Not stated" and are never guessed.
3. Open **WhatsApp**, a phone-style view of every message the system sent. Tap **Interested** or **Skip** on an alert. The tap is signed and posted to the real webhook (`POST /webhooks/whatsapp`), queued and handled once, so the tender's status changes exactly as it would from a phone. Tick "deliver twice" to see a duplicate press ignored (EC-44).
4. **Review queue:** a vague "Custom Bid for Services" waits for a person. Use `J`/`K` to move, then `R` (relevant) or `N` (not relevant).
5. **Run the failure drills**:
   ```bash
   npm run drill -- captcha                          # source pauses, admin is alerted (EC-07)
   npm run drill -- empty                            # run fails, no tender is closed (EC-06)
   npm run drill -- corrigendum GEM/2026/B/7729981 48   # closing date +48h: new version, reminders replaced, followers told
   npm run drill -- nightly                          # a followed bid disappears; the 1 AM check finds it Cancelled on its own page (EC-08)
   npm run drill -- catchup                          # worker off for hours: one summary, individual alerts only for bids closing within 5 days (EC-09)
   npm run drill -- whatsapp                         # WhatsApp down: email goes out instead, no duplicates afterwards
   npm run drill -- documents                        # a scanned PDF is read by OCR; OCR values are shown as "Needs checking"
   npm run drill -- gap                              # the NIC home page feed misses rows; a possible gap is recorded
   npm run drill -- publish                          # a new bid appears; the next check alerts on it
   npm run backup:restore-drill                      # restore the latest backup to a new database and open a dashboard on it
   ```
   The captcha drill leaves GeM paused on purpose: on **Sources** it can only be resumed with a written reason, and the other GeM drills wait until it is. The AI-unavailable and AI-spending-cap drills are integration tests (`npm run test:integration`). Run `npm run demo:reset` afterwards, because the drills change the demo data.
6. **Duplicates:** on any tender, **Join a duplicate…** finds the same tender listed elsewhere and joins it. The joined copy says where it went, stops its reminders and refuses status changes; **Split** puts everything back. Similar tenders are only ever suggested in the review queue, never joined automatically.
7. **Reports:** the §1 targets measured from stored records (discovery and alert delay, precision, closing-date accuracy, silent failures), the weekly blind recall sample of 200 listings, the weekly feedback review of which rules caused wrong results, and which sources produce useful tenders.
8. **Settings → Scoring and terms:** change a weight, click **Preview on last 200 tenders** to see what moves up, down or out, then save it as a new rules version. Old scores keep the version they were made with (EC-43).

---

## What is real and what is simulated

| Part | State | Why |
|---|---|---|
| Collection, pipeline, matching, scoring, eligibility, reminders, roles, audit, reports, backups | **Real**, against PostgreSQL and the pg-boss queue | |
| GeM portal | **Simulated** by `apps/fake-gem`, which serves listing pages, PDF bid documents, change notices, reverse auctions and captcha or login pages in the shape of the public site | PRD §4 and Phase 0: read the terms and robots.txt first and get a written yes, and the PRD records that GeM's robots.txt could not be read. The connector (`packages/connectors/src/gem`) is tested on saved pages; it points at the real site by changing `GEM_BASE_URL` once that review allows it |
| Maharashtra (NIC home page feed) and Gujarat nProcure | **Simulated** by the same fake server, in the shapes PRD §4 describes | Same Phase 0 reason. Each connector folder has a README with its terms review, sample pages and known problems |
| WhatsApp | **Simulated** delivery. Replies take the real webhook path, including the signature check | The Cloud API needs Meta business verification and approved templates (days). The `CloudApiWhatsApp` adapter is written; set `WHATSAPP_MODE=cloud` with a token to switch |
| Email fallback | Written to an outbox shown on the WhatsApp screen. **SMTP adapter written**: `EMAIL_MODE=smtp` | No mail server needed for the demo. See "Switching on outside services" |
| File storage | Local disk, or PostgreSQL on the demo (its disk is wiped on restart). **S3-compatible adapter written**: `FILE_STORE=s3` | No cloud account needed for the demo |
| AI document reading | **Deterministic reader** by default. Claude is used when `ANTHROPIC_API_KEY` is set | Both sit behind one `AiReader` interface. Every answer, from either, must quote text that exists on the stated page, or the field stays unknown (§8). Cost is logged per call, with a daily cap: the admin is warned at 80%, and AI reading pauses at 100% while collection carries on |
| Sign-in | **Real**: Google sign-in (OpenID Connect) for invited people, sessions kept on the server and revocable, a read-only guest view for the public demo. A development picker exists only outside production | Microsoft sign-in is not built. Two-step verification is whatever the Google account enforces |
| Document formats | **Real**: PDF text page by page, Tesseract OCR in English and Hindi for scanned or rotated pages, Word, Excel and ZIP (at most 100 files, 500 MB unpacked, 2 levels) | Each file is opened in a separate process with no network, a 2 GB heap and a 5-minute limit. **Virus scanning** through ClamAV is written and off on the demo: `VIRUS_SCAN=clamav` |

### Switching on outside services

Each one is off on the demo and needs only settings (D-015). With a service switched on but a setting missing, the
API and worker refuse to start and say which setting.

| Service | Settings | What changes | Tested against |
|---|---|---|---|
| Email over SMTP | `EMAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, and `SMTP_USER` with `SMTP_PASS`. `SMTP_SECURE=true` for port 465; otherwise STARTTLS is required | Fallback emails go to the mail server and show as "accepted" (the server took it) rather than "delivered". A busy or unreachable server is retried 3 times; a refused address is not | A local SMTP server (`smtp-server`) in `smtp.test.ts` |
| S3-compatible files | `FILE_STORE=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; `S3_PATH_STYLE=true` for MinIO, R2 and most non-AWS services. https only in production | Documents and uploads go to the bucket. Requests are signed with AWS Signature Version 4, no SDK | AWS's published signature examples, and a local stand-in, in `s3-store.test.ts` |
| Virus scanning | `VIRUS_SCAN=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT` (3310) | Uploads with a virus are refused by name; downloaded documents with one are not kept and go to Review. While the scanner cannot answer, uploads are refused and downloads wait and retry: nothing goes through unscanned | A stand-in clamd and the EICAR test file in `clamav.test.ts`; uploads and downloads in `virus-scan.itest.ts` |
| Alert mailbox | `MAILBOX_HOST`, `MAILBOX_USER`, `MAILBOX_PASS` (an app password); `MAILBOX_PORT` (993), `MAILBOX_FOLDER`, `MAILBOX_SENDERS`. Then turn on **Alert mailbox** under Sources | Portal alert emails (CPPP, GeM) in our own inbox become listings. Read-only IMAP; forged senders and other senders are ignored; documents are never fetched from an alert. See `packages/connectors/src/mailbox/README.md` | A stand-in IMAP server in `imap.test.ts`; sample emails in `mailbox-source.test.ts` |
| Licensed feed | `FEED_URL`, `FEED_API_KEY`, the provider's host in `APPROVED_DOCUMENT_HOSTS`. Record the licence on **Licensed tender feed** under Sources, then turn it on | A provider's tenders arrive as listings, with documents from the provider only. See `packages/connectors/src/feed/README.md` for the API it expects | Sample answers and a stand-in API in `licensed-feed-source.test.ts` |
| WhatsApp Cloud API | `WHATSAPP_MODE=cloud`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` | Alerts go to real phones | Request shapes and errors in `messaging.test.ts` |
| Claude | `ANTHROPIC_API_KEY` | Free-form sections are read by Claude, within the daily AI spending cap | `ai-drills.itest.ts` |

To try them for real on one machine: `docker run -p 1025:1025 -p 8025:8025 axllent/mailpit` (SMTP on 1025, its inbox
on 8025; outside production, plain SMTP is allowed to this machine or a private address), MinIO for S3
(`S3_PATH_STYLE=true`), and `clamav/clamav` for scanning.

---

## Architecture

The stack is the one PRD §12 names: one TypeScript codebase, two running programs, no microservices.

```
apps/
  web/          Next.js dashboard (App Router, Tailwind). Talks to the API through /api on the same origin
  api/          NestJS HTTP API and WhatsApp webhook. Roles are checked on every request
  worker/       NestJS standalone: pg-boss workers plus schedules. Heavy PDF work never runs in the API
  fake-gem/     Stand-in portal for development and failure drills
packages/
  domain/       Pure functions: work type, score, eligibility, status rules, money, dates, alert level.
                No database or network code
  connectors/   TenderSource interface; one folder per portal (gem, nic, nprocure), each with saved sample pages
                and a README
  documents/    Download checks, PDF text, OCR, Word/Excel/ZIP, sandboxed reading, GeM field reading,
                evidence verification, AiReader
  messaging/    WhatsApp (simulator and Cloud API) and email
  db/           SQL migrations, pool, transactions, advisory locks, audit
  core/         Use cases that join them: ingest, pipeline, workflow, inbound replies, scheduler, drills
  config/       Validated settings and the starter rules from §15
```

**Pipeline.** Each job is safe to run twice and carries only record IDs:

```
source.check → tender.classify → document.download → document.read → tender.assess → message.send
```

A tender row and its next job are written in **one transaction**, because pg-boss uses the same PostgreSQL. A crash at any step resumes from the last saved step. Every message has a unique send key (tender, version, type, recipient, time slot), so the database refuses a second copy of the same message.

**Decisions worth noting:**

- **The score is never the AI's.** The AI (or the deterministic reader) supplies facts and a work type; `domain/scoring.ts` adds up the points table from §7. A document that tells the AI to mark it relevant changes nothing (EC-34).
- **Unknown is not zero.** Money is stored as whole paise in `bigint`, with the original text kept. A missing deposit is `null`; "no deposit required" is `0` with a quote. A missing turnover year makes eligibility *Needs checking*, never *Pass* (EC-41).
- **Two statuses, never one.** `portal_status` (what the portal says) and `team_status` (what we are doing) are separate columns. Team changes go through a state machine in `domain/status.ts`. The API returns 409 when `expectedVersion` is out of date and 422 when a move isn't allowed; disabled buttons say why.
- **History cannot be edited.** `tender_versions`, `decisions` and `audit_log` have triggers that reject UPDATE and DELETE.
- **Silent failure is a failure.** These all fail the run and raise an alarm instead of looking like a quiet day:
  - zero rows on a source that normally has rows;
  - more than 5% of rows failing validation;
  - the portal's own total changing by more than 40%;
  - a captcha or login page returned with status 200;
  - no new GeM tender for 60 minutes in working hours.
- **Polite collection.** Requests go one at a time per portal, at least 2 s apart plus random jitter, and the User-Agent names the system honestly. A 403 or captcha pauses the connector instead of retrying, and after five failed runs in a row the source pauses.

---

## Tests

Five layers, each runnable on its own, plus an accuracy report:

```bash
npm test                  # unit tests: domain, documents, connectors on saved pages, messaging, worker schedules
npm run test:integration  # real PostgreSQL and job queue (a separate _test database): pipeline, every API route
npm run e2e               # browser tests at 1440 px and 375 px (a separate _e2e database; see below)
npm run journey           # 61 checks through the running API, from adding a tender to Won
npm run eval              # matching and field accuracy on the labelled sample set (no database, no AI)
npm run drill -- <name>   # the §13 failure drills against the fake portal
npm run trial:report      # yesterday's trial report to var/trial/<day>.md (or: -- YYYY-MM-DD)
npm run smoke -- <url>    # read-only check of a running deployment (default http://localhost:3000)
npm run typecheck
```

- **Browser** (`e2e/`, Playwright): every page as a guest and as an admin, at desktop size and at 375 px, with no
  sideways scrolling and no console or server errors; what a guest and a member cannot see; signing out; a reviewer
  starting a review and commenting; an admin adding a tender; the landing page; form errors; the review queue,
  sources and WhatsApp screens laid out for a phone. `SHOTS=1 npm run e2e -- e2e/screenshots.spec.ts` retakes the
  pictures in `docs/screenshots`. `npm run e2e` needs ports 3000, 4100 and 4300 free and
  PostgreSQL on 5433; it builds the dashboard, starts the sample portal and API on a fresh `tender_finder_e2e`
  database, imports the demo data and stops everything afterwards. `E2E_BUILD=0` reuses the last build. On Windows it
  uses the installed Edge; CI installs Chromium. Server logs go to `var/e2e-*.log`.
- **API sweep** (`apps/api/src/api-contract.itest.ts`): every route called with a junk body, an injection-shaped
  ID and a junk query answers with a 4xx and a readable message, never a 500.
- **Integration** (`packages/core/src/repeat-safety.itest.ts`) is the PRD's "repeat safety": every pipeline step run twice stores one document and sends one alert per person. It also covers:
  - the database refusing a second message with the same send key;
  - a double send calling the provider once;
  - the same button press delivered twice (EC-44);
  - Interested and Skip from two reviewers at the same moment, where the first answer stands and the second person is told who decided (EC-45);
  - unknown numbers (EC-47);
  - two dashboard saves racing for one version;
  - the AI provider being unavailable, and the AI spending cap being reached (two of the §13 drills).
- **Journey** (`scripts/journey.mjs`) walks every rule of the team-status table with the real roles: 403 for the wrong role, 422 for a move that isn't allowed, 409 for an outdated version. It also checks the checklist gate, the manual-reminder limit, fact correction, and join and split. It adds a few tenders to the demo data each run; `npm run demo:reset` clears them.

Tests are named by the PRD's edge-case IDs (`EC-06`, `EC-21`, `EC-35` …) so each requirement can be traced to its test. The domain package covers:

- every score band;
- the worked example (78);
- each eligibility result;
- every status move;
- lakh/crore parsing and Indian number grouping;
- day-month-year dates and 24:00 vs 00:00.

Failure drills (`npm run drill -- …`) run against the live database and fake portals and print PASS/FAIL for each check. All eight §13 drills exist: captcha (`captcha`, `login`), zero rows (`empty`), worker stopped (`catchup`), WhatsApp unavailable (`whatsapp`), closing date changed (`corrigendum`), AI unavailable and AI cap (integration tests), and backup restore (`npm run backup:restore-drill`). Extra drills: `error`, `nightly`, `gap`, `documents`.

**Accuracy** ([eval/report.md](eval/report.md)). 94 tender titles and 39 sample bid documents, each with the answer
a person would give (`eval/titles.json`, `eval/documents.json`). `npm run eval` runs the same steps as the pipeline,
with the rule-based reader, and reports precision and recall for keeping software work and accuracy for each field
read from a document. On this set no software tender is rejected and nothing else is scored; the uncertain ones go to
a person. CI fails when a number falls below `eval/summary.json`. **It is built from the sample data** (D-014): the
sample documents share one layout, so field accuracy here is not what real GeM documents would give. The PRD's
300 real tenders labelled by the bid team can be dropped into the same files and the same script.

**Backups.** `npm run backup` writes a compressed `pg_dump` to `var/backups` and keeps the last 14. The restore drill loads the latest one into a new database, checks every table and the append-only triggers, then starts a second API and dashboard on it and opens a tender page.

---

## How I read the gaps in the PRD

| PRD says | Reading used |
|---|---|
| New → Skipped has no condition; Reviewing → Skipped needs a reason | A skip always needs a reason. The WhatsApp Skip button asks for one too |
| Status buttons need Reviewer; Members also get alerts | Reviewers and Admins change status from WhatsApp. A Member's tap is saved as interest and they are told a reviewer will decide |
| "Fails eligibility: dashboard and digest whatever the score" | A tender that fails eligibility never gets an instant alert, even at 70 or more. It goes in the digest with the exact failed condition |
| Send key = tender + version + type + recipient | The reminder's due time is added, so the 1-day and 4-hour closing reminders on one version don't collide |
| Time-left points depend on when the score was worked out | An assessment is a snapshot that shows when it was made. Open tenders are scored again when the profile or rules change |
| EC-16: a Missed tender is extended | Missed returns to Reviewing automatically. Skipped stays skipped and the person who skipped it is told once |

---

## Not done

- **Live portals.** The connectors read the fake portals. Pointing them at the real sites waits on the Phase 0 terms and robots.txt review, and their page parsing will need adjusting to the real pages.
- **Real WhatsApp delivery** waits on Meta business verification and approved templates. The Cloud API adapter is written but switched off.
- **Microsoft sign-in.** Google sign-in is built; Microsoft Entra would be a second OpenID Connect provider in the same shape.
- **Expiring file links** straight from S3-compatible storage: files are passed through the API. S3 storage and ClamAV scanning are written and off on the demo; files are kept under `var/` locally, or in PostgreSQL on the hosted demo (`FILE_STORE=db`).
- **The Unknown branch of EC-08** (a tender's own page also fails to load) has no drill, because the fake portal always answers.
- **Phase 3 portals** (Karnataka, other state systems, railways and public companies). The alert mailbox and licensed feed from §4 are written and off until set up (see "Switching on outside services").
- **The 14-day trial and the labelled sets** (300 tenders, 100 PDFs) need real data and people. The plan is in [docs/plan/trial-run.md](docs/plan/trial-run.md), and the tooling for it exists: `npm run trial:report` (one page a day), feedback, the weekly recall sample and the targets report.

> Check the official portal before acting. Dates and conditions can change.
