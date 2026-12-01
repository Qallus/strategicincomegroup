-- Redtail → SIG contact sync, v1 (one-way pull). Redtail is the system of record for
-- client master data; SIG-only fields (tags, notes, list, opt-ins, owner) are never touched.
-- See lib/redtail/sync.ts.

-- Link + sync state on each contact. Development (review) and Production are separate
-- Redtail databases whose ids overlap, so the link is (environment, id).
alter table public.contacts add column if not exists redtail_id          bigint;
alter table public.contacts add column if not exists redtail_environment text check (redtail_environment in ('development', 'production'));
alter table public.contacts add column if not exists redtail_updated_at  timestamptz;  -- Redtail's own updated_at
alter table public.contacts add column if not exists redtail_synced_at   timestamptz;  -- when SIG last wrote it
alter table public.contacts add column if not exists redtail_hash        text;         -- hash of mapped fields; skip no-op writes

create unique index if not exists contacts_redtail_link_uidx
  on public.contacts (redtail_environment, redtail_id)
  where redtail_id is not null;

-- Linking an existing SIG contact by email the first time it's seen in Redtail.
create index if not exists contacts_email_lower_idx on public.contacts (lower(email));

-- One row per sync run: what ran, against which environment, and what changed.
create table if not exists public.redtail_sync_runs (
  id            uuid primary key default gen_random_uuid(),
  environment   text not null check (environment in ('development', 'production')),
  mode          text not null check (mode in ('full', 'incremental')),
  status        text not null default 'running' check (status in ('running', 'success', 'error')),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  -- Redtail changes at or after this time were requested (incremental runs).
  since         timestamptz,
  fetched       integer not null default 0,
  created       integer not null default 0,
  updated       integer not null default 0,
  linked        integer not null default 0,   -- existing SIG contact matched by email
  unchanged     integer not null default 0,
  archived      integer not null default 0,   -- deleted in Redtail
  error         text,
  triggered_by  uuid references public.profiles(id) on delete set null  -- null = scheduled
);

create index if not exists redtail_sync_runs_env_started_idx
  on public.redtail_sync_runs (environment, started_at desc);

-- Server-only: written and read through the service-role client. No policies.
alter table public.redtail_sync_runs enable row level security;
