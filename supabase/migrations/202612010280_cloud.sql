-- Cloud (Dashboard → Cloud): SIG's files in SharePoint / OneDrive, through Microsoft Graph.
--
-- SharePoint is the only copy of every file; nothing here stores file contents.
--   microsoft_connections  each staff member's own Microsoft 365 sign-in (delegated access), so
--                          Cloud shows exactly what Microsoft 365 lets that person see. The refresh
--                          token is AES-256-GCM encrypted by the app (lib/credentials/crypto.ts);
--                          the database only holds ciphertext.
--   cloud_client_folders   which SharePoint folder belongs to which contact (one per contact).
--
-- Server-only (service role). RLS on, no policies: the API routes check the caller.

-- ── Microsoft sign-ins ──────────────────────────────────────────────────────
create table if not exists public.microsoft_connections (
  profile_id         uuid primary key references public.profiles(id) on delete cascade,
  ms_user_id         text not null,
  email              text,
  display_name       text,
  scopes             text,
  refresh_ciphertext text not null,
  refresh_iv         text not null,
  refresh_auth_tag   text not null,
  refresh_key_version integer not null default 1,
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.microsoft_connections enable row level security;

-- ── Client folders ──────────────────────────────────────────────────────────
create table if not exists public.cloud_client_folders (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  drive_id    text not null,
  item_id     text not null,
  name        text not null,
  web_url     text,
  path        text,
  linked_by   uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint cloud_client_folders_contact_unique unique (contact_id)
);

create index if not exists cloud_client_folders_item_idx on public.cloud_client_folders (drive_id, item_id);

alter table public.cloud_client_folders enable row level security;
