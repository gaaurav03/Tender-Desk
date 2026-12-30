# Licensed feed connector

**Source:** a tender data provider's JSON API, read with a key under a signed licence (source `licensed-feed`). T-05.

## Why it exists

Portal permission reviews may say no, and the NIC home page feeds show only the latest 10 rows (gaps are recorded
on every check). A licensed aggregator covers many portals with permission. Whether one is worth buying is decided
from the recorded gaps.

## Terms review

| Date | Reviewer | Decision | Notes |
|---|---|---|---|
| — | — | **Pending** | Needs a signed licence. Record it on the Sources page before turning the source on. |

## Contract

The connector expects this API; a real provider's fields are mapped in `toListing` and nowhere else.

```
GET {FEED_URL}?changedSince=<ISO time>&page=<n>      Authorization: Bearer <FEED_API_KEY>
→ { "items": [FeedItem], "nextPage": number | null }
GET {FEED_URL}/{id}                                  → FeedItem
```

`FeedItem`: `id`, `tenderNumber`, `title`, `buyer`, `closingAt` (required); `department`, `state`, `publishedAt`,
`portalUrl`, `documentUrl`, `estimatedValueInr`, `status` (`open`, `upcoming`, `closed`, `cancelled`).

## How it reads

- Changes since 6 hours ago on a fast check (48 at night, 14 days on a catch-up), page by page, at most 50 pages.
- Closed and cancelled items are not new work; a followed tender learns of them from its own recheck.
- A row missing a required field is rejected with the reason, so a contract change shows up in source health.
- The value is saved as evidence ranked below the tender document, like nProcure's listed value.
- Documents are downloaded only from the provider's own host. A link to a portal is kept for people but never
  followed: that would be reading the portal. Add the provider's host to `APPROVED_DOCUMENT_HOSTS`.
- The key goes only to the feed's host; a redirect to another host is followed without it.
- It is a `stream` source: no portal total, no "zero rows" alarm, no disappearance checks.

## Settings

`FEED_URL` (https in production) and `FEED_API_KEY`.

## Sample answers

`samples/feed-page-1.json` (an open software tender with a provider-hosted document, a hardware tender linking to
a portal document, a cancelled tender, a row with no tender number) and `samples/feed-page-2.json` (the last page).
