-- Booking outreach (Dashboard → Bookings → Outreach).
-- A planner ticks the clients they need to meet, picks a timeframe (the next 30 days, or a
-- month such as March) and sends. The app emails and texts each client a link to the planner's
-- booking page, follows up on day 7 (email) and day 14 (email + text), and stops as soon as the
-- client books. Seven days after the third try it goes back to the planner to decide what's next.
-- Every message is logged (booking_outreach_messages) so texts can be recorded in Redtail.
-- Safe to run more than once.

create table if not exists public.booking_outreach (
  id                  uuid primary key default gen_random_uuid(),
  contact_id          uuid not null references public.contacts(id) on delete cascade,
  planner_employee_id uuid not null references public.employee_profiles(id) on delete cascade,
  booking_type_id     uuid references public.booking_types(id) on delete set null,
  timeframe           text not null check (timeframe in ('soon', 'month')),
  target_month        date,
  status              text not null default 'active' check (status in ('active', 'booked', 'needs_planner', 'stopped')),
  attempts            integer not null default 0 check (attempts between 0 and 3),
  next_attempt_at     timestamptz,
  last_attempt_at     timestamptz,
  booked_booking_id   uuid references public.bookings(id) on delete set null,
  booked_at           timestamptz,
  handed_back_at      timestamptz,
  outcome_note        text,
  created_by          uuid references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (timeframe = 'soon' or target_month is not null)
);
-- One open outreach per client at a time.
create unique index if not exists booking_outreach_open_idx
  on public.booking_outreach (contact_id) where status in ('active', 'needs_planner');
create index if not exists booking_outreach_due_idx on public.booking_outreach (next_attempt_at) where status = 'active';
create index if not exists booking_outreach_planner_idx on public.booking_outreach (planner_employee_id, created_at desc);
create index if not exists booking_outreach_type_idx on public.booking_outreach (booking_type_id);
create index if not exists booking_outreach_booking_idx on public.booking_outreach (booked_booking_id);
create index if not exists booking_outreach_created_by_idx on public.booking_outreach (created_by);

-- Every email and text sent (or skipped), for the planner's history and compliance.
-- redtail_logged_at stays empty until the text is recorded as a Redtail activity (Production).
create table if not exists public.booking_outreach_messages (
  id                  uuid primary key default gen_random_uuid(),
  outreach_id         uuid not null references public.booking_outreach(id) on delete cascade,
  contact_id          uuid not null references public.contacts(id) on delete cascade,
  attempt             integer not null check (attempt between 1 and 3),
  channel             text not null check (channel in ('email', 'sms')),
  status              text not null check (status in ('sent', 'skipped', 'failed')),
  to_address          text,
  subject             text,
  body                text,
  error               text,
  redtail_logged_at   timestamptz,
  redtail_activity_id text,
  created_at          timestamptz not null default now()
);
create index if not exists booking_outreach_messages_outreach_idx on public.booking_outreach_messages (outreach_id, created_at);
create index if not exists booking_outreach_messages_contact_idx on public.booking_outreach_messages (contact_id, created_at desc);
create index if not exists booking_outreach_messages_redtail_idx on public.booking_outreach_messages (created_at)
  where channel = 'sms' and status = 'sent' and redtail_logged_at is null;

-- Wording for each timeframe and try. Empty sms_body = no text on that try.
create table if not exists public.booking_outreach_templates (
  timeframe   text not null check (timeframe in ('soon', 'month')),
  attempt     integer not null check (attempt between 1 and 3),
  subject     text not null,
  email_body  text not null,
  sms_body    text not null default '',
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (timeframe, attempt)
);
create index if not exists booking_outreach_templates_updated_by_idx on public.booking_outreach_templates (updated_by);

-- Server-only tables: the app reads and writes them with the service role.
do $$
declare t text;
begin
  foreach t in array array['booking_outreach', 'booking_outreach_messages', 'booking_outreach_templates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
