-- Phase 3b pricing service: spot-check links on machine-written prices, and the citations
-- and model behind a cached daily-spend estimate. Additive; no policy or grant changes.

-- The Google Flights or Google Hotels page a live price came from, so a person can check it by hand.
alter table public.quotes
  add column source_url text check (char_length(source_url) <= 2000);
alter table public.city_costs
  add column source_url text check (char_length(source_url) <= 2000);

-- Where a daily-spend estimate came from: the cited pages and the model that read them.
alter table public.daily_spend_cache
  add column sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  add column model text check (char_length(model) <= 80);
