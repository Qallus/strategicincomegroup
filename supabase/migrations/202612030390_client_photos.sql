-- Client portal: profile photos.
-- Only adds a private file store and one table. Changes no existing records. Safe to run twice.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('client-photos', 'client-photos', false, 1048576, array['image/webp'])
on conflict (id) do nothing;

create table if not exists public.client_photos (
  contact_id   uuid primary key references public.contacts(id) on delete cascade,
  storage_path text not null unique,
  updated_at   timestamptz not null default now()
);

alter table public.client_photos enable row level security;
revoke all on table public.client_photos from anon, authenticated;

notify pgrst, 'reload schema';
