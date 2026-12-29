# Edge cases: where each one is proved

PRD §11 asks for at least one automated test that names each edge case. This table lists, for each of the 50
cases, the test files that name it. `*.test.ts` files run with `npm test`; `*.itest.ts` files need PostgreSQL and run
with `npm run test:integration`. [edge-case-coverage.test.ts](../../packages/core/src/edge-case-coverage.test.ts)
fails when a case is missing here or a listed file has no test that names it.

## Collecting

| ID | Case | Tests |
| --- | --- | --- |
| EC-01 | New bids push rows to the next page during a run | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-02 | The same bid appears twice in one run | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-03 | Start date is in the future | [gem-source.test.ts](../../packages/connectors/src/gem/gem-source.test.ts) |
| EC-04 | A reverse auction appears for a known bid | [gem-source.test.ts](../../packages/connectors/src/gem/gem-source.test.ts), [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-05 | A reverse auction appears for a bid never seen before | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-06 | The page loads but has zero rows | [gem-source.test.ts](../../packages/connectors/src/gem/gem-source.test.ts) |
| EC-07 | A captcha or login page is returned with status 200 | [gem-source.test.ts](../../packages/connectors/src/gem/gem-source.test.ts), [nic-home-source.test.ts](../../packages/connectors/src/nic/nic-home-source.test.ts) |
| EC-08 | A tender disappears from the listing before closing | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-09 | The server was off for several hours | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-10 | First run finds hundreds of open tenders | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-11 | Limited or single tender, invited sellers only | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-12 | Title or buyer in Hindi or another regional language | [gem-source.test.ts](../../packages/connectors/src/gem/gem-source.test.ts), [ai-drills.itest.ts](../../packages/core/src/ai-drills.itest.ts), [connections.itest.ts](../../packages/core/src/connections.itest.ts), [domain.test.ts](../../packages/domain/src/domain.test.ts), [translate.test.ts](../../packages/domain/src/translate.test.ts) |
| EC-13 | A portal reuses a tender number for another buyer or year | [domain.test.ts](../../packages/domain/src/domain.test.ts) |

## Dates and changes

| ID | Case | Tests |
| --- | --- | --- |
| EC-14 | Closing date is extended | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-15 | Closing date is moved earlier | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts) |
| EC-16 | A Missed or Skipped tender is extended | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-17 | GeM extends a bid automatically because too few bids arrived | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-18 | A notice changes scope, value or eligibility | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-19 | A notice changes something after the team submitted | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts) |
| EC-20 | Tender is cancelled, then reissued | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts), [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-21 | Closing time says 24:00 or 00:00 | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-22 | Date is written as 04-01-2027 | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-23 | The PDF date is older than the portal date | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-24 | Server clock is wrong | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |

## Documents

| ID | Case | Tests |
| --- | --- | --- |
| EC-25 | Scanned, rotated or low-quality PDF | [documents.test.ts](../../packages/documents/src/documents.test.ts) |
| EC-26 | Password-protected or damaged file | [stuck-work.itest.ts](../../packages/core/src/stuck-work.itest.ts) |
| EC-27 | The scope is only in an Excel or ZIP attachment | [documents.test.ts](../../packages/documents/src/documents.test.ts) |
| EC-28 | PDF has 500 pages | [edge-cases.test.ts](../../packages/documents/src/edge-cases.test.ts) |
| EC-29 | Download link expired or needs a captcha | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-30 | Same document under a new name | [edge-collecting.itest.ts](../../packages/core/src/edge-collecting.itest.ts) |
| EC-31 | Document mentions two values, such as total and yearly | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts), [edge-cases.test.ts](../../packages/documents/src/edge-cases.test.ts) |
| EC-32 | Value is hidden or "refer to document" | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-33 | "38" with lakh stated only in the column heading | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
| EC-34 | Document tells the AI to mark it relevant | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |

## Matching

| ID | Case | Tests |
| --- | --- | --- |
| EC-35 | "UPS with monitoring software" | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-36 | "Custom Bid for Services" with no subject | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-37 | Software is a small part of a ₹50 crore hardware project | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-38 | Title never says software ("e-office", "dashboard") | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-39 | "Digitisation" means scanning paper files | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-40 | Turnover fails, but a consortium is allowed | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-41 | Company profile is incomplete | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-42 | A certificate expires before the closing date | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-43 | Rules change while tenders are being scored | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts) |

## People and messages

| ID | Case | Tests |
| --- | --- | --- |
| EC-44 | The same button press arrives twice | [repeat-safety.itest.ts](../../packages/core/src/repeat-safety.itest.ts) |
| EC-45 | Interested and Skip are pressed at almost the same moment | [repeat-safety.itest.ts](../../packages/core/src/repeat-safety.itest.ts) |
| EC-46 | Assignee leaves or is deactivated | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts) |
| EC-47 | A phone number changes hands | [repeat-safety.itest.ts](../../packages/core/src/repeat-safety.itest.ts) |
| EC-48 | Message was accepted but never delivered | [edge-changes.itest.ts](../../packages/core/src/edge-changes.itest.ts) |
| EC-49 | 40 good tenders are found within an hour | [assessment.test.ts](../../packages/domain/src/assessment.test.ts) |
| EC-50 | Someone marks a tender submitted by mistake | [domain.test.ts](../../packages/domain/src/domain.test.ts) |
