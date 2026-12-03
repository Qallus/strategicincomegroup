-- Closes direct database access that the app doesn't use. Every write in the app goes through
-- the server (service role), which these policies never applied to. Safe to run twice.

-- Any signed-in user could change any column of their own profile, including role.
drop policy if exists "profiles_update_self" on public.profiles;
-- Admins could do the same, so an Admin could make themselves a Super Admin.
drop policy if exists "profiles_manage_users_write" on public.profiles;
revoke insert, update, delete, truncate on table public.profiles from anon, authenticated;

-- Anyone, signed in or not, could add rows here (for example, fake notifications).
-- The public website forms post to the server, so they don't need these.
do $$
declare t record;
begin
  for t in select * from (values
    ('notifications','notifications_public_insert'),
    ('participants','participants_public_insert'),
    ('check_in_results','check_in_results_public_insert'),
    ('check_in_answers','check_in_answers_public_insert'),
    ('survey_responses','survey_responses_public_insert'),
    ('survey_answers','survey_answers_public_insert'),
    ('inner_circle_responses','inner_circle_public_insert'),
    ('email_journey_events','email_journey_public_insert'),
    ('form_submissions','form_submissions_public_insert')
  ) as x(tbl, pol) loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop policy if exists %I on public.%I', t.pol, t.tbl);
      execute format('revoke insert on table public.%I from anon, authenticated', t.tbl);
    end if;
  end loop;
  -- A leftover table that never had row security switched on.
  if to_regclass('public.impact_scores') is not null then
    execute 'alter table public.impact_scores enable row level security';
  end if;
end $$;

-- A paused or suspended account keeps a working login token for a while. It must not read anything.
create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles
  where (id = auth.uid() or auth_user_id = auth.uid()) and status = 'active'
  limit 1
$$;

-- Check: this should return no rows.
select tablename, policyname, cmd from pg_policies
where schemaname = 'public'
  and (policyname in ('profiles_update_self', 'profiles_manage_users_write')
    or (cmd = 'INSERT' and with_check = 'true'));
