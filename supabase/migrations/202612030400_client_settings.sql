-- Client portal: what each client wants to hear about, and how.
-- Only adds one table and three columns. Changes no existing records. Safe to run twice.

-- One row per choice a client made. No row means the usual default.
create table if not exists public.client_alert_choices (
  contact_id uuid not null references public.contacts(id) on delete cascade,
  channel    text not null check (channel in ('bell', 'email', 'push', 'sms')),
  topic      text not null check (topic in ('message', 'document', 'task', 'profile', 'greetings')),
  is_on      boolean not null,
  updated_at timestamptz not null default now(),
  primary key (contact_id, channel, topic)
);
alter table public.client_alert_choices enable row level security;
revoke all on table public.client_alert_choices from anon, authenticated;

-- Kept for email and text timing, but not listed, when a client turns that bell alert off.
alter table public.client_notifications add column if not exists hidden boolean not null default false;
alter table public.client_notifications add column if not exists texted_at timestamptz;

-- Text alerts stay off until compliance approves the wording.
alter table public.client_portal_settings add column if not exists text_alerts boolean not null default false;

notify pgrst, 'reload schema';
