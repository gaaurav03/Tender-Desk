## What and why

<!-- One or two sentences. Name the review items this fixes, e.g. "Fixes S-04, S-08". -->

## How it was checked

- [ ] `npm run lint` and `npm run format:check`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run test:integration` (when the database or the pipeline changes)
- [ ] Tried in the running app (say what you did), with screenshots for UI changes at desktop and 375 px

## Review checklist

- [ ] Every new or changed route: session and role checked, body validated, 404 for a missing record, `expectedVersion`
      for a versioned record, audit entry, no personal data beyond what the role needs
- [ ] No network, AI or file call inside a database transaction
- [ ] Each job handler is still safe to run twice
- [ ] A test proves each behaviour change
- [ ] `docs/plan/PROGRESS.md` and the review status column are updated; a decision that shapes the code is in `DECISIONS.md`
