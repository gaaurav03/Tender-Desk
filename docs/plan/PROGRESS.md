# Progress notes

Newest first. One entry per working session or pull request: what was done, what was checked, what is next.

---

## 1 Jan 2027: A film of light fibres, and the app in its style (phase 10, U-01, U-02)

Branch `phase-10/fibre-film`.

**Why:** the 3D dossier of phase 9 read as clumsy, and the working screens looked the same as before. The team
pointed to MotionSites' scroll films and walk-in flythroughs as the bar.

**Done:**
- **Landing (D-031):** the top of the page is one continuous film of light fibres, drawn in WebGL2 code
  (`components/landing/film/`), played by the scroll:
  - **watch:** a fan of listings streams in from the right and ends in a ragged wall of beads;
  - **read:** one bright line passes the wall and splits into a brush of facts, beside the quote from page 4;
  - **score:** the strands twist into an hourglass above the score broken into its parts, 82 of 100;
  - **alert:** the hourglass collapses into a tube that flies past the lens and opens into an iris, from which the
    Tender Desk home screen rises with the WhatsApp alert beside it.
  - The text blocks are HTML: headlines slide in word by word, eyebrows decode, and each block leaves with the
    scroll. Only one shows at a time. Without WebGL2, with reduced motion or with data saving on, they read as plain
    sections.
  - After the film, "How it works" and "What it will not do" are dark glass cards that fade up as they arrive.
  - three.js is removed; the engine is 9 KB gzip, in its own chunk, against 144 KB before.
- **The app (`app.css` and the shared components):**
  - a dark navy sidebar, top bar and bottom tabs with the film's glow; the active item glows;
  - page headers with the landing page's ring and a line of light under the title;
  - cards with depth, icon chips in card headers, a breathing glow behind empty states;
  - counters count up, score rings fill, the active tab's bar grows in;
  - sections and list rows rise in one after another, and rows light up on hover;
  - dark buttons and bars use the frame's navy (a new `navy` colour token).

**Checked:**
- Film frames at 1440 and 390 px, looked at by eye at every beat. Fixed from them: text was hard to read over the
  brush and the iris (scrims, a darker glass, the brush moved right and made to fall), the hourglass was too big, the
  tube had a cut end, and on phones the hourglass touched its label.
- Every dashboard screen at 1440 and 390 px. Fixed from them: a disabled dark button drew white on white (the
  gradient was read as a colour), and a few buttons were still plain black.
- Full browser suite on a fresh build: 68 passed, 8 skipped by design. The first run caught a hidden block that
  stayed visible for 0.8 s when the film started (it made the tilted dashboard look wider than a phone); hiding now
  waits only for blocks that are leaving.
- After the phone polish, the landing tests and the public screenshots again on a fresh build: 12 passed.
- Every screenshot retaken with the worker running (36 pictures) and looked at.
- Unit tests 301 passed; lint, format and typecheck pass. The engine's chunk: 9 KB gzip.

**Next:** merge after CI, deploy, then run the smoke test on the live site.

---

## 1 Jan 2027: A polished dashboard (phase 9b, U-02)

Branch `phase-9/dashboard-polish`.

**Done:** depth and motion in the existing screens, with no 3D inside the working screens and nothing new to
download.
- **Shared styles:**
  - cards get a soft contact shadow and a wide faint one;
  - linked counters lift on hover;
  - buttons press down; the brand button and the logo mark share the landing page's blue gradient;
  - the active menu item gets a blue edge and icon;
  - every new page rises in over 280 ms (reduced motion turns it off).
- **Sign-in page:** the side panel is the landing page's dark room, with the dossier drawn in CSS 3D.
- **404 and error pages:** the same room, with a floating stack of pages in CSS 3D carrying the code. No script, so
  they still work when the app around them has failed. Their main button uses the brand style.
- **Forms:** the error summary gets a red edge, a shadow and a short rise, on top of taking the focus and linking to
  each field (phase 7b).
- **README:** the landing page's steps are in the picture table. A note says why the local screenshots' WhatsApp
  links read `localhost:3000`: the live demo builds them from `WEB_URL`, and a production start refuses a local one.

**Checked:**
- Full browser suite on a fresh build: 68 passed, 8 skipped by design.
- Every screenshot retaken with the worker running (36 pictures at 1440 and 375 px) and looked at: home, sign-in,
  404 and the landing steps at both widths.
- Lint, format and typecheck pass.

**Next:** deploy, then run the smoke test on the live site.

---

## 1 Jan 2027: A 3D landing page (phase 9a, U-01)

Branch `phase-9/landing-3d`.

**Done:**
- The landing page opens with a pinned 3D stage behind four steps of HTML: **watch, read, score, alert**
  (`components/landing/`, D-030). The scene, built in code with three.js:
  - a navy tender dossier;
  - its cover swings open and six printed pages fan out;
  - page 4 comes forward with the quoted value lit, and an HTML pin reads "Page 4 · ₹45,00,000";
  - a 100-tick dial fills to 82, coloured by score part (40 + 15 + 8 + 10 + 7 + 2, the starter rules);
  - the dossier shrinks above the example WhatsApp alert while a green ring sends it.
- One smoothed scroll value drives every pose. The curves are in `src/lib/motion.ts`, with unit tests, so scrolling
  back plays it in reverse.
- The page's text never depends on the scene. Without WebGL, with reduced motion or with data saving on, `<html>`
  gets `no-3d` and the steps read as plain sections.
- The structure follows the "Auvane" design from the MotionSites 3D skill (installed for this); the object, copy
  and colours are ours.

**Checked:**
- Screenshots of every step at 1440 and 390 px, looked at by eye. Fixed from them:
  - page 4 was hidden behind page 1, then covered the text;
  - the glow washed out the quote;
  - the alert step had a gap under its headline and its object ran off the top.
- Browser tests (10 passed at both widths):
  - the scene draws and the steps change in order, forwards and back;
  - without WebGL and with reduced motion the page reads the same;
  - no console errors and no sideways scroll.
- three.js is one chunk of 144 KB gzip, fetched only when the scene starts.
- Lint, format, typecheck and the new motion tests pass.
- Unit tests: the two S-12 timing tests (500 ms limit) failed locally at 550–580 ms. The same happened with this
  change set aside, and they passed when run alone, so this is load on this machine; CI runs them.

**Next:** 9b, the dashboard polish, then retake every screenshot.

---

## 1 Jan 2027: Live check (phase 8, T-06)

Branch `phase-8/live-check`.

**Done:**
- Render's monthly allowance reset and the service answered again, but it was still running PR #22 (29 Dec): the
  pushes of PRs #23–#33 came while it was suspended, so none of them had deployed, D-027's quiet worker included.
  Deployed `main` at f31ed69 by hand from Render (live at 04:59 UTC).
- `npm run smoke -- https://tender-finder-xrgj.onrender.com`: 18 of 18 checks passed (guest access is on there, so the
  guest checks ran too).
- The two steps by hand, done through the API as a guest:
  - GEM/2026/B/7704518 shows score 78 and 37 facts, each with its page and quote;
  - "Publish next GeM bid" published GEM/2026/B/7746388, and it was in the tender list about 30 seconds later.
  - The WhatsApp screen refuses a guest (403, by design: messages are personal data), so the alert there needs a
    signed-in person to see. The README step now says so.
- README: the suspension note no longer names a date that has passed. changes-after-review.md: the live check moved
  out of "Still waiting".

**Lesson:** after a suspension, check which commit is live before testing; Render does not deploy the pushes it missed.

**Next:** watch the outbound traffic on Render's usage page over the first days. D-027 measured about 2.6 GB a month
locally, under the 5 GB allowance.

---

## 30 Dec 2026: Docs and release (phase 8, T-06)

Branch `phase-8/release`.

**Done:**
- `npm run smoke -- <url>` (`scripts/smoke.mjs`): a read-only check of a running deployment from outside, through the
  dashboard address only. It checks:
  - the landing and sign-in pages, `/api/health` (database and worker), and HSTS and CSP on https;
  - that the development sign-in is off, and that pages and the API need a session;
  - as a guest: home and tenders load, no tender links to a private address (U-03), unknown addresses give readable
    404s (U-06), and the team list is refused.
- README:
  - a smoke-test section under "Hosted demo", with two steps done by hand;
  - a note on the suspended demo;
  - the new commands, and the browser tests' scope.
- CLAUDE.md lists `e2e`, `trial:report` and `smoke`.
- [changes-after-review.md](changes-after-review.md): a one-page account of what changed after the review and why.

**Checked:**
- The smoke test passed 15/15 against `npm run dev` with guest access on (8/8 with it off).
- README and docs/plan links: every relative link and in-page anchor resolves. GitHub and Google answer. The live
  site answers 503 while Render has it suspended.

**Waiting:** Render suspended the demo on 29 Dec (monthly traffic). On 1 Jan, when the allowance resets: resume it,
deploy the latest `main`, run `npm run smoke -- https://tender-finder-xrgj.onrender.com`, and record the result here.
That is the last part of phase 8's acceptance. Done on 1 Jan; see the entry above.

---

## 30 Dec 2026: Phone layout and screenshots (phase 7d, U-02, U-07)

Branch `phase-7/layout`.

**Done:** every screen photographed at 1440 and 375 px (`e2e/screenshots.spec.ts`) and looked at by eye. Fixed what
the 375 px pictures showed:
- Review queue: the detail sits below the list on a phone, so picking an item now scrolls to it. Confidence reads
  "62% sure" instead of "0.62".
- WhatsApp: people are a sideways strip on a phone, so the chat starts on the first screen, and the chat is sized to
  the screen instead of a fixed 560 px.
- Sources: each run is a short block on a phone instead of a ten-column table scrolled sideways; "No runs yet" is one
  line instead of a large empty box. The runs list moved to `sources/runs.tsx`.
- Sign-in: role descriptions wrap instead of being cut off.
- Screenshot runs start the worker, so the pictures show a running app, and each picture is one screen (a full-page
  picture drew the fixed bottom bar in the middle). The README shows the landing page and links every screen.

**Checked:** `e2e/layout.spec.ts` at 375 px (picking a review item brings its detail into view; runs read as blocks
with no visible table; the chat is on the first screen; nothing scrolls sideways) and at 1440 px (the runs table
stays). Full browser suite 62 passed at both sizes; lint, format, typecheck and unit tests clean.

**Next:** phase 8, the hand-over (T-06).

---

## 30 Dec 2026: Landing page (phase 7c, U-01)

Branch `phase-7/landing`.

**Done:**
- A public landing page at `/` (`apps/web/src/app/page.tsx`): what the tool does, an example WhatsApp alert, how it
  works in four steps, and what it will not do (submit a bid, guess a number, let AI decide the score, force its way
  into a portal). Static text only, so a public route carries no personal data. Someone signed in is offered the
  dashboard instead of "Try the demo".
- The dashboard moved to `/home`: navigation, logo, sign-in redirect, Google sign-in callback, 404 and error pages.
  The proxy lets `/` through without a session.
- "Try the demo" opens the sign-in page rather than promising guest access or Google sign-in, either of which a
  deployment may have switched off.

**Checked:** browser tests at both sizes (`landing.spec.ts`): the page loads for a visitor with no errors or
sideways scrolling and names no team member; the button leads to sign-in; a signed-in person reaches `/home`. The
Google callback test now expects `/home`. Screenshots looked at by eye at 1440 and 375 px.

**Next:** phase 7d, the layout pass with committed screenshots (U-02, U-07).

---

## 30 Dec 2026: Ended tenders and form errors (phase 7b, U-04, U-05)

Branch `phase-7/closed-forms`.

**Done:**
- **U-05, one rule for "ended"** (`endedReason` in `packages/domain/src/status.ts`): the portal saying closed, under
  evaluation, awarded or cancelled wins over a closing date still ahead; otherwise a past closing time means closed.
  - Status changes: an awarded or evaluated tender can no longer be pursued (before, only the clock and "cancelled"
    were checked). A submitted bid can still record won or lost.
  - Screens: the countdown shows "Awarded", "Cancelled" or "Under evaluation" in grey; the alert badge and the alert
    colour of the score ring go; the pursuit buttons are hidden, not shown disabled, with a line saying why.
  - Lists: the home counts and "needs action", the "open" and "closing within N days" filters, and the review
    queue's urgent group all use the same rule (`STILL_OPEN`, built from the domain's list).
- **U-04, forms.** A summary at the top of a refused form (add tender, company profile, my profile) takes the focus
  and links to each field. Every rule is on screen before it is broken: the 5-character title, the 2-character name,
  the 3-character change note. The client and the server use the same words. A disabled Save says why in text, not a
  tooltip. Files over the limit are no longer dropped silently. `Field` ties its label and message to its control
  (`htmlFor`, `aria-describedby`, `aria-invalid`), giving one an id when the page did not.

**Bug found on the way:** the tender list's "Closed" filter answered 500. `'closed'.endsWith('d')` is true, so it
was read as "N days" with N = NaN. Fixed and covered by `ended-tenders.itest.ts`.

**Checked:** `status-ended.test.ts` (unit); home, detail actions and list filters with an awarded tender against
PostgreSQL (`ended-tenders.itest.ts`); the error summary, its focus, its links and the title rule in the browser at
both sizes (`forms.spec.ts`). Unit 288, integration 200, browser 54/54.

**Next:** phase 7c, the landing page (U-01).

---

## 30 Dec 2026: Error pages, icons and links people can open (phase 7a, U-03, U-06)

Branch `phase-7/errors`.

**Done:**
- **U-03, localhost links.** Every message link is already built from `WEB_URL`, and production refuses a non-https
  one. The localhost links on the hosted demo were the *portal* links: the sample portal runs inside the server at
  `http://localhost:4100`, so "Open on portal" opened the visitor's own machine. Links to a private address are now
  withheld when the dashboard itself is public, with a note saying why (`browserLink`). Production also refuses a
  `WEB_URL` that is this machine.
- **U-06, error pages.** A 404 page, an error page and a last-resort error page that show a sentence and a reference,
  never the error text; a loading skeleton inside the dashboard frame.
- **U-06, words for people.** An unknown API route said "Cannot GET /x"; framework errors now get a sentence by
  status, and the original goes to the log. The dashboard's fallback for an error with no message no longer says
  "Request failed (502)".
- **U-06, icons.** `icon.svg`, `favicon.ico` and `apple-icon.png`, all drawn from one SVG by
  `scripts/make-icons.mjs`, and served before sign-in. The logo mark, drawn twice before, is one component.

**Checked:** `browserLink` and the WEB_URL rule (unit); the tender page's links on a public and a local site
(`links.itest.ts`); no message made while WEB_URL is public contains localhost (`message-links.itest.ts`); the 404
route through the API; the 404 page, the icons and the icon link in the browser at both sizes.

**Next:** phase 7b, closed tenders and form errors (U-04, U-05).

---

## 30 Dec 2026: Trial-run plan and daily report (phase 6c, T-04, T-05)

Branch `phase-6/trial`.

**Done:**
- `docs/plan/trial-run.md`: why portals and WhatsApp stay simulated (D-003, D-004), what must happen before the
  trial, the daily routine, the PRD targets that count as a pass (as Reports, Targets measures them), and what to do
  after.
- `npm run trial:report [-- YYYY-MM-DD]` (`packages/core/src/trial-report.ts`): one page per IST day in
  `var/trial/`. "Needs a look" first (sources that did not run or failed, possible gaps, lost alerts, tenders not
  assessed, the AI limit), then counts by source, messages, review items, status changes and AI spend, and three
  questions for the team. Reads the database only.
- README: the trial plan linked, "Not done" brought up to date. T-04 and T-05 are done.

**Checked:** rendering and warnings in unit tests; the queries against PostgreSQL on a day of their own
(`trial-report.itest.ts`), including a run on the next day that must not be counted; a run on the development
database.

**Mistakes caught:** the first draft of the pass criteria had a 95% fact-accuracy target the PRD does not set, and put
the recall sample under Settings. Both were corrected from the targets the Reports page already measures.

**Next:** phase 7, UI and UX (U-01 to U-07).

---

## 30 Dec 2026: Alert mailbox and licensed feed sources (phase 6b, T-05)

Branch `phase-6/sources`.

**Done** (both start off, D-029):
- **Alert mailbox** (`packages/connectors/src/mailbox/`): our own IMAP inbox, read-only. GeM and CPPP alert emails
  from allow-listed senders become listings; forged mail (DMARC fail) and other senders are ignored. Links are kept
  for people, never followed. A path to CPPP without touching its captcha.
- **Licensed feed** (`packages/connectors/src/feed/`): a provider's JSON API with a key that never leaves its host
  (the HTTP client now drops extra headers on a redirect to another host).
- A `stream` listing kind: no "zero rows" alarm, no disappearance checks, no gap counting.
- Settings (`MAILBOX_*`, `FEED_*`), checked at start; https/TLS required in production.

**Checked:** a stand-in IMAP server (read-only commands only, wrong password, missing folder); five sample emails
(multipart, base64, no tender, other sender, forged); the feed against a stand-in API, including a redirect that
must not carry the key; stream checks against the database (`stream-sources.itest.ts`).

**Next:** phase 6c, the trial-run plan and daily report.

---

## 30 Dec 2026: Email, file storage and virus scanning adapters (phase 6a, T-04, T-05)

Branch `phase-6/adapters`.

**Done** (all off on the demo, switched on by settings, D-015 and D-028):
- **SMTP email** (`packages/messaging/src/smtp.ts`, nodemailer): STARTTLS required unless the port is TLS from the
  start. A busy or unreachable server is retried, a refused address or wrong password is not. SMTP mail shows as
  "accepted", the outbox as "delivered".
- **S3-compatible file store** (`packages/core/src/s3-store.ts`): AWS Signature Version 4 in our own code, path or
  virtual-host style, https only in production.
- **ClamAV scanning** (`packages/documents/src/clamav.ts`, clamd INSTREAM over TCP) of uploads and downloaded
  documents. It fails closed: while the scanner is down, uploads get a 503 and downloads retry. A file with a virus
  is never stored.
- A service switched on without its settings stops the API and worker at start, naming the missing settings.

**Checked:** the signer matches AWS's two published examples; SMTP against a local `smtp-server`; ClamAV against a
stand-in clamd with the EICAR test file (built at run time so Windows Defender leaves the test file alone); uploads
and downloads with stand-in scanners (`virus-scan.itest.ts`). Unit 241, integration 190, lint, format and
typecheck clean.

**Mistakes caught by the tests:** the ClamAV reply was passed on shifted by one argument, so every answer came out
empty; the type-checker and all three scanner tests failed until it was fixed.

**Next:** phase 6b, the alert mailbox and licensed-feed sources.

---

## 30 Dec 2026: Labelled evaluation set (phase 5c, T-03)

Branch `phase-5/eval`.

**Done:**
- `eval/titles.json`: 94 titles with the work type a person would give. Sources: the 41 sample GeM bids, 20
  state-portal titles, and 34 hard cases written for it (AMC of computers, licence purchases, data entry, call
  centres, Hindi titles, a title that names no work).
- `eval/documents.json`: what each of the 39 readable sample bid documents states, written from the sample portal's
  bid definitions.
- `npm run eval` (`scripts/eval.mjs`) runs the pipeline's own steps with the rule-based reader: Hindi titles get
  their English rendering, then title rules, the listing check, each document and attachment read on its own, a
  confidence penalty after OCR, and the work-type decision. It downloads every bid document from a fresh sample
  portal on port 4199. It writes `eval/report.md` and `eval/summary.json`; `--check` fails when any number is
  worse than the committed summary, and CI runs it.

**Results:** no software tender rejected and nothing else scored. From the title alone, 12 of 44 software titles go
to a person; with documents read, only the scanned bid and the bid whose scope is in an annexure do. Fields: 429 of
429. The report says why that last number is high: every sample document uses one layout, the one the reader was
written for.

**Mistakes in my first answer key:** the closing time of bids published during the run was written to the second,
but the document states minutes. Four "misses" were the key's, not the reader's.

**Next:** phase 6, adapters for outside services.

---

## 30 Dec 2026: Tests for the API, worker, messaging, nProcure and the browser (phase 5b, T-02)

Branch `phase-5/more-tests`.

**Done:**
- **API sweep** (`api-contract.itest.ts`): every route, read from the controllers, gets a junk body, an
  injection-shaped ID and a junk query. Each must answer with a 4xx (or a 503 that says what is down) carrying a code,
  a message for people and the request ID. It found five 500s, now fixed: the sample-portal control when the portal is
  down, a page number that is not a number, retrying a job that does not exist, a non-numeric recall-sample ID, and a
  plain-text 403 from the WhatsApp verify. The main flow runs end to end: add, search, open, start review, comment,
  assign, with the audit entries checked.
- **Worker:** the schedules and slot loop moved to `jobs.ts` so they can be tested. Tests check that every queue has a
  handler, the PRD §7 digest times in IST, and that a slot takes the highest-priority queue with work. Four queue names
  nothing sent to were removed.
- **Messaging:** WhatsApp Cloud API message shapes, timeouts and provider errors, webhook signatures, and alert text.
- **nProcure:** its tests moved out of the NIC file into their own, with more cases.
- **Browser** (`e2e/`, Playwright, `npm run e2e`, a CI job): every page as a guest and as an admin, at 1440 px
  and 375 px, with no sideways scrolling and no console or server errors; access for a guest and a member; signing
  out; a reviewer starting a review and commenting; an admin adding a tender.

**Found by the browser tests:**
- On a phone, the home page cut off the tender value when the buyer name was long. It is fixed: only the buyer name
  is shortened now.
- The sign-in rate limit (10 a minute) stopped the tests themselves. The limit stays; each person signs in once per
  screen size and the session is reused.
- The test runner reported success when tests failed: its exit timer was `unref`'d, so Node ended with 0 first.

**Checked:** 44 browser tests pass at both sizes; unit 222; integration; lint, format and typecheck clean.

**Next:** phase 5c, the labelled evaluation set (T-03).

---

## 29 Dec 2026: The demo used up Render's free traffic (D-027)

Branch `phase-8/quiet-worker`, ahead of phase 5b because the allowance resets on 1 Jan.

**What happened:** Render suspended the demo at 12:56 UTC for "Monthly Quota Exceeded". Instance hours (about 69 of
750) and build minutes (under 60 of 500) were fine; outbound traffic was about 9.7 GB against 5 GB included, at a
flat 150 MB an hour, night included. The database is at Supabase, so every query counts as outbound traffic.

**Found by measuring** (`scripts/db-traffic.mjs`, a proxy that counts bytes per SQL statement):
- each small-host job slot fetched from all ~21 queues every second, empty or not;
- pg-boss housekeeping ran a 4 KB statement per queue every minute;
- every portal check rewrote and locked every listed tender: the "unchanged" test compared jsonb text, and
  PostgreSQL reorders jsonb keys, so nothing ever looked unchanged.

**Done:** one query for the queues with work, idle waits growing to 10 seconds, housekeeping every 5 minutes in
small-host mode, pooled connections kept for 2 minutes, and listings compared with sorted keys. With the sample portal,
API and worker running for 5 minutes: to the database 85.8 → 3.7 MB an hour, from it 45 → 3.6 MB an hour.

**Checked:** tests named D-027: the queue check skips jobs not yet due; an unchanged listing does not wait for a
locked tender (fails on the old code); an unchanged listing still opens an upcoming tender once its start passes. My
first version of the listing fix broke that last one, the self-review caught it, and the test fails on that
version. Unit 185, integration 179, lint, format and typecheck clean.

**Next:** the demo comes back when Render resets the allowance (1 Jan); then deploy and run the smoke test. Phase 5b
meanwhile, all local.

---

## 29 Dec 2026: Phase 5a, every edge case has a test (T-01)

Branch `phase-5/edge-cases`. The spec is [phase-5-spec.md](phase-5-spec.md).

**Found while writing the tests:** four cases were only partly built.
- EC-18: after a change notice, nobody was told when eligibility turned to Fail. The assignee now gets one message
  listing the failed checks, only when a change notice was read since the last score. A rules or profile edit
  messages nobody.
- EC-20: a tender cancelled and published again showed up as two unrelated tenders. It is now linked to the
  cancelled one from the same buyer (same title, within 180 days) as "Reissue of" / "Reissued as", and treated as
  New.
- EC-28: each section of a document ran to the next heading, so in a long document the last section took in every
  page after it. A section now also ends at an Annexure, Schedule or similar part, or 8 pages after its heading.
- EC-31: inside one document the first amount won and a second one (a yearly figure after a total) was dropped. Both
  are now kept with their pages, the value stays unknown and a Conflict review item asks a person to pick.

**Done**
- Tests named after EC-01, 02, 08, 09, 10, 15, 17, 18, 19, 20, 23, 24, 28, 29, 30, 31, 43, 46 and 48. The
  collecting cases run the real source check against a stub portal that each test controls (rows, page clock,
  detail page, files).
- [edge-cases.md](edge-cases.md) lists all 50 cases with the tests that name them. A unit test fails when a case is
  missing, a listed file is gone, or a listed file has no test named after its case.
- Windows: the "Vitest failed to find the runner" failures noted in 4b were a lower-case drive letter (`d:\`) in the
  shell's folder. The test scripts now start Vitest from the folder's real spelling (`scripts/vitest.mjs`).

**Checked**
- Unit tests 182, integration tests 176 (18 new), lint 0 errors, format and typecheck clean, the 62-check journey.
- The coverage test fails when a row in edge-cases.md is broken.

**Next:** phase 5b, API, worker, messaging and connector tests and the dashboard in a real browser (T-02).

---

## 29 Dec 2026: Phase 4c, long lines (C-09)

Branch `phase-4/long-lines`. Decision D-026.

**Done**
- SQL inside template literals is wrapped to 120 columns, broken before its keywords (35 files). Long comments are
  rewrapped. `max-len` 120 is now a lint error for code and comments; strings and template literals are exempt.
- reports.ts split into reports, targets and the recall sample first, since the wrapping took it past 500 lines.

**Checked**
- The wrapping script refuses a file whose content changes with whitespace collapsed; it breaks only outside quoted
  SQL values and never on a line holding a `--` comment. No message or label text was touched.
- Unit tests 172, integration tests 158, and the 62-check journey against the running app.

**Next:** phase 5, tests and accuracy (T-01 to T-03).

---

## 29 Dec 2026: Phase 4b, source registry and file size (C-09)

Branch `phase-4/registry-and-size`. The spec is [phase-4-spec.md](phase-4-spec.md); the decision is D-025.

**Done**
- One source registry (`packages/core/src/sources.ts`): each source's row, connector and capabilities. The
  scheduler, watchdog, reports, seed, manual entry and drills ask it instead of naming `'gem'` or `'manual'`. The
  Sources page's demo controls are built from the portals the stand-in reports.
- Every file is now under 500 lines except two stand-in portal files, which are listed with the reason. Seventeen
  files were split by topic: the settings, tender, tender list and reports pages, the UI kit, the pipeline (one file
  per step), ingest, manual entry, the drills, the tenders and admin controllers, the stand-in's state-portal data
  and the domain tests. `max-lines` is now a lint error.
- The route-table test listed controller files by name and missed the new ones; it now finds them all.

**Checked**
- Unit tests 172, integration tests 158, lint 0 errors, format and typecheck clean.
- Each split was compared statement by statement with the old file: code moved, not changed. The only intended
  differences are a renamed component (`Reports` to `ReportsBody`, which shared a name with a type), the tender
  list's filter panel taken out as a component, and an unused re-export dropped.
- The literal-ID test fails when a portal ID is planted in the scheduler; `max-lines` fails on a 505-line file.
- With every controller included, the route table equals the old one: no route changed its access level.
- In the running dashboard: the Sources page demo controls (publishing a Maharashtra tender), the tender list
  filters, settings, reports and a tender page. The `empty` and `reset` drills run.

**Open:** locally on Windows, a few runs of the test suites failed to start every file with "Vitest failed to find
the runner", then passed unchanged on the next run (ten clean runs in a row after). Not seen in CI. (Found and fixed
in 5a: a lower-case drive letter in the shell's folder.)

**Next:** lines over 120 characters in SQL and comments, the rest of C-09 (phase 4c).

---

## 29 Dec 2026: Phase 4a, search, paging and load (C-08)

Branch `phase-4/search-and-paging`. The spec is [phase-4-spec.md](phase-4-spec.md).

**Done**
- Search: `%`, `_` and `\` typed in the search box match themselves; the state filter is an exact match;
  `newToday=false` is no longer read as true. Trigram indexes on buyer and tender number (migration 012).
- Paging: one contract for every list (D-024): tenders, audit log, review queue, users and failed jobs take a cursor
  and a maximum page size. A broken or edited cursor is a 400. The dashboard has "Load more" on each.
- Load test on 5,304 tenders ([load-test-2026-12-29.md](load-test-2026-12-29.md)): no errors on any route; the
  search was scanning every tender, and is now a union of index lookups (233 to 475 requests a second with no match).
- Fixed after #17 merged: CodeQL alert 20, a backtracking regex in the rule-based reader, and three more like it
  (PR #18).
- vitest 5 and vite 8: advisories published today put vitest 2 at three critical issues; `npm audit` reports 0.

**Checked**
- Unit tests 169, integration tests 158. New: `%` and `_` in search, a word inside a document, `newToday`, limits on
  each list, 60 rows a microsecond apart paged by every sort, a row arriving between pages, broken and edited
  cursors, and paging on each list. The cursor stability tests also pass on the old code: the old cursor worked, so
  they guard the new one.
- In the running dashboard: the review queue, the audit log (with "Load more" after 50) and the users list.

**Next:** phase 4b, the source registry and files under 500 lines (C-09).

---

## 29 Dec 2026: Phase 3b, AI and edits (C-02, C-03, C-04, C-06, C-07)

Branch `phase-3/ai-and-edits`. The spec is [phase-3-spec.md](phase-3-spec.md).

**Done**
- C-02: the worst-case cost of an AI call is reserved under a lock before the call and settled after it. The cap
  counts reservations at their estimate. The sweeper marks a reservation left by a dead process as abandoned.
- C-03: the Claude reader uses the official SDK with structured outputs and a zod schema for each of the ten
  free-form fields. Cut-off, refused or invalid answers fall back to the rule-based reader, with the reason logged.
- C-04: Claude is used when a key is set, at the prices in Settings. Settings and `/health` name the active reader;
  facts read by rules say "Read by rules, quote verified". Decision D-023.
- C-06: an hourly job re-scores open tenders whose time-left band has changed since they were assessed.
- C-07: one table-driven test covers the edit routes. Fixed: 404s for missing tenders and sources, required
  `expectedVersion` on assign and fact corrections, audit entries for feedback, comments, follow, reassess and
  checklist items, and stale-version checks on rules and company profile saves.
- The old pg-boss 10 schema is dropped (migration 011).

**Checked**
- Unit tests 162, integration tests 134. New: 20 reads at once with room for 5 make exactly 5 calls; a reservation
  waits while another holds the cap lock (fails with the lock removed); 12 reader tests against a stand-in API
  (refusal, cut-off, schema failure, wrong field); the re-score job; 24 edit route cases; abandoned reservations.
- `npm run journey` passes (61 checks) against the running stack.

**Next:** phase 4, performance and code size (C-08, C-09).

---

## 29 Dec 2026: Phase 3a, connections and stuck work (C-01, C-05, pg-boss 11)

Branch `phase-3/pipeline`. The spec is [phase-3-spec.md](phase-3-spec.md); phase 3 is split in two pull requests.

**Done**
- C-01: a Hindi or Marathi title is translated before the classify (or manual add) transaction, not inside it with
  the tender row locked. Document reads and portal checks hold a lease row (`job_leases`) instead of a session
  advisory lock, so no pool connection is checked out while they wait on a portal, a file or the AI.
- C-05: each read counts its tries. After the third failure the document is marked failed, a person is asked for a
  readable copy, and the tender is assessed with what was read. A sweeper (every 5 minutes) queues again a read whose
  worker died, fails one that died on its last try, and moves on tenders stuck in "listed" or "documents".
- pg-boss 11 in its own schema (D-022). `npm audit` reports no issues.

**Checked**
- Unit tests 150, integration tests 104. New: a slow fake AI sees 0 checked-out connections while it answers (1 with
  the old code, in both paths); leases; a document that always fails; four sweeper cases.
- The running stack takes a newly published bid through classify, download, read and assess on pg-boss 11.

**Next:** phase 3b, AI and edits (C-02, C-03, C-04, C-06, C-07), and dropping the old `pgboss` schema.

---

## 29 Dec 2026: Phase 2b, hardening (S-04, S-06 to S-10, S-12)

Branch `phase-2/hardening`. The spec is [phase-2-spec.md](phase-2-spec.md). One commit per item.

**Done**
- S-10 settings: one strict zod schema per group (`packages/core/src/settings.ts`), checked on save and on read. A bad
  stored value falls back to the default with a warning. The audit entry lists only the fields that changed.
- S-07 database: `DATABASE_SSL` (`off`, `require`, `verify` with `DATABASE_CA_CERT`). Production refuses a remote
  database without TLS. Every connection gets a statement timeout (30 s by default; migrations have none), and the
  pool has connect and idle timeouts.
- S-08 downloads: the connection itself checks the resolved address, so a host that resolves to a public address for
  the check and a private one for the connection is refused. Private, local, link-local and IPv4-mapped IPv6 ranges are
  refused. Ports other than 80 and 443 and URLs with credentials are refused. Downloads are capped while they stream,
  not after.
- S-04 uploads: multer streams to a temporary folder (cleaned on every request and at start-up), with a size cap
  (`UPLOAD_MAX_MB`, 25) and at most 5 files. The type is checked against the file's first bytes, not its name. A
  document is served only after it has been read cleanly; failed or unreadable files say so instead.
- S-06 headers: the dashboard sends a nonce-based CSP (`strict-dynamic`), HSTS on HTTPS, `X-Frame-Options: DENY`, a
  permissions policy and COOP. The API sends `default-src 'none'`, `nosniff`, `no-referrer`, CORP and HSTS. Served
  documents get their own CSP: images sandboxed, PDFs allowed only as an object.
- S-09 reader sandbox: the child process runs under Node's permission model. It may read only the code and the OCR
  data folder, and write only the OCR cache. Memory limits are set. Node 22.13 or newer is required (`engines`).
- S-12 CodeQL: three more backtracking regexes rewritten. On hostile input they took 18 s, 17 s and 71 s and now take
  milliseconds. The Word and Excel readers capture text instead of stripping tags. The local file store refuses keys
  outside its folder, sibling folders included.

**Checked**
- Unit tests 150, integration tests 92 (new: settings, uploads, security headers, database timeouts, reader sandbox).
  Lint 0 errors, format clean, typecheck, `npm audit --audit-level=high` clean.
- The DNS-rebinding test fails if the connection-time check is removed.
- The scanned-document OCR drill passes under the permission model.
- In a browser: a PDF opens under its CSP. The production build puts the nonce on every script, and the home and add
  pages work. The add page shows the limits from the API.

**Found for later**
- The hosted `DATABASE_URL` uses `sslmode=no-verify` (Supabase pooler). This counts as `require`: encrypted, but the
  certificate is not checked. Moving to `verify` needs Supabase's CA certificate in `DATABASE_CA_CERT`.

**Next:** phase 3, worker correctness (C-01 to C-07, pg-boss 11).

---

## 29 Dec 2026: Phase 2a, dependency upgrades (S-11)

Branch `phase-2/dependencies`. Phase 2 is split in two pull requests so the upgrades can be reviewed apart from the
new checks.

**Done**
- `npm audit --omit=dev`: 25 issues (1 critical, 16 high, 8 moderate) down to 2 moderate.
- One commit per upgrade:
  - zod 4;
  - unpdf 3 (drops the old canvas and tar);
  - cheerio replaced by `packages/connectors/src/html.ts` on the patched parsers;
  - NestJS 11.2.15 (Express 5, multer 2);
  - Next.js 16.
- D-019 records why NestJS 11 rather than 12, and why cheerio went.
- The CI audit blocks on a high or critical issue. It never could have failed before: `| tee` hid its exit code.
- The 2 moderate issues left are pg-boss's cron parser. The cron strings it parses are constants in the worker, so the
  attack needs code access. pg-boss 11 changes the queue tables, so it moves to phase 3, which reworks the worker.

**Checked**
- After each upgrade: build, unit tests (116), integration tests (73).
- For the reader: 5 new unit tests, and all three connectors reading the stand-in portal's live pages (every row
  read, totals match).
- The scanned-document OCR drill passes on unpdf 3.
- The dashboard on Next 16: production build, sign-in redirect, an upload through the proxy, and the home and
  tenders pages in a browser.

**Found for later**
- No integration test uploads a file. S-04 (phase 2b) adds them.
- `newToday=false` in the tender list reads as true (`z.coerce.boolean`). For phase 4.
- The sidebar background stops partway down long pages. For phase 7.

**Next:** phase 2b, the hardening checks (S-04, S-06 to S-10, S-12).

---

## 29 Dec 2026: Phase 1 follow-up, editing people

Branch `phase-1/edit-people`. Found once real Google sign-in was live: the owner's admin account had no number and
no way to add one, so WhatsApp could not be tried without SQL.

**Done**
- An admin edits a person's name, number and quiet hours (Settings, Users, Edit).
- Each person has My profile: number, WhatsApp consent, quiet hours, which alerts.
- Only the person can give consent. A new number drops the old consent. Duplicate numbers and emails are refused
  on their field. The audit says a number changed without storing it.
- The "closing reminders" preference was stored but never read. Reminders stay compulsory, so it is no longer offered.

**Checked**
- `users.itest.ts`: 11 tests. All API tests 62 passed; lint, format, typecheck and 111 unit tests pass. The
  route-table test now includes the new controller.
- By hand: My profile as a member, and the Edit dialog as an admin, at 1440 px.

**Next:** phase 2, hardening.

---

## 28 Dec 2026: Phase 1, sign-in and access control

Branch `phase-1/sign-in-and-access`. Spec: [phase-1-spec.md](phase-1-spec.md).

**Done**
- Sessions live in the database (`sessions`, migration 007): signing out, deactivating a user, changing a role or an
  admin's "sign out everywhere" ends them at the next request.
- CSRF: the Origin must be the dashboard's, and every change by a signed-in session carries an HMAC token tied to it.
- Rate limits: sign-in 10 a minute, uploads 30 an hour, the webhook 300 a minute, everything else 300 a minute, per
  address. The API trusts only the dashboard's loopback proxy for the address.
- Personal data: `/users` gives names and roles to non-admins; WhatsApp threads, messages and replies belong to their
  owner (admins read everyone's, read-only). `/auth/users` exists only while the development picker is on.
- Guest role behind `GUEST_ACCESS`: deny by default, eleven read routes, plus publishing sample tenders. An
  interceptor hides team names in every guest response, including inside quotes.
- Google sign-in: OpenID Connect with PKCE, state and nonce in a signed ten-minute cookie, ID token verified with
  `jose`. Invited, active users only.
- Production refuses the picker, a weak or default session secret, half a Google client and plain http. The server
  compose file now runs Caddy for https; this was the server's sign-in failure (C-10).
- Sign-in page redesigned; guest banner and read-only pages in the dashboard.

**Checked**
- `npm run lint` 0 errors, `format:check` clean, `typecheck` clean, `npm test` 111 passed,
  `npm run test:integration` 62 passed. The route-table test calls every route as no one, a guest, a member and a
  reviewer, and fails on any new route until its access is listed.
- Mutation check: with the nonce check removed from the compiled code, the nonce test fails.
- By hand with `scripts/browse.mjs`: guest Home, Tenders, a tender, Sources and Add at 1440 px; sign-in and guest Home
  at 375 px (fixed a sign-in page overflow on phones); a reviewer's tender page still shows every action.

**Found along the way**
- Feedback notes and the "Entered by" quote on hand-added tenders would have shown names to guests. Both are
  covered now.
- `tsc -b` does not re-emit a file whose content is unchanged, even after `touch`; delete the `.tsbuildinfo` to force it.
- CodeQL on the pull request: the tender list's page size went into the SQL text (safe after zod, but now a bound
  parameter), and the screenshot script built page code around a button's text (now an argument). Older alerts on
  `main` (ReDoS and sanitising in `packages/documents`, file access in `infra.ts`) stay for phase 2, S-12.

**Next:** set the hosted demo's settings (guest on, picker off), merge, check the live site. Then phase 2.

---

## 28 Dec 2026: Phase 0, process and tooling

Branch `phase-0/process-and-tooling`.

**Done**
- Split the review into items with IDs ([review-2026-12-28.md](review-2026-12-28.md)) and planned phases 0 to 8
  against them ([PLAN.md](PLAN.md)). Mapped the PRD's own phases to the work.
- Wrote down the decisions from the first build (D-001 to D-011) and the new ones (D-012 to D-018).
- Added CLAUDE.md: what the project is, the rules Claude must follow, commands and the workflow.
- ESLint: 16 errors in source fixed (unused imports, a comma expression, needless assignments); three deliberate
  exceptions marked with a reason on the line. Build output excluded.
- Prettier at 120 columns, applied in one formatting-only commit.
- Commit checks: husky runs lint-staged before each commit and commitlint on each message.
- GitHub Actions: lint, format, typecheck, unit tests, integration tests on PostgreSQL 16, build. Dependency audit
  (reporting), Dependabot and CodeQL.
- Pull request template with the review checklist.

**Checked**
- `npm run lint`: 0 errors. 16 warnings: files over 500 lines once formatted, split in phase 4.
- `npm run format:check`: clean. A commit with the message `bad message` is refused by the hook.
- `npm run typecheck`: clean. `npm test`: 96 passed.
- CI results are recorded on the pull request.

**Found along the way**
- `npm audit --omit=dev`: 25 known vulnerabilities (1 critical, 16 high). Logged as S-11, fixed in phase 2 (D-018).
- The repository had been renamed to `Tender-Desk` (seen when the pull request opened), so the README's link was out
  of date (T-06). Fixed the link and the git remote.

**Next:** phase 1, sign-in and access control.
