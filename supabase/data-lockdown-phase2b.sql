-- Phase 2B: applicant and student records, certificates (see DATA-LOCKDOWN-SETUP.md). Idempotent.
-- Signed-in admins, students, teachers and the test viewer reach applications/students through the admin-data gateway (service role).
-- With only the public key (the application form and its follow-up links):
--   applications  insert the form; read public-safe columns only; change only form fields; never delete.
--                 A self-submitted record is always SUBMITTED and has no campus e-mail; a saved credentials screenshot cannot be replaced.
--   students      read public-safe columns; change name / date of birth / profile metadata (enrollment form); never create or delete.
--   certificates  read only (verification); issuing and changing go through the gateway (admins).
-- Rollback: supabase/data-lockdown-phase2b-rollback.sql

begin;

-- ── applications ──────────────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists "Enable delete access for all users" on public.applications;
drop policy if exists "Admin: Authenticated users can delete applications" on public.applications;
drop policy if exists "Admin: Authenticated users can update applications" on public.applications;
drop policy if exists "Admin: Authenticated users can read applications" on public.applications;

revoke all on public.applications from anon, authenticated;
grant select (id, reference_number, control_number, document_id, verification_hash, barcode, username, applicant_name, email, phone,
  institutional_email, program, start_term, submission_date, payload, status, status_message, status_history, status_updated_at,
  rfe_documents_requested, uploaded_documents, card_number, date_of_birth, applicant_name_armenian, active_student_semester,
  active_student_response) on public.applications to anon, authenticated;
grant insert (reference_number, control_number, document_id, verification_hash, barcode, hash, username, password_hash, plain_password,
  applicant_name, applicant_name_armenian, email, phone, program, start_term, submission_date, payload, status, date_of_birth)
  on public.applications to anon, authenticated;
grant update (credentials_screenshot, applicant_name, applicant_name_armenian, date_of_birth, payload, uploaded_documents, active_student_response)
  on public.applications to anon, authenticated;

create or replace function public.applications_public_guard() returns trigger
language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      -- Only the Registrar decides status and campus e-mail
      new.status := 'SUBMITTED';
      new.institutional_email := null;
      new.admin_notes := null;
      new.card_number := null;
    elsif old.credentials_screenshot is not null and new.credentials_screenshot is distinct from old.credentials_screenshot then
      raise exception 'The credentials screenshot has already been saved' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_public_guard on public.applications;
create trigger applications_public_guard before insert or update on public.applications
  for each row execute function public.applications_public_guard();

-- ── students ──────────────────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists "Enable delete access for all users" on public.students;
drop policy if exists "Enable insert access for all users" on public.students;
revoke all on public.students from anon, authenticated;
grant select (id, student_id, full_name, email, program, start_term, status, application_id, metadata, "group", group_name,
  enrollment_status, date_of_birth, created_at, updated_at) on public.students to anon, authenticated;
grant update (full_name, date_of_birth, metadata, updated_at) on public.students to anon, authenticated;

-- ── certificates: verification reads only ─────────────────────────────────────────────────────────────────────────────
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'certificates' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') loop
    execute format('drop policy %I on public.certificates', p.policyname);
  end loop;
end $$;
revoke insert, update, delete, truncate on public.certificates from anon, authenticated;

-- ── views: never written through ──────────────────────────────────────────────────────────────────────────────────────
revoke insert, update, delete, truncate on public.application_light, public.course_offering_roster, public.course_offerings_overview,
  public.course_group_teacher_view, public.portal_alerts_summary from anon, authenticated;

commit;
