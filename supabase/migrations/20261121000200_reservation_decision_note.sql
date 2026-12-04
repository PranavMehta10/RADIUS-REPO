-- ============================================================================
-- RADIUS — 20261121000200: record the restaurant's decision note
-- ============================================================================
-- The reservation review RPC carried the note to the customer notification and
-- audit trail, but the booking row needs it too so the customer can re-read the
-- reason for a declined request inside the app.
-- ============================================================================

alter table public.bookings add column if not exists decision_note text;

comment on column public.bookings.decision_note is
  'Restaurant decision note shown to the customer (decline reason / confirmation note).';

create or replace function public.review_reservation(
  p_booking_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_new_status public.booking_status;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in';
  end if;
  if p_decision not in ('confirmed', 'declined') then
    raise exception 'Decision must be confirmed or declined';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'Notes must be 500 characters or fewer';
  end if;

  select b.*, biz.name as business_name
    into v_booking
    from public.bookings b
    join public.businesses biz on biz.id = b.business_id
   where b.id = p_booking_id
   for update of b;

  if v_booking.id is null then
    raise exception 'Reservation not found';
  end if;
  if not private.is_business_member(
    v_booking.business_id,
    array['owner', 'manager']::public.membership_role[]
  ) then
    raise exception 'Only the restaurant can respond to this reservation';
  end if;
  if v_booking.status <> 'pending' then
    raise exception 'This reservation has already been handled';
  end if;

  v_new_status := p_decision::public.booking_status;

  perform private.mark_trusted_write('bookings');
  update public.bookings
     set status = v_new_status,
         decision_note = v_note,
         confirmed_at = case when v_new_status = 'confirmed' then now() else confirmed_at end
   where id = p_booking_id;

  insert into public.notifications (user_id, type, title, body, data)
  values (
    v_booking.customer_id,
    'booking',
    case when v_new_status = 'confirmed' then 'Your table is confirmed' else 'Your reservation was declined' end,
    case when v_new_status = 'confirmed'
      then format('%s confirmed your table for %s at %s.',
                  v_booking.business_name,
                  to_char(v_booking.booking_date, 'DD Mon'),
                  to_char(v_booking.booking_time, 'FMHH12:MI AM'))
      else format('%s could not accept your reservation. %s',
                  v_booking.business_name,
                  coalesce(v_note, 'Please choose another time.'))
    end,
    jsonb_build_object(
      'booking_id', p_booking_id,
      'business_id', v_booking.business_id,
      'kind', case when v_new_status = 'confirmed' then 'reservation_confirmed' else 'reservation_declined' end
    )
  );

  return jsonb_build_object('id', p_booking_id, 'status', v_new_status);
end;
$$;
