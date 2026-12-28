# Progress notes

Newest first. One entry per working session or pull request: what was done, what was checked, what is next.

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
