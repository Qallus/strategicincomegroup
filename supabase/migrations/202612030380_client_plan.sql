-- Client portal, phase 6: My Plan and contact detail change requests.
-- Only adds two tables. Changes no existing records. Safe to run twice.

create table if not exists public.client_plan (
  contact_id     uuid primary key references public.contacts(id) on delete cascade,
  phase          smallint check (phase between 1 and 3),
  next_review_on date,
  services       text[] not null default '{}',
  updated_by     uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now()
);
create index if not exists client_plan_updated_by_idx on public.client_plan (updated_by);

-- What a client asked SIG to change. Kept, so there is a record of who asked and who answered.
create table if not exists public.client_change_requests (
  id         uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete restrict,
  changes    jsonb not null default '{}'::jsonb,
  note       text not null default '' check (char_length(note) <= 1000),
  status     text not null default 'open' check (status in ('open', 'done', 'declined', 'canceled')),
  reply      text not null default '' check (char_length(reply) <= 1000),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_change_requests_contact_idx on public.client_change_requests (contact_id, created_at desc);
create index if not exists client_change_requests_decided_by_idx on public.client_change_requests (decided_by);
-- One open request per client at a time.
create unique index if not exists client_change_requests_open_uidx on public.client_change_requests (contact_id) where status = 'open';

do $$
declare t text;
begin
  foreach t in array array['client_plan', 'client_change_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
