-- Rollback of phase 2C (supabase/data-lockdown-phase2c.sql): back to the phase 2B state. Generated from the live policies before 2C.
begin;

-- applications / students: the phase 2B column grants
revoke all on public.applications from anon, authenticated;
grant select (id, reference_number, control_number, document_id, verification_hash, barcode, username, applicant_name, email, phone,
  institutional_email, program, start_term, submission_date, payload, status, status_message, status_history, status_updated_at,
  rfe_documents_requested, uploaded_documents, card_number, date_of_birth, applicant_name_armenian, active_student_semester,
  active_student_response) on public.applications to anon, authenticated;
grant insert (id, reference_number, control_number, document_id, verification_hash, barcode, hash, username, password_hash, plain_password,
  applicant_name, applicant_name_armenian, email, phone, program, start_term, submission_date, payload, status, date_of_birth)
  on public.applications to anon, authenticated;
grant update (credentials_screenshot, applicant_name, applicant_name_armenian, date_of_birth, payload, uploaded_documents, active_student_response)
  on public.applications to anon, authenticated;
revoke all on public.students from anon, authenticated;
grant select (id, student_id, full_name, email, program, start_term, status, application_id, metadata, "group", group_name,
  enrollment_status, date_of_birth, created_at, updated_at) on public.students to anon, authenticated;
grant update (full_name, date_of_birth, metadata, updated_at) on public.students to anon, authenticated;
grant select on public.application_light to anon, authenticated;
grant select, insert, update, delete on public.enrollment_questionnaires, public.student_form_submissions to anon, authenticated;
grant insert on public.user_activity_log to anon, authenticated;
drop policy if exists "Public can file student forms" on public.student_form_submissions;
drop policy if exists "Upload application documents" on storage.objects;
drop policy if exists "Upload student form documents" on storage.objects;
update storage.buckets set public = true where id in ('application-documents', 'student-documents', 'email-attachments');

drop policy if exists "Allow anonymous insert questionnaires" on public.enrollment_questionnaires;
create policy "Allow anonymous insert questionnaires" on public.enrollment_questionnaires as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anonymous select own questionnaire" on public.enrollment_questionnaires;
create policy "Allow anonymous select own questionnaire" on public.enrollment_questionnaires as permissive for select to anon
  using (true);
drop policy if exists "Allow authenticated full access" on public.enrollment_questionnaires;
create policy "Allow authenticated full access" on public.enrollment_questionnaires as permissive for all to authenticated
  using (true);
drop policy if exists "VID: hrachfilm can read questionnaires" on public.enrollment_questionnaires;
create policy "VID: hrachfilm can read questionnaires" on public.enrollment_questionnaires as permissive for select to authenticated
  using ((lower((auth.jwt() ->> 'email'::text)) = 'hrachfilm@gmail.com'::text));
drop policy if exists "Allow anon delete student form submissions" on public.student_form_submissions;
create policy "Allow anon delete student form submissions" on public.student_form_submissions as permissive for delete to anon
  using (true);
drop policy if exists "Allow anon insert student form submissions" on public.student_form_submissions;
create policy "Allow anon insert student form submissions" on public.student_form_submissions as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anon select student form submissions" on public.student_form_submissions;
create policy "Allow anon select student form submissions" on public.student_form_submissions as permissive for select to anon
  using (true);
drop policy if exists "Allow anon update student form submissions" on public.student_form_submissions;
create policy "Allow anon update student form submissions" on public.student_form_submissions as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "Allow insert for authenticated users" on public.user_activity_log;
create policy "Allow insert for authenticated users" on public.user_activity_log as permissive for insert to anon
  with check (true);
drop policy if exists "Allow read for users" on public.user_activity_log;
create policy "Allow read for users" on public.user_activity_log as permissive for select to anon
  using (true);
drop policy if exists "Anon can insert activity logs" on public.user_activity_log;
create policy "Anon can insert activity logs" on public.user_activity_log as permissive for insert to anon
  with check (true);
drop policy if exists "Anon can read activity logs" on public.user_activity_log;
create policy "Anon can read activity logs" on public.user_activity_log as permissive for select to anon
  using (true);
drop policy if exists "Admins can delete documents" on storage.objects;
create policy "Admins can delete documents" on storage.objects as permissive for delete to authenticated
  using ((bucket_id = 'application-documents'::text));
drop policy if exists "Allow anon delete from student-documents" on storage.objects;
create policy "Allow anon delete from student-documents" on storage.objects as permissive for delete to anon
  using ((bucket_id = 'student-documents'::text));
drop policy if exists "Allow anon read from student-documents" on storage.objects;
create policy "Allow anon read from student-documents" on storage.objects as permissive for select to anon
  using ((bucket_id = 'student-documents'::text));
drop policy if exists "Allow anon upload to student-documents" on storage.objects;
create policy "Allow anon upload to student-documents" on storage.objects as permissive for insert to anon
  with check ((bucket_id = 'student-documents'::text));
drop policy if exists "Authenticated users can upload files" on storage.objects;
create policy "Authenticated users can upload files" on storage.objects as permissive for insert to public
  with check ((bucket_id = 'application-documents'::text));
drop policy if exists "Public Access" on storage.objects;
create policy "Public Access" on storage.objects as permissive for select to public
  using ((bucket_id = 'application-documents'::text));
drop policy if exists "Public read access for application documents" on storage.objects;
create policy "Public read access for application documents" on storage.objects as permissive for select to public
  using ((bucket_id = 'application-documents'::text));
drop policy if exists "Public read email attachments" on storage.objects;
create policy "Public read email attachments" on storage.objects as permissive for select to public
  using ((bucket_id = 'email-attachments'::text));
drop policy if exists "Students can upload to their application folder" on storage.objects;
create policy "Students can upload to their application folder" on storage.objects as permissive for insert to anon, authenticated
  with check (((bucket_id = 'application-documents'::text) AND ((storage.foldername(name))[1] = 'documents'::text)));
drop policy if exists "Users can delete their own files" on storage.objects;
create policy "Users can delete their own files" on storage.objects as permissive for delete to public
  using ((bucket_id = 'application-documents'::text));
drop policy if exists "Users can update their own files" on storage.objects;
create policy "Users can update their own files" on storage.objects as permissive for update to public
  using ((bucket_id = 'application-documents'::text))
  with check ((bucket_id = 'application-documents'::text));

commit;
