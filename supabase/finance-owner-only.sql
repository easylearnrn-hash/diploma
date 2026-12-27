-- Payments and invoices belong to one account (hrachfilm@gmail.com), recognised by its account id. See DATA-LOCKDOWN-SETUP.md, "Payments and invoices".
-- The decision is made for every request in the admin-data function (owner-access.ts, same id). This script is the database side:
--   1. nobody but the server can touch the finance tables, and there is no rule left that would open them again by accident
--   2. the owner's account row cannot be renamed, demoted, switched off or deleted, and no other account can be made the owner
--   3. a changed study program goes to the student's invoices by itself (other administrators can no longer write to them)
-- Apply:  supabase db query --linked -f supabase/finance-owner-only.sql     Idempotent.
begin;

-- 1. Closed tables: row level security without a single policy, and no rights for the public keys
do $$
declare p record; t text;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and tablename in ('invoices', 'invoice_drafts', 'invoice_templates', 'monthly_expenses', 'admin_users') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
  foreach t in array array['invoices', 'invoice_drafts', 'invoice_templates', 'monthly_expenses', 'admin_users'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 2. The owner's account. To hand the finances over one day: change the id here and in owner-access.ts, then run this script again.
create or replace function public.guard_owner_account() returns trigger language plpgsql set search_path = '' as $$
declare owner_id constant uuid := 'e585ef2e-7415-487e-9fb9-1fb49514f730';
begin
  if tg_op = 'DELETE' then
    if old.id = owner_id then raise exception 'The owner account cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if new.is_primary and new.id <> owner_id then raise exception 'Another account cannot be made the owner' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if old.id = owner_id and (new.id <> old.id or not new.is_primary or new.status is distinct from old.status or lower(new.email) is distinct from lower(old.email)) then
      raise exception 'The address, status and owner mark of the owner account cannot be changed' using errcode = '42501';
    end if;
    if new.id = owner_id and old.id <> owner_id then raise exception 'Another account cannot be made the owner' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_owner_account() from public, anon, authenticated;
drop trigger if exists guard_owner_account on public.admin_users;
create trigger guard_owner_account before insert or update or delete on public.admin_users for each row execute function public.guard_owner_account();

-- 3. Program of the student -> program on the student's invoices
create or replace function public.sync_invoice_program() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.invoices set program = new.program where student_id = new.student_id and program is distinct from new.program;
  return null;
end $$;
revoke all on function public.sync_invoice_program() from public, anon, authenticated;
drop trigger if exists sync_invoice_program on public.students;
create trigger sync_invoice_program after update of program on public.students for each row
  when (new.program is not null and new.student_id is not null and new.program is distinct from old.program) execute function public.sync_invoice_program();

commit;

-- Rollback of 2 and 3 (part 1 only removes rules that had no effect):
--   drop trigger if exists guard_owner_account on public.admin_users; drop function if exists public.guard_owner_account();
--   drop trigger if exists sync_invoice_program on public.students;   drop function if exists public.sync_invoice_program();
