-- Personal details for client automations (birthday cards; one vs two emails by marital
-- status). Filled by the Redtail contact sync (lib/redtail/map.ts) and editable in SIG.
alter table public.contacts add column if not exists date_of_birth  date;
alter table public.contacts add column if not exists gender         text;
alter table public.contacts add column if not exists marital_status text;
-- Never send birthday messages to someone who has passed away.
alter table public.contacts add column if not exists date_of_death  date;

-- Birthday automation looks contacts up by month/day of birth.
create index if not exists contacts_birthday_md_idx
  on public.contacts ((extract(month from date_of_birth)), (extract(day from date_of_birth)))
  where date_of_birth is not null and date_of_death is null;
