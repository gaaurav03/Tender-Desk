-- Server-side sessions (phase 1, S-05). The cookie carries a random token; only its SHA-256 hash is stored,
-- so a copy of this table gives no usable session. A session ends when it expires, when the person signs out,
-- or when an admin removes the person or changes their role.
create table sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid references users(id),          -- null for a guest session
  role text not null check (role in ('admin','reviewer','member','guest')),
  method text not null check (method in ('google','demo','guest')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text,
  ip text,
  user_agent text,
  check ((role = 'guest') = (user_id is null))
);
create index on sessions (user_id) where revoked_at is null;
create index on sessions (expires_at);
