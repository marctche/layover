-- Provider error bodies (for example Google Flights "hasn't returned any results") kept for
-- diagnosis. A separate table from provider_cache so a failure can never be served as a cache hit.
-- Rows expire after 24 hours and are pruned on write. The request is stored without the API key and
-- the body is scrubbed of it before it gets here. Server only: no grant to anon or authenticated.
create table public.provider_failures (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  params jsonb not null check (not (params ? 'api_key')),
  response text not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > fetched_at)
);

create index provider_failures_expires_idx on public.provider_failures (expires_at);
create index provider_failures_key_idx on public.provider_failures (cache_key, fetched_at desc);

alter table public.provider_failures enable row level security;
revoke all on public.provider_failures from anon, authenticated;
