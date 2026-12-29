-- Phase 3 (C-02). An AI call reserves its worst-case cost before it is made, so calls running at the same time
-- cannot all pass the daily cap. A row is 'reserved' while the call runs, 'done' with the real cost after it,
-- or 'abandoned' if its process died (still counted at the estimate).
alter table ai_calls add column state text not null default 'done' check (state in ('reserved', 'done', 'abandoned'));
alter table ai_calls add column reserved_paise bigint not null default 0;
create index ai_calls_reserved on ai_calls (created_at) where state = 'reserved';

-- The answer cache is looked up, not enforced: two calls on the same input at the same moment may both finish,
-- and both rows are kept, as both were paid for.
drop index ai_calls_cache;
create index ai_calls_cache on ai_calls (input_hash, prompt_version) where ok;
