-- Phase 3 (C-05): when the current read of a document began, so the sweeper can tell a read that is slow
-- from one whose worker died.
alter table documents add column read_started_at timestamptz;
