-- PRIVATE storage bucket for files attached to website forms: résumés, cover letters and
-- job-application signatures. No public read and no RLS policies: only the service-role
-- client (public forms API) writes, and the dashboard reads through short-lived signed URLs.
-- lib/forms/attachments.ts also creates it on first use if this hasn't run.
insert into storage.buckets (id, name, public, file_size_limit)
values ('sig-applications', 'sig-applications', false, 10485760)
on conflict (id) do update set public = false;
