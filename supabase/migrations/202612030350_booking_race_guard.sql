-- Stops two people getting the same meeting time or the same last event seat when they click at once.
-- The app checks first, but two checks at the same moment can both pass. These run inside the save.
-- Only adds functions and triggers. Changes no existing records. Safe to run twice.

create or replace function public.bookings_no_overlap()
returns trigger language plpgsql security definer set search_path = '' as $$
declare type_ids uuid[];
begin
  if new.status = 'canceled' then return new; end if;
  -- Same planner calendar and same lock order as booking_reschedule().
  select array_agg(bt.id order by bt.id) into type_ids
    from public.booking_types bt
   where bt.id = new.booking_type_id
      or (bt.host_slug is not null and bt.host_slug = (select host_slug from public.booking_types where id = new.booking_type_id));
  perform 1 from public.booking_types where id = any(type_ids) order by id for update;
  if exists (
    select 1 from public.bookings o
     where o.booking_type_id = any(type_ids) and o.id <> new.id and o.status <> 'canceled'
       and o.start_at < new.end_at and o.end_at > new.start_at
  ) then
    raise exception 'slot_taken';
  end if;
  return new;
end;
$$;
revoke all on function public.bookings_no_overlap() from public, anon, authenticated;
drop trigger if exists bookings_no_overlap on public.bookings;
create trigger bookings_no_overlap before insert on public.bookings
  for each row execute function public.bookings_no_overlap();

-- People who sign themselves up can't go past the limit. Sign-ups entered by staff (source 'mcp') may.
create or replace function public.event_registrations_capacity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cap integer; wait boolean; taken integer;
begin
  if new.status <> 'registered' or new.source = 'mcp' then return new; end if;
  select capacity, coalesce(waitlist_enabled, true) into cap, wait from public.events where id = new.event_id for update;
  if cap is null then return new; end if;
  select coalesce(sum(party_size), 0) into taken from public.event_registrations
   where event_id = new.event_id and status not in ('canceled', 'waitlisted');
  if taken + coalesce(new.party_size, 1) > cap then
    if not wait then raise exception 'event_full'; end if;
    new.status := 'waitlisted';
  end if;
  return new;
end;
$$;
revoke all on function public.event_registrations_capacity() from public, anon, authenticated;
drop trigger if exists event_registrations_capacity on public.event_registrations;
create trigger event_registrations_capacity before insert on public.event_registrations
  for each row execute function public.event_registrations_capacity();
