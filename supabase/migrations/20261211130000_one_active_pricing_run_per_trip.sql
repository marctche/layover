-- One unfinished pricing run per trip. The service creates the run row before spending anything,
-- so a second manual click, or a click during a scheduled run, hits this index and does nothing
-- instead of spending the trip's search cap twice. Hand-written.

-- Existing rows must satisfy the index: keep the newest unfinished run per trip, close the rest.
update public.pricing_runs
set status = 'failed', error = 'abandoned', finished_at = now()
where status in ('queued', 'running')
  and id not in (
    select distinct on (trip_id) id
    from public.pricing_runs
    where status in ('queued', 'running')
    order by trip_id, created_at desc
  );

create unique index pricing_runs_one_active_per_trip
  on public.pricing_runs (trip_id)
  where status in ('queued', 'running');
