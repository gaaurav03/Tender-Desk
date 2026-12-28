# Phase 1 spec: sign-in and access control

Fixes S-01, S-02, S-03, S-05 and C-10 from [the review](review-2026-12-28.md). Decision: [D-013](DECISIONS.md).

## What is wrong today

| Problem | Where | Review item |
|---|---|---|
| The sign-in list (`GET /auth/users`) is public and returns every user's name, email and role | `admin.controller.ts` | S-02 |
| `GET /users` gives every signed-in person everyone's phone, email, quiet hours and alert settings | `admin.controller.ts` | S-02 |
| The WhatsApp simulator lets anyone read anyone's messages and emails, and reply (tap buttons) *as* anyone | `whatsapp.controller.ts` | S-01 |
| Demo sign-in lets any visitor pick an admin; the live site runs with it on | `auth/dev-login`, `render.yaml`, `docker-compose.server.yml` | S-03, C-10 |
| A session is a signed cookie with no server record: signing out, a role change or removing a user does not end it | `http.ts` | S-05 |
| No CSRF protection beyond `SameSite=Lax` | everywhere | S-05 |
| No rate limits | everywhere | S-05 |
| No single sign-on | sign-in | S-05 |

## Design

### Sessions in the database

- New table `sessions`: `id`, `token_hash` (SHA-256 of a 32-byte random token), `user_id` (null for a guest),
  `role`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`, `revoked_reason`, `ip`, `user_agent`.
- The cookie holds the random token; the database holds only its hash, so a database leak gives no usable sessions.
- The guard looks the session up on every request: missing, expired or revoked means 401. A user who is no longer
  active, or whose role changed since the session started, is signed out.
- Signing out revokes the session. Deactivating a user or changing their role revokes all of their sessions. Admins
  can sign a person out everywhere.
- Sessions last 7 days; `last_seen_at` is updated at most once a minute.

### Google sign-in (OpenID Connect)

- `GET /auth/google/start` creates a `state`, a `nonce` and a PKCE verifier, keeps them in a short-lived signed
  cookie, and redirects to Google.
- `GET /auth/google/callback` checks `state`, exchanges the code (with the PKCE verifier), and verifies the ID token
  with Google's published keys (`jose`): issuer, audience, expiry, `nonce`, and `email_verified`. Optionally only one
  Google Workspace domain (`GOOGLE_ALLOWED_DOMAIN`).
- Only an active, invited user with that email is signed in; anyone else is sent back to the sign-in page with
  "This email is not invited".
- Two-step verification is enforced by the Google account or Workspace policy, not by this app.
- The Google endpoints are configurable, so tests use a local stand-in identity provider.

### Guest role

- `POST /auth/guest` starts a guest session (no user row, role `guest`).
- Off unless `GUEST_ACCESS=true` (on for the hosted demo). Turning it off ends every guest session at its next
  request. A guest session lasts a day.
- **Deny by default**: a guest may call only routes marked `@AllowGuest()`, all of them reads, with one exception:
  `@AllowGuest('sample-portal')` on `POST /demo/portal`, limited to publishing held-back sample tenders on the
  stand-in portal, so a visitor can watch the pipeline work. CSRF applies; drills and date moves stay refused.
- Guest responses carry no email, phone, message, comment, follower or feedback content. An interceptor replaces
  every person-name field with "A team member" on every guest response, so a new route cannot leak names.
- A route-table test lists every route's access (public, guest, minimum role) and calls each closed route as a
  guest, expecting 403. A new route fails it until its access is decided.
- The dashboard hides every action for a guest and shows a banner saying the view is read-only.

### Demo sign-in

- The person picker works only when `DEMO_SIGN_IN=true` **and** `NODE_ENV` is not `production`. The production
  start script refuses to start with `DEMO_SIGN_IN=true`.
- Tests and local scripts keep using it.

### Personal data

- `/auth/users` exists only while demo sign-in is on (local development).
- `/users`: admins get every field; others get `id`, `name`, `role` (needed for assigning).
- WhatsApp simulator: everyone sees and replies only as themselves. Admins can view other people's threads
  read-only. Replies always come from the signed-in person.

### CSRF

- Each session has a CSRF token: an HMAC of the session ID. It is sent in a readable cookie `tf_csrf`; the dashboard
  copies it into an `x-csrf-token` header on every request that changes something. The API refuses a POST, PUT,
  PATCH or DELETE without a matching header (403 `CSRF`).
- Requests without a session yet (starting sign-in) check the `Origin` header against `WEB_URL` instead.
- The WhatsApp webhook is exempt: it is checked by its signature.

### Rate limits

- In-memory, per client IP (and per user once signed in), one API process. Limits:
  - sign-in routes: 10 a minute;
  - uploads: 30 an hour per user;
  - webhook: 300 a minute;
  - everything else: 300 a minute.
- Over the limit: 429 with `Retry-After`.
- The client IP comes from `X-Forwarded-For` with a configured number of trusted proxies (`TRUST_PROXY_HOPS`),
  because the API sits behind the dashboard and, when hosted, behind Render.

## How it is checked

API tests (new, `apps/api/src/*.itest.ts`, against the test database):

1. A table test over every route: 401 without a session; 403 for a guest unless the route allows guests; 403 for
   the wrong role.
2. Another person's data: a member cannot read or reply in another person's simulator thread; `/users` returns no
   phone or email to a member.
3. Sessions: after sign-out, after deactivation and after a role change, the old cookie gets 401.
4. CSRF: a POST without the header gets 403; with it, 2xx.
5. Rate limit: the 11th sign-in attempt in a minute gets 429.
6. Google: with a stand-in identity provider, a valid token for an invited email signs in; a wrong `state`, a wrong
   `nonce`, an unverified email and an uninvited email are each refused.
7. Production refuses `DEMO_SIGN_IN=true`.

By hand, in the running app: guest view shows no actions and no personal data; sign-in page at desktop and 375 px.
