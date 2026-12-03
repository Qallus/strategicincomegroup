-- Client portal, file 2 of 2 (run 202612030310 first). Safe to run twice.
-- Server-only tables: row security on, no policies, no access for browsers.

create table if not exists public.client_portal_settings (
  id             boolean primary key default true check (id),
  enabled        boolean not null default false,
  terms_body     text not null default '',
  terms_version  integer not null default 1,
  updated_by     uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now()
);
insert into public.client_portal_settings (id) values (true) on conflict do nothing;

-- One portal account per contact, one login per account.
create table if not exists public.client_accounts (
  id                uuid primary key default gen_random_uuid(),
  contact_id        uuid not null unique references public.contacts(id) on delete restrict,
  profile_id        uuid unique references public.profiles(id) on delete set null,
  status            text not null default 'invited' check (status in ('invited', 'active', 'paused')),
  is_test           boolean not null default false,
  terms_version     integer,
  terms_accepted_at timestamptz,
  activated_at      timestamptz,
  last_seen_at      timestamptz,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists client_accounts_created_by_idx on public.client_accounts (created_by);

-- Only a hash of the invite link is stored, so the database never holds a working link.
create table if not exists public.client_invitations (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references public.client_accounts(id) on delete cascade,
  email       text not null,
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  revoked_at  timestamptz,
  sent_at     timestamptz,
  send_error  text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists client_invitations_account_idx on public.client_invitations (account_id, created_at desc);
create index if not exists client_invitations_created_by_idx on public.client_invitations (created_by);

-- planner = CFP (Redtail Writing Advisor), csa = CSA (Redtail Servicing Advisor). A row here is a staff choice.
create table if not exists public.client_team (
  contact_id          uuid not null references public.contacts(id) on delete cascade,
  role                text not null check (role in ('planner', 'csa')),
  employee_profile_id uuid not null references public.employee_profiles(id) on delete cascade,
  updated_by          uuid references public.profiles(id) on delete set null,
  updated_at          timestamptz not null default now(),
  primary key (contact_id, role)
);
create index if not exists client_team_employee_idx on public.client_team (employee_profile_id);
create index if not exists client_team_updated_by_idx on public.client_team (updated_by);

-- Redtail gives advisor names as plain text. This says which team member each name is.
create table if not exists public.advisor_aliases (
  name_key            text primary key,
  redtail_name        text not null,
  employee_profile_id uuid not null references public.employee_profiles(id) on delete cascade,
  updated_at          timestamptz not null default now()
);
create index if not exists advisor_aliases_employee_idx on public.advisor_aliases (employee_profile_id);

create table if not exists public.client_households (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists client_households_created_by_idx on public.client_households (created_by);
create table if not exists public.client_household_members (
  contact_id   uuid primary key references public.contacts(id) on delete cascade,
  household_id uuid not null references public.client_households(id) on delete cascade,
  relationship text,
  created_at   timestamptz not null default now()
);
create index if not exists client_household_members_household_idx on public.client_household_members (household_id);

-- One row per signed-in browser, so an idle login can be ended on the server.
create table if not exists public.client_sessions (
  session_id   text primary key,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists client_sessions_profile_idx on public.client_sessions (profile_id);

-- Add-only history. No foreign keys, so deleting a record never erases what happened to it.
create table if not exists public.client_audit_log (
  id          bigint generated always as identity primary key,
  contact_id  uuid,
  actor_id    uuid,
  actor_type  text not null check (actor_type in ('client', 'staff', 'system')),
  action      text not null,
  details     jsonb not null default '{}',
  ip          text,
  created_at  timestamptz not null default now()
);
create index if not exists client_audit_log_contact_idx on public.client_audit_log (contact_id, created_at desc);

create or replace function public.client_audit_log_no_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'The client audit log cannot be changed.';
end;
$$;
drop trigger if exists client_audit_log_no_change on public.client_audit_log;
create trigger client_audit_log_no_change
  before update or delete on public.client_audit_log
  for each row execute function public.client_audit_log_no_change();
revoke all on function public.client_audit_log_no_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['client_portal_settings','client_accounts','client_invitations','client_team','advisor_aliases',
    'client_households','client_household_members','client_sessions','client_audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
