-- Client portal, phase 5: messages and alerts.
-- Only adds four tables and one rule. Changes no existing records. Safe to run twice.

-- One conversation per client, shared by their whole SIG team. Kept apart from staff direct messages.
create table if not exists public.client_messages (
  id          uuid primary key default gen_random_uuid(),
  contact_id  uuid not null references public.contacts(id) on delete restrict,
  sender_type text not null check (sender_type in ('client', 'staff')),
  sender_id   uuid references public.profiles(id) on delete set null,
  sender_name text not null,
  body        text not null default '' check (char_length(body) <= 5000),
  document_id uuid references public.client_documents(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists client_messages_contact_idx on public.client_messages (contact_id, created_at desc);
create index if not exists client_messages_created_idx on public.client_messages (created_at desc);
create index if not exists client_messages_sender_idx on public.client_messages (sender_id);
create index if not exists client_messages_document_idx on public.client_messages (document_id);

-- A sent message can't be reworded.
create or replace function public.client_messages_keep() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.body is distinct from old.body or new.contact_id is distinct from old.contact_id or new.sender_type is distinct from old.sender_type
     or new.sender_name is distinct from old.sender_name or new.created_at is distinct from old.created_at then
    raise exception 'messages_are_permanent';
  end if;
  return new;
end $$;
drop trigger if exists client_messages_keep on public.client_messages;
create trigger client_messages_keep before update on public.client_messages for each row execute function public.client_messages_keep();

create table if not exists public.client_message_reads (
  contact_id   uuid not null references public.contacts(id) on delete cascade,
  profile_id   uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (contact_id, profile_id)
);
create index if not exists client_message_reads_profile_idx on public.client_message_reads (profile_id);

create table if not exists public.client_notifications (
  id         uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  type       text not null,
  title      text not null,
  href       text not null check (href like '/client%'),
  read_at    timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_notifications_contact_idx on public.client_notifications (contact_id, created_at desc);

create table if not exists public.client_alert_prefs (
  contact_id uuid primary key references public.contacts(id) on delete cascade,
  email      boolean not null default true,
  updated_at timestamptz not null default now()
);

revoke all on function public.client_messages_keep() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['client_messages', 'client_message_reads', 'client_notifications', 'client_alert_prefs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
