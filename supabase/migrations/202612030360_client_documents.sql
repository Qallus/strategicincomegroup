-- Client portal, phase 4: private documents and to-dos.
-- Only adds a private file store and three tables. Changes no existing records. Safe to run twice.

insert into storage.buckets (id, name, public, file_size_limit)
values ('client-vault', 'client-vault', false, 26214400)
on conflict (id) do nothing;

create table if not exists public.client_tasks (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid not null references public.contacts(id) on delete restrict,
  title        text not null check (char_length(title) between 1 and 200),
  details      text check (char_length(details) <= 2000),
  due_on       date,
  wants_file   boolean not null default false,
  status       text not null default 'open' check (status in ('open', 'done', 'canceled')),
  created_by   uuid references public.profiles(id) on delete set null,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists client_tasks_contact_idx on public.client_tasks (contact_id, status, due_on);
create index if not exists client_tasks_created_by_idx on public.client_tasks (created_by);

-- "restrict": a contact with files can't be deleted, so a file never loses its owner.
create table if not exists public.client_documents (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid not null references public.contacts(id) on delete restrict,
  task_id      uuid references public.client_tasks(id) on delete set null,
  title        text not null check (char_length(title) between 1 and 200),
  category     text not null check (category in ('statements', 'taxes', 'insurance', 'estate', 'plan', 'other')),
  file_name    text not null,
  mime         text not null,
  size_bytes   bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  storage_path text not null unique,
  source       text not null check (source in ('staff', 'client', 'cloud')),
  uploaded_by  uuid references public.profiles(id) on delete set null,
  scan_status  text not null default 'not_scanned' check (scan_status in ('not_scanned', 'clean', 'blocked')),
  created_at   timestamptz not null default now()
);
create index if not exists client_documents_contact_idx on public.client_documents (contact_id, created_at desc);
create index if not exists client_documents_task_idx on public.client_documents (task_id);
create index if not exists client_documents_uploaded_by_idx on public.client_documents (uploaded_by);

-- One row per person who may see a file. Family members are chosen one by one.
create table if not exists public.client_document_shares (
  document_id uuid not null references public.client_documents(id) on delete cascade,
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  shared_by   uuid references public.profiles(id) on delete set null,
  shared_at   timestamptz not null default now(),
  removed_at  timestamptz,
  viewed_at   timestamptz,
  primary key (document_id, contact_id)
);
create index if not exists client_document_shares_contact_idx on public.client_document_shares (contact_id) where removed_at is null;
create index if not exists client_document_shares_shared_by_idx on public.client_document_shares (shared_by);

do $$
declare t text;
begin
  foreach t in array array['client_tasks', 'client_documents', 'client_document_shares'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
