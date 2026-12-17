-- Rollback of data-lockdown-phase2b.sql (restores the previous open access; use only in an emergency).
begin;
drop trigger if exists applications_public_guard on public.applications;
grant select, insert, update, delete on public.applications to anon, authenticated;
create policy "Enable delete access for all users" on public.applications for delete to anon, authenticated using (true);
grant select, insert, update, delete on public.students to anon, authenticated;
create policy "Enable delete access for all users" on public.students for delete to anon, authenticated using (true);
create policy "Enable insert access for all users" on public.students for insert to anon, authenticated with check (true);
grant insert, update, delete on public.certificates to anon;
create policy "Allow anon insert certificates" on public.certificates for insert to anon with check (true);
create policy "Allow anon update certificates" on public.certificates for update to anon using (true);
create policy "Allow anon delete certificates" on public.certificates for delete to anon using (true);
commit;
