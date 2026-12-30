# Trial run plan

The PRD ends with a trial: the tool runs beside the bid team's usual way of finding tenders, and the team checks
whether it finds what they find, alerts the right people and reads documents correctly. This is the plan for that
trial and the tooling it uses. **The trial has not run yet.** It needs real portals, and those need the permissions
below. Until then the demo runs on the stand-in portals (D-003) and simulated WhatsApp (D-004).

## Why portals and WhatsApp are still simulated

- **Portals (D-003).** PRD Phase 0 says never read a portal automatically without a written yes. That yes comes
  after reading its terms and robots.txt. GeM's robots.txt could not be read, and no portal has been reviewed yet.
  The connectors are tested on saved pages and point at the real sites by configuration. Their page parsing will need
  adjusting to the real pages once a review allows reading. Two sources need no portal permission and are ready to
  turn on:
  - the **alert mailbox**: alerts the portals email to our own registered account (D-029);
  - **sources added by hand**.
- **WhatsApp (D-004).** The Cloud API needs Meta business verification and approved message templates, which take
  days and a registered business. The adapter is written, and replies already go through the real webhook. Email
  over SMTP can carry alerts in the meantime (D-028).

## Before the trial starts

| Step | Who | Done when |
|---|---|---|
| Phase 0 review of each portal: terms, robots.txt, written yes or no | Bid team lead | Recorded on the Sources page (it refuses to turn a source on without an "allowed" review) |
| Register an alerts mailbox on GeM and CPPP, point `MAILBOX_*` at it, turn on **Alert mailbox** | Admin | The first check reads the mailbox without an error |
| Company profile, rules and team (phones, emails, roles) checked | Bid team lead | Settings pages match the team's own criteria |
| Email (`EMAIL_MODE=smtp`) or WhatsApp Cloud API set up, a test alert received | Admin | The test message shows "accepted" or "delivered" |
| Storage (`FILE_STORE=s3`) and scanning (`VIRUS_SCAN=clamav`) for a hosted trial | Admin | An upload goes through and the EICAR test file is refused |
| AI key set and the daily limit agreed | Bid team lead | Settings, Alerts and limits |
| Recall measured by people (PRD §1): the weekly sample of 200 raw listings, plus a list of every software tender the team finds by hand | Bid team | Reports, Recall shows an open sample |

## During the trial (two weeks)

Every morning:

1. `npm run trial:report` writes yesterday's report to `var/trial/<day>.md` (`npm run trial:report -- 2027-01-12`
   for another day). It reads the database only. Its sections:
   - **Needs a look:** sources that did not run or failed, possible gaps, alerts that failed or are uncertain, new
     tenders not assessed, the AI limit reached.
   - Then the counts: new tenders and what happened to them, messages by state, review items, status changes, and
     AI spend against the limit.
2. The team fills in its three questions at the end of the report:
   - tenders found by hand that the tool missed;
   - alerts that should not have been sent;
   - facts read wrong.
3. A missed tender is added by hand (it then counts against recall) and its cause is written down. Wrong facts are
   corrected on the tender's evidence. Both feed the weekly review of rules and prompts.

## What counts as a pass

The PRD's targets (§1, §12), as **Reports, Targets** measures them over the two weeks:

- **Finding:** 95% of tenders found within 10 minutes of appearing in the portal's search.
- **Alerting:** 95% of instant alerts sent within 5 minutes (alerts held for quiet hours are counted apart).
- **Recall:** at least 95% of relevant tenders caught, from the closed weekly samples and the tenders added by hand.
- **Precision:** at least 80% of instant alerts marked relevant by the people who got them.
- **Closing dates:** no reminder ever uses an outdated date.
- **No silent failures:** a broken source raises an alarm within 30 minutes.
- **Cost:** AI spend stays inside the daily limit on every day (the trial report shows it).

Fact accuracy has no PRD target. The trial records each wrong fact with the document's page, so the evaluation set
(`eval/`) can grow from real tenders (D-014).

## After the trial

- Write the results into PROGRESS.md: the recall figure with its sample size, the fact accuracy, and each miss with
  its cause.
- Each cause becomes a fix with a test named after it, or a written reason why it stays.
- Compare the possible gaps recorded on the home page feeds with the price of a licensed feed (the feed connector
  is ready, D-029). Then decide whether to buy one.
