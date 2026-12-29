-- Phase 3 (C-01, C-05). One run at a time per source check or document read, without holding a connection.
-- A lease row is claimed in one statement and renewed while the step runs. If the process dies, the lease
-- expires and a retry takes it over. This replaces session-level advisory locks, which kept a pool
-- connection checked out for the whole step: a portal crawl or a five-minute document read.
create table job_leases (
  key text primary key,
  holder uuid not null,
  acquired_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- How many times reading this document has started. After the last attempt it is failed for good and the
-- tender moves on (C-05), instead of waiting for it forever.
alter table documents add column read_attempts int not null default 0;
