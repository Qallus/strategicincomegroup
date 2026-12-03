-- Client overview layouts. Safe to run twice. Only adds; changes no existing data.
-- Server-only tables: row security on, no policies, no access for browsers.

-- The overview every client starts with (one row).
create table if not exists public.client_layout_templates (
  id         boolean primary key default true check (id),
  layout     jsonb not null,
  locked     text[] not null default '{}',
  version    integer not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists client_layout_templates_updated_by_idx on public.client_layout_templates (updated_by);

-- One made by staff for a client, and one the client made. Kept apart so neither overwrites the other.
create table if not exists public.client_layouts (
  account_id uuid not null references public.client_accounts(id) on delete cascade,
  source     text not null check (source in ('staff', 'client')),
  layout     jsonb not null,
  locked     text[] not null default '{}',
  version    integer not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (account_id, source)
);
create index if not exists client_layouts_updated_by_idx on public.client_layouts (updated_by);

-- Portal pages that are turned off.
alter table public.client_portal_settings add column if not exists pages_off text[] not null default '{}';

alter table public.client_layout_templates enable row level security;
alter table public.client_layouts enable row level security;
revoke all on table public.client_layout_templates, public.client_layouts from anon, authenticated;
