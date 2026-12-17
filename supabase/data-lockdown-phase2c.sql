-- Phase 2C: personal data and documents are no longer readable with the public key (see DATA-LOCKDOWN-SETUP.md). Idempotent.
-- Apply after the site and the Edge Functions (portal-auth, admin-data) of the same change are live.
--   applications / students       the public key can only submit a new application (admission form). Reading and changing go
--                                 through the admin-data gateway: admins, signed-in students (own record), and applicants holding a
--                                 session from portal-auth (sign-in, or control number + date of birth, or an e-mailed link).
--   application_light             not readable with the public key.
--   enrollment_questionnaires     gateway only (admins; the applicant/student for their own application).
--   student_form_submissions      the public key may still file a form; reading/changing/deleting through the gateway.
--   user_activity_log             new lines only through the gateway (which records who wrote them).
--   storage                       application-documents, student-documents, email-attachments are private: uploads only with the
--                                 public key; files are opened with signed links from the gateway; listing, reading, replacing and
--                                 deleting with the public key are switched off.
-- Rollback: supabase/data-lockdown-phase2c-rollback.sql

begin;

-- ── applications: insert only (the id may be chosen by the page) ──────────────────────────────────────────────────────
revoke all on public.applications from anon, authenticated;
grant insert (id, reference_number, control_number, document_id, verification_hash, barcode, hash, username, password_hash, plain_password,
  applicant_name, applicant_name_armenian, email, phone, program, start_term, submission_date, payload, status, date_of_birth)
  on public.applications to anon, authenticated;

-- ── students: nothing with the public key ─────────────────────────────────────────────────────────────────────────────
revoke all on public.students from anon, authenticated;

-- ── views ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke all on public.application_light from anon, authenticated;

-- ── enrollment questionnaires: gateway only ───────────────────────────────────────────────────────────────────────────
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'enrollment_questionnaires'
    and (roles && array['anon', 'authenticated', 'public']::name[]) loop
    execute format('drop policy %I on public.enrollment_questionnaires', p.policyname);
  end loop;
end $$;
revoke all on public.enrollment_questionnaires from anon, authenticated;

-- ── student forms: filing a form stays public, the rest goes through the gateway ──────────────────────────────────────
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'student_form_submissions'
    and (roles && array['anon', 'authenticated', 'public']::name[]) and policyname <> 'Public can file student forms' loop
    execute format('drop policy %I on public.student_form_submissions', p.policyname);
  end loop;
end $$;
revoke all on public.student_form_submissions from anon, authenticated;
grant insert on public.student_form_submissions to anon, authenticated;
drop policy if exists "Public can file student forms" on public.student_form_submissions;
create policy "Public can file student forms" on public.student_form_submissions for insert to anon, authenticated
  with check (coalesce(status, 'submitted') in ('submitted', 'pending') and admin_notes is null and reviewed_by is null and reviewed_at is null);

-- ── activity log: written by the gateway only ─────────────────────────────────────────────────────────────────────────
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'user_activity_log'
    and (roles && array['anon', 'authenticated', 'public']::name[]) loop
    execute format('drop policy %I on public.user_activity_log', p.policyname);
  end loop;
end $$;
revoke all on public.user_activity_log from anon, authenticated;

-- ── storage: private document buckets, uploads only ───────────────────────────────────────────────────────────────────
update storage.buckets set public = false where id in ('application-documents', 'student-documents', 'email-attachments');
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and (roles && array['anon', 'authenticated', 'public']::name[])
    and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(application-documents|student-documents|email-attachments)' loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;
create policy "Upload application documents" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'application-documents');
create policy "Upload student form documents" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'student-documents');

commit;
