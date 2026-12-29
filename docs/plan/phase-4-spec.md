# Phase 4 spec: API and code quality (C-08, C-09)

Two pull requests:

- **4a, search, paging and load:** C-08.
- **4b, source registry and file size:** C-09.

## What is wrong today (found by reading the code)

| Item | Where | Problem |
|---|---|---|
| C-08 | `buildWhere` in `apps/api/src/queries.ts` | The search text goes into `ilike '%…%'` as typed, so `%` and `_` are wildcards: a search for `100%` or `e_office` matches far more than asked. The state filter has the same problem. Buyer and tender number have no index for `ilike`, so every search scans the table. |
| C-08 | `listTenders` | A cursor that does not decode is ignored and the list silently starts again from the top. The sort value travels as a double. (A test with rows a microsecond apart showed paging was still correct: PostgreSQL compares both sides as doubles. The test stays, to guard the new code.) |
| C-08 | `ListQuery.newToday` | `z.coerce.boolean()` reads the string `false` as true. |
| C-08 | audit log, review queue, users, failed jobs, simulator messages | Each list has a fixed cap (100, 200, none, 50, 80) and no way to read further. Rows past the cap cannot be seen. |
| C-08 | — | No load test. Nobody knows how the list, search and detail routes behave with many tenders. |
| C-09 | `scheduler.ts`, `reports.ts`, `manual.ts`, `drills.ts`, `demo.controller.ts`, the Sources page | Source IDs (`gem`, `manual`, `mahatenders`, `nprocure`) are written into queries and code. A new portal means hunting for them. |
| C-09 | 17 files | Over 500 lines; the largest is 1,334. |

## Design, 4a

### Search

- `likeContains(text)` in `@tf/db` escapes `\`, `%` and `_` and wraps the result in `%…%`. Queries use
  `ilike $n escape '\'`. The state filter becomes an exact, case-insensitive match.
- Migration 012 adds trigram indexes on `buyer` and `tender_number` (title has one already).
- **Tests:** `100%` finds only a title containing `100%`; `e_office` does not match `eXoffice`; a backslash is literal;
  a word found only inside a document still finds its tender.
- **Index use** is checked with `EXPLAIN ANALYZE` on the load-test database (5,304 tenders), where the planner has
  enough rows to prefer an index. The test database is too small for that check to mean anything. The load test
  found the search scanning every tender; it is now a `union` of one lookup per index (see the report).

### Paging

- One helper in the API: `PageQuery` (`cursor`, `limit` with a default and a maximum) and `encodeCursor` /
  `decodeCursor`. A cursor is opaque base64url JSON. A cursor that does not decode is refused with 400, so a broken
  link is noticed instead of silently starting again.
- Sort keys go into the cursor as PostgreSQL's own text form and are cast back, so the comparison is exact. Each value
  is checked against its kind (timestamp, integer, uuid, text) before the query runs, so an edited cursor is a 400,
  not a database error.
- Every list returns `{ items, nextCursor }` and accepts `limit` up to its maximum: tenders (100), audit log (100),
  review queue (100), users (200), failed jobs (100).
- The review queue's order depends on the time ("closing within 3 days first"). Its cursor holds the time the first
  page was read, so later pages use the same order.
- The dashboard's audit log, review queue, users list and failed jobs get a "Load more" button, like the tenders list.
  The review queue's first page also returns the total, so its header counts every open item.
- The simulator's chat and email views stay "the latest messages", with `limit` up to 100: they are a chat window for
  the demo, not a list to page through.
- **Tests:** a limit over the maximum is refused; 60 tenders a microsecond apart page through at 7 a page with
  no repeats and none missing, for every sort; a cursor stays valid when a new tender arrives between pages; a broken
  cursor gives 400; each list returns `nextCursor` and its next page.

### `newToday`

- Parsed as `'true' | 'false'`, like the flags in `env.ts`. **Test:** `newToday=false` returns old tenders too.

### Load test

- `scripts/load-test.mjs` signs in, then runs autocannon against the list, a search, the list with filters, a tender
  page and the home page, for 20 seconds each with 20 connections, against a production build with 5,000 extra
  tenders added by a script.
- The report (requests per second, p50, p97.5 and p99 latency, errors) is committed as
  `docs/plan/load-test-2026-12-29.md`, with the machine it ran on. Anything slow found is fixed or written down.

## Design, 4b

### Source registry

- `packages/core/src/sources.ts` is the one place that names sources: it builds the connectors, gives the seed
  each source's row, and says what each can do (keyword search, the "no new tenders" alarm, a listed start time for
  the discovery delay). Code asks the registry ("the sources with keyword search") instead of naming one. The manual
  source's ID and the drills' source are constants there.
- The demo controls on the Sources page are built from the list of portals the stand-in reports through the API,
  and the API checks a portal key against that list.
- **Check:** a unit test reads every file in `apps/`, `packages/` and `scripts/` and fails when a portal ID is
  written as a string outside the registry, the fake portal and tests (proved by planting one). SQL migrations,
  which create the rows, are not scanned.

### Files under 500 lines

- Each file over 500 lines is split by topic, without changing behaviour. Examples: `pipeline.ts` into classify,
  documents and assess; `sections.tsx` into one file per tab; the Settings page into one file per tab.
- Code is moved, not rewritten: whole declarations move to topic files, and a script compares the old file's
  statements with the new files' (whitespace and an added `export` aside). Where two parts would import each other,
  their shared helpers get a file of their own.
- **Check:** ESLint's `max-lines` is an error at 500, counting every line, tests included; lint runs in CI and the
  pre-commit hook. Two stand-in portal files are listed as exceptions, with the reason (D-025).

## Acceptance (from PLAN.md)

- Tests for `%` and `_` in search, page limits and cursor stability.
- The load test report is committed.
- No file over 500 lines.
- A search for a literal source name finds only the registry and tests.
