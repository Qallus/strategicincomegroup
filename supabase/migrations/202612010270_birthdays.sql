-- Client birthdays: rules decide who gets what (email, text, mailed gift) and when; one
-- event row per contact per year tracks what actually happened. Managed from
-- Dashboard → Clients → Birthdays and the SIG MCP tools; run hourly by
-- scripts/birthday-cron.mjs. Logic: lib/birthdays/server.ts.

-- ── Email opt-in: SIG's clients have opted in to email and SMS ──
update public.contacts set email_opt_in = true, sms_opt_in = true
where redtail_id is not null and (email_opt_in = false or sms_opt_in = false);

-- ── Settings (one row) ──
create table if not exists public.birthday_settings (
  id           smallint primary key default 1 check (id = 1),
  enabled      boolean not null default true,
  -- Due emails/texts go out at or after this hour, Arizona time (America/Phoenix, no DST).
  send_hour    smallint not null default 9 check (send_hour between 0 and 23),
  -- How far ahead birthdays are planned (gifts need lead time to be mailed).
  horizon_days smallint not null default 60 check (horizon_days between 7 and 120),
  updated_by   uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now()
);
insert into public.birthday_settings (id) values (1) on conflict (id) do nothing;

-- ── Rules: lowest priority number that matches wins ──
create table if not exists public.birthday_rules (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null,
  enabled                 boolean not null default true,
  priority                integer not null default 100,
  -- Empty array = any. Compared case-insensitively against the contact.
  match_categories        text[] not null default '{}',  -- Redtail category, e.g. 'AAA Client'
  match_statuses          text[] not null default '{}',  -- Redtail status, e.g. 'Active Client'
  match_marital_statuses  text[] not null default '{}',  -- e.g. 'Married'
  match_tags              text[] not null default '{}',  -- SIG contact tags (any of)
  send_email              boolean not null default true,
  email_template_id       uuid references public.email_templates(id) on delete set null,  -- null = the 'client_birthday' automation template
  email_days_before       smallint not null default 1 check (email_days_before between 0 and 60),
  send_sms                boolean not null default false,
  sms_body                text,
  sms_days_before         smallint not null default 0 check (sms_days_before between 0 and 60),
  gift_type               text,                                     -- null = no gift
  gift_days_before        smallint not null default 14 check (gift_days_before between 0 and 120),  -- mail-by lead time
  notes                   text,
  updated_by              uuid references public.profiles(id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists birthday_rules_priority_idx on public.birthday_rules (priority) where enabled;

-- ── Events: one per contact per birthday year ──
create table if not exists public.birthday_events (
  id                   uuid primary key default gen_random_uuid(),
  contact_id           uuid not null references public.contacts(id) on delete cascade,
  birthday_year        smallint not null,
  birthday_on          date not null,            -- the birthday this year (Feb 29 → Feb 28 in other years)
  age_turning          smallint,
  rule_id              uuid references public.birthday_rules(id) on delete set null,
  rule_name            text,
  -- Email
  email_status         text not null default 'pending' check (email_status in ('pending', 'sent', 'skipped', 'failed', 'off')),
  email_template_id    uuid references public.email_templates(id) on delete set null,
  email_scheduled_for  date,
  email_sent_at        timestamptz,
  email_log_id         uuid,
  email_error          text,
  -- Text
  sms_status           text not null default 'off' check (sms_status in ('pending', 'sent', 'skipped', 'failed', 'off')),
  sms_body             text,
  sms_scheduled_for    date,
  sms_sent_at          timestamptz,
  sms_error            text,
  -- Mailed gift
  gift_type            text,
  gift_status          text not null default 'none' check (gift_status in ('none', 'planned', 'ordered', 'mailed', 'delivered', 'skipped')),
  gift_mail_by         date,
  gift_mailed_on       date,
  gift_tracking        text,
  notes                text,
  -- Set when staff/AI edit the event; planning then leaves it alone.
  overridden           boolean not null default false,
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (contact_id, birthday_year)
);
create index if not exists birthday_events_due_email_idx on public.birthday_events (email_scheduled_for) where email_status = 'pending';
create index if not exists birthday_events_due_sms_idx on public.birthday_events (sms_scheduled_for) where sms_status = 'pending';
create index if not exists birthday_events_birthday_idx on public.birthday_events (birthday_on);

-- Server-only (service role). No policies.
alter table public.birthday_settings enable row level security;
alter table public.birthday_rules    enable row level security;
alter table public.birthday_events   enable row level security;

-- ── Starter template + automation mapping (edit the content in Dashboard → Emails → Templates) ──
insert into public.email_templates (name, slug, subject, preheader, html_body, text_body, category, status, available_fields)
values (
  'Client birthday',
  'client-birthday',
  'Happy birthday, {{preferred_name}}!',
  'Wishing you a wonderful year ahead.',
  '<div style="font-family:Georgia,''Times New Roman'',serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#0d1a3a">
  <p style="font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:#b08d57;margin:0 0 16px">Strategic Income Group</p>
  <h1 style="font-size:30px;font-weight:normal;margin:0 0 20px">Happy birthday, {{preferred_name}}!</h1>
  <p style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#33384a">Everyone at Strategic Income Group is thinking of you today. Thank you for the trust you place in us. It is a privilege to walk alongside you and your family.</p>
  <p style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#33384a">We hope this year is full of good health, time with the people you love, and plenty to celebrate.</p>
  <p style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#33384a;margin-top:28px">Warmly,<br>{{advisor_name}}<br>Strategic Income Group</p>
</div>',
  'Happy birthday, {{preferred_name}}!

Everyone at Strategic Income Group is thinking of you today. Thank you for the trust you place in us. It is a privilege to walk alongside you and your family.

We hope this year is full of good health, time with the people you love, and plenty to celebrate.

Warmly,
{{advisor_name}}
Strategic Income Group',
  'birthday',
  'active',
  array['first_name', 'last_name', 'full_name', 'preferred_name', 'birthday', 'age_turning', 'advisor_name', 'household_name', 'category']
)
on conflict (slug) do nothing;

insert into public.email_template_mappings (event_key, template_id, enabled, description)
select 'client_birthday', id, true, 'Default client birthday email (birthday rules can pick a different template).'
from public.email_templates where slug = 'client-birthday'
on conflict (event_key) do nothing;

-- ── Default rule: every client gets the birthday email the day before ──
insert into public.birthday_rules (name, priority, send_email, email_days_before, notes)
select 'All clients', 1000, true, 1, 'Catch-all. Add higher-priority rules (lower number) for categories that also get a gift.'
where not exists (select 1 from public.birthday_rules);
