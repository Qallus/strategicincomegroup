-- Client portal, phase 3: link meetings and event sign-ups to a client, and let people cancel a sign-up.
-- Only adds columns and indexes. Changes no existing records. Safe to run twice.
--
-- contact_id is only set when the client was signed in, or when staff confirm the match.
-- It is never guessed from an email address, because spouses can share one.

alter table public.bookings add column if not exists contact_id uuid references public.contacts(id) on delete set null;
create index if not exists bookings_contact_start_idx on public.bookings (contact_id, start_at) where contact_id is not null;

alter table public.event_registrations add column if not exists contact_id uuid references public.contacts(id) on delete set null;
alter table public.event_registrations add column if not exists cancelled_at timestamptz;
alter table public.event_registrations add column if not exists cancelled_by text;
-- SHA-256 of the link in the confirmation email. The link itself is never stored.
alter table public.event_registrations add column if not exists cancel_token_hash text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'event_registrations_cancelled_by_check') then
    alter table public.event_registrations add constraint event_registrations_cancelled_by_check
      check (cancelled_by is null or cancelled_by in ('client', 'staff'));
  end if;
end $$;

create unique index if not exists event_registrations_cancel_token_key on public.event_registrations (cancel_token_hash) where cancel_token_hash is not null;
create index if not exists event_registrations_contact_idx on public.event_registrations (contact_id) where contact_id is not null;
-- A client can hold one active sign-up per event.
create unique index if not exists event_registrations_one_per_client on public.event_registrations (event_id, contact_id)
  where contact_id is not null and status <> 'canceled';

notify pgrst, 'reload schema';
