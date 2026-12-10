-- Shared Trip Workspace v1: countries-first setup, suggestion lifecycle, three-zone answers
-- and rankings, and a planning stage.
--
-- Hand-written; validated by the database CI job (no local stack on the author's machine).

-- 1. Planning stage. Moves forward only through the coordinator (the existing
-- trips_update_dates policy already limits updates to the coordinator of a planning trip).
alter table public.trips
  add column stage text not null default 'suggest_and_rate'
    check (stage in ('suggest_and_rate', 'rank_cities', 'compare_routes', 'approved'));
grant update (stage) on public.trips to authenticated;

-- 2. Countries. Anyone in the trip may suggest one; the coordinator accepts or removes it.
create table public.trip_countries (
  trip_id uuid not null references public.trips (id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  status text not null check (status in ('suggested', 'accepted')),
  suggested_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (trip_id, country_code)
);

alter table public.trip_countries enable row level security;
revoke all on public.trip_countries from anon, authenticated;
grant select, insert, update, delete on public.trip_countries to authenticated;
create policy trip_countries_select on public.trip_countries for select to authenticated
  using (app.is_member(trip_id));
create policy trip_countries_insert on public.trip_countries for insert to authenticated
  with check (
    suggested_by = app.current_user_id()
    and (app.is_coordinator(trip_id) or (app.is_member(trip_id) and status = 'suggested'))
  );
create policy trip_countries_update on public.trip_countries for update to authenticated
  using (app.is_coordinator(trip_id)) with check (app.is_coordinator(trip_id));
create policy trip_countries_delete on public.trip_countries for delete to authenticated
  using (app.is_coordinator(trip_id));

-- 3. Destinations: a country and a lifecycle status.
-- country_code stays nullable: rows written before this migration have no catalog country, and
-- SQL cannot read the bundled GeoNames catalog. The app fills it in for every new row.
alter table public.destinations
  add column country_code text check (country_code ~ '^[A-Z]{2}$'),
  add column status text check (status in ('suggested', 'accepted'));
update public.destinations set status = 'accepted';
alter table public.destinations alter column status set not null;

-- The status default depends on who inserts: the coordinator's cities enter the plan, a
-- member's are suggestions. A member can never insert an accepted row (see the policy below).
create function app.default_suggestion_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is null then
    new.status := case when app.is_coordinator(new.trip_id) then 'accepted' else 'suggested' end;
  end if;
  return new;
end;
$$;
revoke all on function app.default_suggestion_status() from public, anon, authenticated;
create trigger destinations_status_1_default before insert on public.destinations
  for each row execute function app.default_suggestion_status();

-- The engine plans at most 8 accepted cities. Suggestions are not counted. Triggers fire in name
-- order, so the default (1) has set the final status before the cap (2) looks at it.
create function app.enforce_accepted_city_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted'
     and (select count(*) from public.destinations d
          where d.trip_id = new.trip_id and d.status = 'accepted' and d.id <> new.id) >= 8 then
    raise exception 'accepted_city_cap' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function app.enforce_accepted_city_cap() from public, anon, authenticated;
create trigger destinations_status_2_cap before insert or update of status on public.destinations
  for each row execute function app.enforce_accepted_city_cap();

drop policy destinations_insert on public.destinations;
create policy destinations_insert on public.destinations for insert to authenticated
  with check (
    app.is_member(trip_id)
    and suggested_by = app.current_user_id()
    and (status = 'suggested' or app.is_coordinator(trip_id))
  );
grant update (status) on public.destinations to authenticated;
create policy destinations_update on public.destinations for update to authenticated
  using (app.is_coordinator(trip_id)) with check (app.is_coordinator(trip_id));

-- 4. Fixed events: members may propose, the coordinator accepts. Only accepted events
-- constrain the engine (enforced in the app, buildEngineInput).
alter table public.trip_fixed_events
  add column status text check (status in ('suggested', 'accepted')),
  add column suggested_by uuid references public.profiles (id);
update public.trip_fixed_events set status = 'accepted';
alter table public.trip_fixed_events alter column status set not null;
create trigger trip_fixed_events_default_status before insert on public.trip_fixed_events
  for each row execute function app.default_suggestion_status();

drop policy trip_fixed_events_insert on public.trip_fixed_events;
create policy trip_fixed_events_insert on public.trip_fixed_events for insert to authenticated
  with check (
    app.is_coordinator(trip_id)
    or (app.is_member(trip_id) and status = 'suggested' and suggested_by = app.current_user_id())
  );
grant update (status) on public.trip_fixed_events to authenticated;
create policy trip_fixed_events_update on public.trip_fixed_events for update to authenticated
  using (app.is_coordinator(trip_id)) with check (app.is_coordinator(trip_id));

-- 5. Answers and rankings. Stage 1 writes a zone only (an open Love it / Sure / Pass answer);
-- stage 2 adds rank_order, the position inside the zone (0 is the strongest). The legacy
-- -2..2 score stays readable for rows written before, but new rows carry a zone.
alter table public.destination_preferences
  alter column score drop not null,
  add column zone text check (zone in ('love_it', 'sure', 'pass')),
  add column rank_order integer check (rank_order >= 0),
  add constraint destination_preferences_score_or_zone check (score is not null or zone is not null),
  add constraint destination_preferences_rank_needs_zone check (rank_order is null or zone is not null);
create unique index destination_preferences_rank_idx
  on public.destination_preferences (trip_id, user_id, zone, rank_order) where rank_order is not null;
-- Visibility and write rules are unchanged: members read everyone's, each writes only their own.

-- 6. Replaces the caller's ordered board in one transaction. p_zones is
-- {"love_it": [id, ...], "sure": [...], "pass": [...]}, each list strongest first. Security
-- invoker, so the policies above still decide what the caller may write.
create function public.save_my_city_ranking(p_trip_id uuid, p_zones jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := app.current_user_id();
  v_zone text;
  v_ids jsonb;
  v_dest uuid;
  v_pos integer;
  v_seen uuid[] := '{}';
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not app.is_member(p_trip_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_zones is null or jsonb_typeof(p_zones) <> 'object' then
    raise exception 'invalid_zones' using errcode = '22023';
  end if;

  -- Free every position first so reordering never trips the unique index mid-statement.
  update public.destination_preferences set rank_order = null where trip_id = p_trip_id and user_id = v_user;

  foreach v_zone in array array['love_it', 'sure', 'pass'] loop
    v_ids := coalesce(p_zones -> v_zone, '[]'::jsonb);
    if jsonb_typeof(v_ids) <> 'array' then
      raise exception 'invalid_zones' using errcode = '22023';
    end if;
    v_pos := 0;
    for v_dest in select (j #>> '{}')::uuid from jsonb_array_elements(v_ids) as j loop
      if v_dest = any (v_seen) then
        raise exception 'duplicate_city' using errcode = '22023';
      end if;
      v_seen := v_seen || v_dest;
      if not exists (
        select 1 from public.destinations d
        where d.id = v_dest and d.trip_id = p_trip_id and d.status = 'accepted'
      ) then
        raise exception 'unknown_city' using errcode = '22023';
      end if;
      insert into public.destination_preferences (trip_id, destination_id, user_id, zone, rank_order, updated_at)
      values (p_trip_id, v_dest, v_user, v_zone, v_pos, now())
      on conflict (destination_id, user_id) do update
        set zone = excluded.zone, rank_order = excluded.rank_order, updated_at = excluded.updated_at;
      v_pos := v_pos + 1;
    end loop;
  end loop;
end;
$$;

revoke all on function public.save_my_city_ranking(uuid, jsonb) from public, anon;
grant execute on function public.save_my_city_ranking(uuid, jsonb) to authenticated;
