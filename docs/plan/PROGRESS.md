# Progress notes

Newest first. One entry per working session or pull request: what was done, what was checked, what is next.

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
