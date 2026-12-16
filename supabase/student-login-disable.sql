-- Lets an admin switch a student's access off (User Management → Students tab). Two independent switches per student:
--   login_disabled             the student portal sign-in (Student-page.html)
--   application_view_disabled  the application status sign-in (application-status.html)
-- Additive and safe to re-run:
--
--   supabase db query --linked -f supabase/student-login-disable.sql
--
-- The flag lives in application_secrets (private: only the admin-auth / portal-auth Edge Functions can read or write it).
-- Every student starts enabled; no row has to exist beforehand, so students who get access later are manageable straight away.

alter table if exists public.application_secrets add column if not exists login_disabled                boolean not null default false;
alter table if exists public.application_secrets add column if not exists login_disabled_at             timestamptz;
alter table if exists public.application_secrets add column if not exists application_view_disabled    boolean not null default false;
alter table if exists public.application_secrets add column if not exists application_view_disabled_at timestamptz;
