-- Staff availability for bookings: work schedule, Outlook, day overrides and approval.
--
-- employee_profiles
--   booking_use_schedule   on: the person's Work schedule (My Profile → Schedule) sets the weekly
--                          hours of ALL their booking pages, replacing each page's own hours.
--   booking_check_outlook  on: busy time in their Outlook calendar blocks booking slots.
-- staff_availability_overrides
--   One-off changes for a person, across all their booking pages: a day off, different hours,
--   or extra hours on a day they don't normally work.
--     is_available = false, no times  → the whole day is off
--     is_available = false, times     → that window is blocked
--     is_available = true,  times     → that window is open (added to the day)
-- booking_types.requires_approval
--   on: bookings from the website or client portal arrive as "pending" (Requested). The time is
--   held, and the planner accepts, declines or proposes another time from Bookings & Events.
--
-- Server-only (service role): RLS on, no policies. Safe to run more than once.

alter table public.employee_profiles add column if not exists booking_use_schedule boolean not null default false;
alter table public.employee_profiles add column if not exists booking_check_outlook boolean not null default true;

alter table public.booking_types add column if not exists requires_approval boolean not null default false;

create table if not exists public.staff_availability_overrides (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  override_date date not null,
  is_available  boolean not null default false,
  start_time    time,
  end_time      time,
  note          text,
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint staff_availability_overrides_times check (
    (start_time is null and end_time is null and is_available = false)
    or (start_time is not null and end_time is not null and end_time > start_time)
  ),
  constraint staff_availability_overrides_note_len check (note is null or char_length(note) <= 200)
);

create index if not exists staff_availability_overrides_lookup on public.staff_availability_overrides (profile_id, override_date);

alter table public.staff_availability_overrides enable row level security;
revoke all on public.staff_availability_overrides from anon, authenticated;
