-- Outlook calendar sync for bookings.
--
-- Each booking is copied to its planner's own Outlook calendar (delegated Microsoft Graph,
-- the same sign-in Cloud uses). These columns remember which Outlook event belongs to the
-- booking, so a reschedule moves it and a cancellation removes it instead of adding another.
--   outlook_event_id    Graph event id in the planner's calendar
--   outlook_profile_id  whose calendar holds it (moves with the booking if the host changes)
--   outlook_synced_at   last successful sync
--   outlook_sync_error  last failure, shown to staff; cleared on success
--
-- Safe to run more than once. The app works before this runs: it just doesn't sync.

alter table public.bookings add column if not exists outlook_event_id text;
alter table public.bookings add column if not exists outlook_profile_id uuid references public.profiles(id) on delete set null;
alter table public.bookings add column if not exists outlook_synced_at timestamptz;
alter table public.bookings add column if not exists outlook_sync_error text;

create index if not exists bookings_outlook_profile_idx on public.bookings (outlook_profile_id) where outlook_event_id is not null;
