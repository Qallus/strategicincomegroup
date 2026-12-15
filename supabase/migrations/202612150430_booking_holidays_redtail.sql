-- Booking availability: office holidays and the Redtail calendar.
--
-- employee_profiles
--   booking_holidays       Office holidays this person is closed on (keys from lib/booking/holidays.ts,
--                          e.g. 'thanksgiving' = Wed–Fri). NULL = SIG's default list, so everyone starts
--                          with the national holidays closed without anyone setting anything up.
--   booking_check_redtail  on (default): activities on their Redtail calendar block booking slots.
--                          Redtail is SIG's main calendar. Only used once Redtail Production is connected.
--   redtail_user_id        Their Redtail login (database user id). Filled in automatically by matching
--                          email addresses the first time it's needed; an admin can correct it.
--
-- Server-only columns on an existing table. Safe to run more than once.

alter table public.employee_profiles add column if not exists booking_holidays text[];
alter table public.employee_profiles add column if not exists booking_check_redtail boolean not null default true;
alter table public.employee_profiles add column if not exists redtail_user_id integer;

-- One SIG staff member per Redtail login.
create unique index if not exists employee_profiles_redtail_user_id_key
  on public.employee_profiles (redtail_user_id) where redtail_user_id is not null;
