-- Primary administrator flag (see SECURITY-FIXES.md). The admin-auth function enforces User Management permissions on the server
-- and refuses any change to the primary account by another admin. is_primary cannot be set through the API. Idempotent.
begin;
alter table public.admin_users add column if not exists is_primary boolean not null default false;
update public.admin_users set is_primary = true where lower(email) = 'hrachfilm@gmail.com' and not is_primary;
create unique index if not exists admin_users_one_primary on public.admin_users (is_primary) where is_primary;
comment on column public.admin_users.is_primary is 'The owner account: all permissions; only it can change or remove itself. Not writable through admin-auth.';
commit;
select email, is_primary from public.admin_users order by is_primary desc, email;
