-- Deleting a profile failed: `created_by ... on delete set null` tried to null the author of
-- rows whose check constraints require one (a `mine` quote; a manual or `mine` city cost).
--
-- City costs: a manual or `mine` row is meaningless without its author, and machine rows have a
-- null author, so cascade. A member's own entries go with them.
-- Quotes: a shared manual price keeps its value without an author, so set null stays for those.
-- Only the member's `mine` quotes (which need an author) are removed, by a trigger that runs first.
-- Hand-written.

alter table public.city_costs drop constraint city_costs_created_by_fkey;
alter table public.city_costs
  add constraint city_costs_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete cascade;

create function public.remove_profile_private_quotes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.quotes where created_by = old.id and scope = 'mine';
  return old;
end;
$$;
revoke all on function public.remove_profile_private_quotes() from public, anon, authenticated;

create trigger profiles_remove_private_quotes
  before delete on public.profiles
  for each row execute function public.remove_profile_private_quotes();
