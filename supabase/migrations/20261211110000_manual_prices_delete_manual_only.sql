-- Members and the coordinator may remove manual prices only. The earlier delete policies let the
-- coordinator also delete shared machine-priced rows (live, estimate) through a browser session.
drop policy quotes_delete on public.quotes;
create policy quotes_delete on public.quotes for delete to authenticated
  using (
    app.is_member(trip_id)
    and source = 'manual'
    and (created_by = app.current_user_id() or (scope = 'shared' and app.is_coordinator(trip_id)))
  );

drop policy city_costs_delete on public.city_costs;
create policy city_costs_delete on public.city_costs for delete to authenticated
  using (
    app.is_member(trip_id)
    and source = 'manual'
    and (created_by = app.current_user_id() or (scope = 'shared' and app.is_coordinator(trip_id)))
  );
