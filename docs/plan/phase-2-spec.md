# Phase 2 spec: hardening

Fixes S-04, S-06 to S-11 and the rest of S-12 from [the review](review-2026-12-28.md). Split in two pull requests:
**2a** upgraded the dependencies (S-11, merged in #12, D-019); **2b**, this spec, adds the checks.

## What is wrong today

| Problem | Where | Item |
|---|---|---|
| Uploads are held in memory, up to 200 MB a file and 10 files a request: one request can take 2 GB on a 512 MB host | `tenders.controller.ts` (`UPLOAD_LIMITS`), `manual.ts` | S-04 |
| An uploaded file can be opened from the tender page before the sandbox has read it | `files/:token` | S-04 |
| The file name is cleaned only when stored; the extension is not compared with the bytes | `manual.ts` | S-04 |
| The API sends no security headers; the dashboard sends three, with no CSP, HSTS or permissions policy | `app.ts`, `next.config.mjs` | S-06 |
| No statement, idle-in-transaction or idle timeouts; TLS to the database depends on the URL alone | `packages/db` | S-07 |
| The address check looks the host up once, then `fetch` looks it up again (DNS rebinding) | `connectors/src/http.ts` | S-08 |
| Private address check covers IPv4 only; `::ffff:` mapped, IPv6 unique-local and others pass | same | S-08 |
| A response with no `Content-Length` is read whole before the size check | same | S-08 |
| User names and passwords in a URL, and any port, are accepted | same | S-08 |
| The sandbox has no file-system limit: the reader could read any file the worker can | `documents/src/sandbox.ts` | S-09 |
| `PUT /settings/:key` accepts any record of numbers and booleans for any key: unknown keys, wrong types, nonsense values | `admin.controller.ts` | S-10 |
| CodeQL: three backtracking regexes, three incomplete tag strippers, one upload written to disk | `documents`, `core/infra.ts` | S-12 |

## Design

### Uploads (S-04)

- Multer writes to a temporary folder under the app's data folder, not memory; the file is removed after the request,
  whatever happens.
- Limits come from settings that fit the host: `UPLOAD_MAX_MB` (default 25), at most 5 files a request, form fields
  under 100 KB. Over the limit: 413 with "Files must be 25 MB or smaller".
- The type comes from the file's bytes (existing `sniffFileType`). A name whose extension says another type is
  refused: a PDF named `.exe` and an EXE named `.pdf` both get 422.
- The stored name keeps letters (any script), digits, spaces, `.`, `-`, `_`; no path parts, no leading dots, at most
  120 characters.
- Quarantine: a new upload is `read_status = 'pending'` and its file link refuses to serve it until the sandbox has
  read it (`read_status` `done`); the page says "Being checked". Portal documents follow the same rule.

### Security headers (S-06)

- API, every response: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `X-Frame-Options: DENY`, HSTS
  when the site is on https. Document downloads add `sandbox` to the CSP, so a file opened inline cannot run script.
- Dashboard: a CSP with a fresh nonce per request, set in `proxy.ts` (scripts only from this origin or with the nonce;
  no inline event handlers; no plugins; `frame-ancestors 'none'`; `form-action 'self'`; connections only to this
  origin), plus HSTS on https, a permissions policy turning off camera, microphone, location and payment, and
  `Cross-Origin-Opener-Policy: same-origin`. Pages become dynamically rendered so each gets its nonce; for an internal
  tool that is a small cost.

### Database connections (S-07)

- `DATABASE_SSL`: `off`, `require` (encrypted) or `verify` (encrypted, certificate checked against `DATABASE_CA_CERT`
  or the system list). When set, it replaces any `sslmode` in the URL, so the choice is explicit.
- In production a database that is not on this machine or a private network must use `require` or `verify`; the
  app refuses to start otherwise (added to `productionProblems`).
- Timeouts, applied with `SET` on each new connection so they work through Supabase's pooler: statement 30 s
  (`DB_STATEMENT_TIMEOUT_MS`), idle in transaction 60 s. Pool: connect timeout 10 s, idle connections closed after
  30 s, and a pool error is logged instead of crashing the process. Migrations run with no statement limit. pg-boss
  gets the same TLS settings.

### Outbound downloads (S-08)

- Only `http:` and `https:`, only approved hosts, no user name or password in the URL, ports 80 and 443 only (any port
  when private hosts are allowed, which is development only).
- Blocked ranges via `net.BlockList`, IPv4 and IPv6: loopback, private, link-local (including `169.254.169.254`),
  carrier-grade NAT, unique-local, multicast, reserved, documentation, and IPv4-mapped IPv6 forms of all of them.
- The check runs at connection time: requests use an `undici` agent whose DNS lookup refuses a blocked address, so the
  address checked is the address connected to.
- The body is read as a stream and stopped as soon as it passes the size limit; redirects stay manual, at most 5,
  each hop checked; a loop ends with "Too many redirects".

### Document sandbox (S-09)

- Node's permission model in the child: `--permission`, reads allowed only for the app's own code and the OCR
  language folder, writes only to the OCR cache, worker threads and native modules allowed (OCR and PDF rendering
  need them), no child processes. The document arrives over IPC, so the child needs no file access for it.
- The environment stays bare (no `DATABASE_URL` or keys). Memory: the heap limit plus a cap on young-generation
  space; time: 5 minutes, then the child is killed.

### Settings (S-10)

- One zod schema per settings key (`ai`, `whatsapp`, `schedules`, `health`, `alerts`), `.strict()`, with real ranges
  (for example a schedule between 1 and 1440 minutes, a monthly AI budget from 0 to 1,00,000 rupees). The same schema
  checks the stored value on read, falling back to the default for a bad key.
- Unknown keys and unknown fields: 400 with a field error. Each save is audited with only the fields that changed.

### CodeQL (S-12)

- Rewrite the flagged regexes so they cannot backtrack (bounded repeats, no nested quantifiers).
- Replace the repeated `replace(/<[^>]+>/g, '')` tag stripping in `office.ts` with a reader that walks the XML, so
  no partial tag can survive.
- `infra.ts` file write: keys are server-made hashes and the path is checked with a separator, so CodeQL's finding is
  addressed in code, not dismissed.

## Acceptance

Tests, named after the item they prove:
- S-04: a PDF renamed `.exe` and an EXE renamed `.pdf` are refused; a file over the limit gets 413 and leaves no temp
  file; a pending upload's link refuses to serve it; a name with `../` and control characters is cleaned.
- S-06: API and dashboard responses carry the headers; the dashboard CSP nonce changes per request.
- S-07: production refuses a remote database without TLS; a statement over the limit is cancelled.
- S-08: links to `127.0.0.1`, `169.254.169.254`, `[::1]`, `[::ffff:127.0.0.1]` and a host that resolves to one are
  refused; a redirect loop stops; an oversized body with no length header is stopped early; `user:pass@` is refused.
- S-09: inside the sandbox, `DATABASE_URL` is unset and reading a file outside the allowed folders fails.
- S-10: an unknown key, an unknown field and a bad value each get 400; a good change is saved and audited.
- CodeQL shows no open alert for the fixed rules.
