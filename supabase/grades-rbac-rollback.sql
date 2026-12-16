-- Rollback of supabase/grades-rbac.sql: puts the old public-key access back. The audit log table and its history are kept
-- (no longer filled once the trigger is dropped).
begin;

drop trigger if exists grade_audit_capture on public.student_grades;
drop trigger if exists student_grades_recompute_gpa on public.student_grades;
drop trigger if exists transfer_credits_recompute_gpa on public.transfer_credits;
drop trigger if exists course_requires_instructor on public.courses;

grant select, insert, update, delete on public.student_grades, public.student_grade_items, public.transfer_credits to anon;
grant select on public.v_student_course_grades to anon;
create policy "Allow anon to read grades" on public.student_grades for select to anon using (true);
create policy "Allow anon to insert grades" on public.student_grades for insert to anon with check (true);
create policy "Allow anon to update grades" on public.student_grades for update to anon using (true);
create policy "Allow anon to delete grades" on public.student_grades for delete to anon using (true);
create policy "sgi anon select" on public.student_grade_items for select to anon using (true);
create policy "sgi anon insert" on public.student_grade_items for insert to anon with check (true);
create policy "sgi anon update" on public.student_grade_items for update to anon using (true);
create policy "sgi anon delete" on public.student_grade_items for delete to anon using (true);
create policy "Allow anonymous to read transfer credits" on public.transfer_credits for select using (true);
create policy "Allow anonymous to insert transfer credits" on public.transfer_credits for insert with check (true);
create policy "Allow anonymous to update transfer credits" on public.transfer_credits for update using (true);
create policy "Allow anonymous to delete transfer credits" on public.transfer_credits for delete using (true);

grant insert, update, delete on public.courses, public.course_enrollments, public.student_groups to anon;
grant select, insert, update, delete on public.teachers to anon;

commit;
