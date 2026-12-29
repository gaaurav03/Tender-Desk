# Phase 3 spec: pipeline correctness (C-01 to C-07)

Two pull requests, so each can be reviewed on its own:

- **3a, connections and stuck work:** C-01, C-05, and pg-boss 11 (the 2 moderate audit issues left from S-11).
- **3b, AI and edits:** C-02, C-03, C-04, C-06, C-07.

## What is wrong today (found by reading the code)

| Item | Where | Problem |
|---|---|---|
| C-01 | `applyTitleChecks` (called in `classifyTender`'s transaction and in `addManualTender`'s) | A Hindi or Marathi title is translated by the AI while the transaction holds the tender row lock. A slow provider holds the lock and a connection for up to 60 s. |
| C-01 | `withAdvisoryLock` around `readDocument` and `runSourceCheck` | The lock lives on a pool connection held for the whole step: a 5-minute document read with its AI call, or a portal crawl. The worker's "small-host mode" exists only to work around the pool starving because of it. |
| C-05 | `readDocument`, the job retries | A read that throws on every retry leaves the document `reading` or `pending`. `assessTender` waits for every document, so the tender is never assessed and never alerted in full. Nothing looks for it. |
| C-02 | `callAiWithBudget` | It reads today's spend, then calls. Parallel calls all see the same spend and all go ahead, so the cap can be passed by the cost of every call in flight. |
| C-03 | `ClaudeReader.readFreeForm` | The answer is `JSON.parse`d and only two top-level keys are checked. A fact can name any field (for example `estimated_value`), any page, any value. `max_tokens` is 2000 with thinking on by default, so an answer can be cut off; `stop_reason` is not checked. |
| C-04 | `infra.ts`, `ai-reader.ts`, the tender page | Claude is used when a key is set, but at the default prices, not the ones in Settings, so cost and the cap are wrong after a price change. The rule-based reader marks its facts `method: 'ai'`, so the page says "Read by AI" when no AI ran. Nothing says which reader is active. |
| C-06 | scoring, scheduler | Time-left points are set when the tender is assessed and never again. A tender assessed 12 days out still shows "10 days or more" two days before closing, and the "Closing soon" rule never fires for it. |
| C-07 | controllers and `workflow.ts` | Some edit routes check `expectedVersion`, a 404 and write an audit entry; others do not (facts, split and join, reassess, feedback, reminders, follow, review resolve, rules, user edits). |

## Design

### C-01: no outside call holds a database connection

- **Leases instead of advisory locks.** A `job_leases (key, holder, expires_at)` table. `withLease(key, ttl, fn)`
  claims the row in one statement (insert, or take over an expired lease), renews it every third of the TTL while
  `fn` runs, and deletes it when done. Between statements no connection is held. If the process dies, the lease
  expires and the retry proceeds. `withAdvisoryLock` is removed.
- **Translate first, then lock.** `translateTitle(tenderId)` runs before `classifyTender`'s transaction and before
  `addManualTender`'s: read the title, call the AI (no transaction), then save `title_en` in a short transaction.
  `applyTitleChecks` no longer calls the AI.
- **Test:** a fake AI that, while it is "thinking", records how many pool connections are checked out. It must be 0
  for both the document read and the title translation.

### C-05: nothing stays stuck

- **Last retry fails the document for good.** The read step counts its attempts on the document row. On the third
  failure the document becomes `failed` with the reason, a review item opens, and assess is queued. The tender is
  assessed with what was read; the facts the document would have given stay unknown ("Needs checking").
- **A sweeper** (every 5 minutes): a document `pending` or `reading` with no live lease for over 30 minutes is
  re-queued, or failed after its attempts; a tender in `listed` or `documents` for over an hour with nothing pending is
  queued for the next step. Each sweep that finds something logs what it did.
- **Test:** a reader that always throws. After the retries, the tender is assessed, the document is `failed`, and a
  review item says why.

### pg-boss 11

- Upgrade from 10 (cron-parser 5.10.7, the fixed version). pg-boss 12 is ES modules only, like NestJS 12 (D-019).
- Its schema migration runs on start. Check: build, the worker starts against an existing database, all integration
  tests, and `npm audit` reports 0 issues.

### C-02: the cap is reserved before a call

- Before a call, in one short transaction under a transaction-scoped advisory lock (no connection held across the
  call): sum today's spend, counting reservations at their full estimate. If the estimate fits under the cap, insert
  an `ai_calls` row in state `reserved` with the estimate. Otherwise use the rule-based reader.
- The estimate is the worst case: input tokens from the text length (a generous characters-per-token ratio for Indian
  scripts) plus `max_tokens` of output, at the prices in Settings.
- After the call, the row is updated with the real tokens and cost (`done`). The sweeper turns a reservation older
  than 15 minutes into `abandoned`, still counted at its estimate.
- **Test:** 20 parallel reads with a cap that fits 5. At most 5 reach the provider, and today's spend never exceeds
  the cap.

### C-03: answers are checked against a schema

- The Claude adapter uses the official SDK (`@anthropic-ai/sdk`) with structured outputs (`output_config.format`)
  and a zod schema. The work type is one of the known values, confidence is between 0 and 1, and the field is one of
  the ten free-form fields. Fields the code reads (dates, money) cannot come from the AI. The page is a whole number
  (1 to 5000) and the quote a non-empty string up to 500 characters. A page beyond the document's last page passes
  the schema, but the quote is then not found on that page, so the evidence check leaves that one fact unknown; the
  rest of the answer is kept.
- Any answer that is cut off (`max_tokens`), refused, fails the schema at the API (`schema_enforcement_failed`) or
  fails the zod check is logged on its `ai_calls` row with the reason. The rule-based reader is then used, and the
  document is marked for a person.
- **Test:** a fake provider returning a wrong field, a confidence of 7, a refusal, a cut-off answer and a schema
  failure. Each falls back, its token use is still logged, and nothing from it is saved.
- **Not enabled:** the API's server-side refusal fallback (`fallbacks`), which retries a refused request on another
  model. That model is priced differently, so the reservation could be too small, and the rule-based reader is already
  the fallback. See D-023.

### C-04: the AI is on when a key is set, and the page says which reader ran

- The adapter takes its prices from Settings on each call.
- Facts from the rule-based reader carry a `rule_reader` flag, and the page says "Read by rules, quote verified".
  Facts from Claude say "Read by AI, quote verified"; the model is on the `ai_calls` row and in Settings.
- Settings and the health endpoint show the active reader: Claude with the model, or rules because no key is set.
  The default model is kept (`claude-sonnet-5-5`), with `max_tokens` raised to 16,000 so thinking cannot cut the
  answer off.

### C-06: time-left points follow the deadline

- An hourly job finds open, scored tenders whose time-left band in the latest assessment differs from the band now
  (10+, 5 to 9, 2 to 4, under 2 days). It queues assess for each. Assess already saves a new assessment row and the
  score, and the "Closing soon" rule then fires as the PRD says. Alerts already sent are not repeated.
- **Test:** a tender assessed 11 days out, with the clock moved to 4 days out. The job re-scores it and the score drops
  by the difference in time-left points.

### C-07: every edit route checks the same things

- A table of every state-changing route: whether it works on a versioned record (`expectedVersion` required, 409 when
  stale), whether a missing record gives 404, and the audit action it writes. Routes missing any are fixed.
- The rules and the company profile are versioned too (each save adds a version). A save now takes a lock, sends the
  version it was built on, and is refused with 409 if someone saved in between.
- Bulk actions (assign or skip up to 100 tenders) take no version: the person picked rows from a list, not from an
  open tender. Each tender is still checked and audited one by one.
- **Test:** one table-driven integration test runs every edit route on a versioned record with a stale version (409)
  and with a missing ID (404), and checks the audit entry after a successful call.

## Acceptance (from PLAN.md)

- A slow AI call holds no database connection.
- 20 parallel calls never exceed the cap.
- An invalid AI answer falls back.
- A document that always fails leaves the tender assessed, not stuck.
- A score drops when the deadline crosses a band.
- A stale `expectedVersion` gets 409 on every edit route.
