-- ============================================================================
-- RADIUS — 20261126000200: remove scanner verification test data
-- ============================================================================
-- Removes the throwaway event, tier, order, ticket and scan rows created while
-- verifying the ticket scanner on staging. Scoped by the 'scanner-test-' slug
-- prefix so it is a no-op anywhere those fixtures do not exist.
--
-- Clients cannot delete these rows by design (no delete policy on ticket_orders
-- or tickets, and orders hold a restricting FK on their event), so the cleanup
-- runs here, as the migration owner, once.
-- ============================================================================

do $$
declare
  v_event_ids uuid[];
begin
  select coalesce(array_agg(id), '{}')
    into v_event_ids
    from public.events
   where slug like 'scanner-test-%';

  if cardinality(v_event_ids) = 0 then
    raise notice 'scanner test data: nothing to remove';
    return;
  end if;

  delete from public.ticket_scans where event_id = any (v_event_ids);
  delete from public.tickets
   where event_id = any (v_event_ids)
      or order_id in (select id from public.ticket_orders where event_id = any (v_event_ids));
  delete from public.ticket_orders where event_id = any (v_event_ids);
  delete from public.ticket_types where event_id = any (v_event_ids);
  delete from public.events where id = any (v_event_ids);

  raise notice 'scanner test data: removed % test event(s)', cardinality(v_event_ids);
end
$$;
