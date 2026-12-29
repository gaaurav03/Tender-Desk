-- C-08: searches match buyer and tender number with ilike; trigram indexes let them use an index (title has one).
create index if not exists tenders_buyer_trgm on tenders using gin (buyer gin_trgm_ops);
create index if not exists tenders_number_trgm on tenders using gin (tender_number gin_trgm_ops);
