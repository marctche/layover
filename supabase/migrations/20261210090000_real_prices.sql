-- Phase 3b: stored city costs, member manual entries with a scope, pricing runs, caches and
-- price alerts. Hand-written; validated by the database CI job (no local stack on the author's machine).
--
-- Who writes what:
--   members (signed-in sessions): manual quotes and manual city costs, as themselves.
--   server code holding the secret key: live, estimate and synthetic rows, pricing runs,
--   both caches and notifications. No policy lets a browser session write those.

-- 1. Trip activity, for the 6-day refresh window. Any member's visit or edit touches it
-- through the function below; there is no direct update grant.
alter table public.trips add column last_activity_at timestamptz not null default now();

create function public.touch_trip_activity(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_member(p_trip_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.trips set last_activity_at = now() where id = p_trip_id;
end;
$$;
revoke all on function public.touch_trip_activity(uuid) from public, anon;
grant execute on function public.touch_trip_activity(uuid) to authenticated;

-- 2. Quotes: a manual entry is `shared` (the whole price, for everyone) or `mine` (what this
-- member pays, for this member only). Machine-written rows are always shared.
alter table public.quotes
  add column scope text not null default 'shared' check (scope in ('shared', 'mine')),
  add constraint quotes_scope_manual_only check (source = 'manual' or scope = 'shared'),
  add constraint quotes_mine_has_author check (scope = 'shared' or created_by is not null);

drop policy quotes_select on public.quotes;
drop policy quotes_insert_manual on public.quotes;
drop policy quotes_delete on public.quotes;

-- Members read shared rows; a `mine` row is readable only by its author.
create policy quotes_select on public.quotes for select to authenticated
  using (app.is_member(trip_id) and (scope = 'shared' or created_by = app.current_user_id()));
-- Any member adds a manual price as themselves. Other sources need the secret key.
create policy quotes_insert_manual on public.quotes for insert to authenticated
  with check (app.is_member(trip_id) and source = 'manual' and created_by = app.current_user_id());
-- The author removes their own; the coordinator removes shared ones (never another member's `mine`).
create policy quotes_delete on public.quotes for delete to authenticated
  using (
    app.is_member(trip_id)
    and (created_by = app.current_user_id() or (scope = 'shared' and app.is_coordinator(trip_id)))
  );

-- 3. City costs: lodging per night and daily spend per person, as a low/mid/high band.
-- A manual entry is one number, so low = mid = high.
create table public.city_costs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  destination_id uuid not null,
  category text not null check (category in ('lodging', 'daily_spend')),
  low_minor bigint not null check (low_minor >= 0),
  mid_minor bigint not null check (mid_minor >= 0),
  high_minor bigint not null check (high_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  source text not null check (source in ('live', 'estimate', 'manual', 'synthetic')),
  provider text check (char_length(provider) between 1 and 80),
  scope text not null default 'shared' check (scope in ('shared', 'mine')),
  -- The stay the lodging price was searched for. Null for daily spend.
  priced_check_in date,
  priced_check_out date,
  -- Set when the amounts were converted into `currency`.
  fx_rate numeric check (fx_rate > 0),
  fx_date date,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (low_minor <= mid_minor and mid_minor <= high_minor),
  check (expires_at is null or expires_at > fetched_at),
  check ((priced_check_in is null) = (priced_check_out is null)),
  check (priced_check_out is null or priced_check_out > priced_check_in),
  check ((fx_rate is null) = (fx_date is null)),
  check (source <> 'manual' or (low_minor = mid_minor and mid_minor = high_minor and created_by is not null)),
  check (source = 'manual' or scope = 'shared'),
  foreign key (trip_id, destination_id) references public.destinations (trip_id, id) on delete cascade
);
create index city_costs_trip_id_idx on public.city_costs (trip_id, destination_id);

alter table public.city_costs enable row level security;
revoke all on public.city_costs from anon, authenticated;
grant select, insert, delete on public.city_costs to authenticated;
create policy city_costs_select on public.city_costs for select to authenticated
  using (app.is_member(trip_id) and (scope = 'shared' or created_by = app.current_user_id()));
create policy city_costs_insert_manual on public.city_costs for insert to authenticated
  with check (app.is_member(trip_id) and source = 'manual' and created_by = app.current_user_id());
create policy city_costs_delete on public.city_costs for delete to authenticated
  using (
    app.is_member(trip_id)
    and (created_by = app.current_user_id() or (scope = 'shared' and app.is_coordinator(trip_id)))
  );

-- 4. Pricing runs. Members read progress; only server code writes.
create table public.pricing_runs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'partial', 'failed')),
  reason text not null check (reason in ('trip_created', 'scheduled', 'manual_refresh')),
  searches_used integer not null default 0 check (searches_used >= 0),
  -- Per-city progress and anything the caps left unpriced, as written by the pricing service.
  progress jsonb not null default '{}'::jsonb,
  error text check (char_length(error) <= 500),
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  check (finished_at is null or started_at is null or finished_at >= started_at)
);
create index pricing_runs_trip_id_idx on public.pricing_runs (trip_id, created_at desc);

alter table public.pricing_runs enable row level security;
revoke all on public.pricing_runs from anon, authenticated;
grant select on public.pricing_runs to authenticated;
create policy pricing_runs_select on public.pricing_runs for select to authenticated
  using (app.is_member(trip_id));

-- 5. Caches. Server only: row-level security on and no grant, so a browser session can neither
-- read nor write them. The service role bypasses row-level security.
-- Daily spend is global per city and year (not per trip). `city_key` is the app's normalised key.
create table public.daily_spend_cache (
  city_key text not null check (char_length(city_key) between 1 and 160),
  year smallint not null check (year between 2000 and 2100),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  low_minor bigint not null check (low_minor >= 0),
  mid_minor bigint not null check (mid_minor >= 0),
  high_minor bigint not null check (high_minor >= 0),
  source text not null check (source in ('live', 'estimate')),
  provider text check (char_length(provider) between 1 and 80),
  fetched_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (city_key, year),
  check (low_minor <= mid_minor and mid_minor <= high_minor)
);

-- Cached SerpApi responses, keyed by the existing request hash (no API key in it).
create table public.provider_cache (
  cache_key text primary key check (cache_key ~ '^[0-9a-f]{64}$'),
  response text not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > fetched_at)
);

alter table public.daily_spend_cache enable row level security;
alter table public.provider_cache enable row level security;
revoke all on public.daily_spend_cache, public.provider_cache from anon, authenticated;

-- 6. Price alerts, per member and per refresh. In-app only. Members read their own and mark
-- them read; server code creates them.
create table public.price_notifications (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  pricing_run_id uuid not null references public.pricing_runs (id) on delete cascade,
  direction text not null check (direction in ('rise', 'drop')),
  subject text not null check (subject in ('route', 'flight', 'city_cost')),
  -- What changed, as text the UI shows (a route name, "Tokyo hotel").
  label text not null check (char_length(label) between 1 and 200),
  old_minor bigint not null check (old_minor >= 0),
  new_minor bigint not null check (new_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  priced_at timestamptz not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade
);
create index price_notifications_user_idx on public.price_notifications (user_id, created_at desc);

alter table public.price_notifications enable row level security;
revoke all on public.price_notifications from anon, authenticated;
grant select on public.price_notifications to authenticated;
grant update (read_at) on public.price_notifications to authenticated;
create policy price_notifications_select on public.price_notifications for select to authenticated
  using (user_id = app.current_user_id());
create policy price_notifications_mark_read on public.price_notifications for update to authenticated
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());
