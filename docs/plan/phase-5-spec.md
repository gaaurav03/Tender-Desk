# Phase 5 spec: tests and accuracy (T-01 to T-03)

Three pull requests:

- **5a, every edge case has a test:** T-01. The four edge cases found only half built are finished first.
- **5b, the missing kinds of test:** T-02. API, worker, messaging and connector tests, and the dashboard in a real
  browser at desktop and 375 px.
- **5c, a labelled evaluation set:** T-03.

## What is wrong today (found by reading the code and the PRD's section 11)

PRD §11 says each edge case "needs at least one automated test that names it". 32 of the 50 have one.

| Case | State today |
|---|---|
| EC-01, 02, 08, 09, 10, 15, 17, 19, 23, 24, 29, 30, 43, 46, 48 | Built, but no test names them (EC-15 only in a unit test of the send time, not end to end). EC-08, EC-09 and EC-25 are shown by the failure drills, which run by hand against the stand-in portal, not in CI. |
| EC-18 | Half built. A change notice is read, the old and new values are kept in the tender's history, and the tender is rescored. Nobody is told when the rescore turns eligibility to Fail. |
| EC-20 | Not built. The `relation` column allows `reissue`, but nothing sets it: a tender cancelled and published again shows up as two unrelated tenders. |
| EC-28 | Half built, found while writing its test. Sections are found by their headings, but each one ran to the next heading, so in a long document the last section took in every page after it and was all sent to the AI reader. |
| EC-31 | Half built. Two sources that disagree on a value are both kept and marked Conflict. Inside one document, "first occurrence wins", so a second value (a yearly figure after a total, say) is dropped without a word. |

## Design, 5a

### EC-18: a change notice that makes the tender ineligible

- When an assessment turns eligibility to Fail from anything else, and a change notice was read since the previous
  assessment, the assignee gets a message: what failed, with the link. Without an assignee, nobody is messaged; the
  tender shows Fail on the dashboard as before.
- A rules or profile change that flips eligibility does not message anyone: that is a person's own edit, seen on the
  preview before saving, and could otherwise message every assignee at once.
- The message is sent once per assessment (its send key carries the assessment ID).

### EC-20: cancelled, then reissued

- When a new tender is saved and the same buyer has a cancelled tender from the last 180 days with the same title
  (after the same normalising as duplicate checks), the new tender is linked to it: `parent_tender_id` is the old
  tender, `relation` is `reissue`. The new tender is treated as New: normal status, score and alerts.
- The tender page's related list says "Reissue of" on the new tender and "Reissued as" on the old one.
- A reissue seen before the cancellation is not linked. A person can still join the two by hand (the existing
  "Join a duplicate").

### EC-28: a 500-page document

- A section ends at the next heading, at the start of a new part (Annexure, Appendix, Schedule, Section N, Chapter,
  Part N, Bill of Quantities, Technical Specifications), or 8 pages after its heading, whichever comes first.
- The test builds a 500-page document and checks that the closing date on page 480 is found, that only the two
  relevant headings are sent on, and that what is sent is under 5% of the text.

### EC-31: two values in one document

- If one document gives the estimated value more than once with different amounts, the fact's value is unknown, its
  display lists every amount with its label and page, it is flagged `several_values`, and a Conflict review item asks
  a person to pick. Nothing is calculated from either amount, and the score treats the value as not stated until a
  person corrects it. The same amount written twice is still one value.

### Tests for the cases that are built

- Each listed case gets an integration or unit test named after it, against the real database where the behaviour
  lives there (saving listings, catch-up, reminders, deactivation, delivery fallback), with no worker and no portal:
  the tests call the job functions, as the existing integration tests do.
- **The traceability check:** `docs/plan/edge-cases.md` lists all 50 cases with the test that covers each. A unit
  test reads the PRD's case list from that file and fails when a case has no test whose name contains its ID, so the
  table and the tests cannot drift apart.

## Acceptance (from PLAN.md)

- CI runs all of it.
- The traceability table has no edge case without a test or a written reason.
- The evaluation report is committed and linked from the README (5c).
