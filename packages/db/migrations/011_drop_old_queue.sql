-- D-022: pg-boss 11 runs in its own schema since phase 3a. No version 10 process runs any more, so its schema
-- and the jobs left in it go.
drop schema if exists pgboss cascade;
