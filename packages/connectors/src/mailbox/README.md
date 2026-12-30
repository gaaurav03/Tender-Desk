# Alert mailbox connector

**Source:** tender alert emails that portals send to an account we registered with them, read from our own inbox
over IMAP (source `alert-mailbox`). T-05.

## Why it exists

CPPP's full tender lists sit behind a captcha, and the Phase 0 rule is never to solve or bypass one. CPPP and GeM
both email alerts to registered users. Those emails come to us, so reading them reads no portal.

## Terms review

| Date | Reviewer | Decision | Notes |
|---|---|---|---|
| 30 Dec 2026 | Developer | **Allowed** | Our own inbox. The source still starts off: set the settings below and turn it on under Sources. |

## How it reads

- Read-only IMAP (`ImapReader`): `EXAMINE` the folder, `UID SEARCH SINCE` the last 2 days (14 on a catch-up), and
  `UID FETCH BODY.PEEK[]`. Nothing is marked read, moved or deleted. Each check reads the recent days again;
  listings already stored are recognised by their tender number.
- Emails are decoded with `mailparser` (quoted-printable, base64, multipart, HTML-only).
- Only senders on `MAILBOX_SENDERS` count (default `gem.gov.in,eprocure.gov.in,nic.in`, subdomains included). An
  email whose `Authentication-Results` header says `dmarc=fail` is ignored: anyone can write to an inbox.
- Each "Label: value" block is one tender (`alertBlocks`). The labels are in `LABELS` in `alert-email.ts`.
- An alert links to the portal; its documents are **not** downloaded from here, because that would be reading the
  portal. When the same tender comes from an allowed portal connector, the two are joined and that one reads them.
- It is a `stream` source: a check with no new email is normal, and a tender not in today's emails has not
  disappeared.

## Settings

`MAILBOX_HOST`, `MAILBOX_PORT` (993), `MAILBOX_TLS` (true), `MAILBOX_USER`, `MAILBOX_PASS` (an app password),
`MAILBOX_FOLDER` (INBOX), `MAILBOX_SENDERS`. Use a mailbox that only receives alerts.

## Sample emails

`samples/`: a GeM alert with two bids (multipart, quoted-printable), a CPPP alert (base64, 12-hour time), a GeM
email with no tender, the same alert from an unrelated sender, and a forged GeM alert that fails DMARC.

## Known problems

- **The sample alerts follow the formats as the PRD describes them, not real emails.** The trial run checks the
  real ones, and new labels go in `LABELS`.
- Alerts give little: number, title, buyer, closing time and a link. The value, deposit and eligibility come only
  when an allowed portal connector reads the documents.
