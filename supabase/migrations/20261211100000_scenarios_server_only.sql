-- Saved route runs are shown to the whole trip and reused by input hash, so a member must not
-- be able to write one with their own session (first writer wins on the unique index, which
-- would serve planted numbers to everyone). Server code writes them with the secret key, which
-- bypasses these grants. Members still read.
drop policy route_scenarios_insert on public.route_scenarios;
revoke insert on public.route_scenarios from authenticated;
