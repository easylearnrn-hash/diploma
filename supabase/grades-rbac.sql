-- Grades: role-based access + audit log (see GRADES-RBAC-SETUP.md)
--
-- Apply AFTER the admin-data gateway is deployed and the pages that route grade tables through it are live (~15 min cache):
--   supabase db query --linked -f supabase/grades-rbac.sql
-- Roll back with supabase/grades-rbac-rollback.sql (the audit log and its history are kept).
--
-- 1. grade_audit_log  — every insert / update / delete of public.student_grades, written by a trigger (append-only)
-- 2. grade tables     — no access with the public key; admins, teachers and students reach them through admin-data
-- 3. assignments      — courses (instructor), course_enrollments and student_groups (who is enrolled) and teacher accounts:
--                       readable as before, changes only through the admin gateway
-- 4. courses          — a course cannot exist without an instructor (teacher_id)

begin;

-- ── 1. Audit log ───────────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.grade_audit_log (
  id              bigint generated always as identity primary key,
  changed_at      timestamptz not null default now(),
  action          text not null check (action in ('insert', 'update', 'delete')),
  grade_id        uuid,
  student_id      uuid,
  course_code     text,
  term            text,
  previous_grade  text,
  new_grade       text,
  previous_points numeric,
  new_points      numeric,
  previous        jsonb,
  updated         jsonb,
  actor_role      text not null,
  actor_id        text,
  actor_name      text,
  actor_email     text,
  source          text not null default 'database'
);
create index if not exists grade_audit_log_student_course_idx on public.grade_audit_log (student_id, course_code, changed_at desc);
create index if not exists grade_audit_log_course_idx on public.grade_audit_log (course_code, changed_at desc);
create index if not exists grade_audit_log_changed_idx on public.grade_audit_log (changed_at desc);
alter table public.grade_audit_log enable row level security;
revoke all on public.grade_audit_log from anon, authenticated;

-- Append-only: history cannot be edited or removed, not even with the service role
create or replace function public.grade_audit_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'grade_audit_log is append-only' using errcode = '42501';
end $$;
drop trigger if exists grade_audit_append_only on public.grade_audit_log;
create trigger grade_audit_append_only before update or delete on public.grade_audit_log
  for each row execute function public.grade_audit_append_only();
drop trigger if exists grade_audit_no_truncate on public.grade_audit_log;
create trigger grade_audit_no_truncate before truncate on public.grade_audit_log
  for each statement execute function public.grade_audit_append_only();

-- Who made the change: the admin-data gateway sends x-acnhs-actor (base64 JSON {role,id,name,email}) with every grade write.
-- Browsers cannot set it (the gateway forwards a fixed list of headers and the public key has no access to the table), so a row
-- without it was changed directly in the database (SQL editor, migrations, the service role).
create or replace function public.grade_audit_capture() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  hdr   jsonb;
  actor jsonb;
  o     jsonb;
  n     jsonb;
  rec_id uuid;
  rec_student uuid;
  rec_course text;
  rec_term text;
begin
  begin
    hdr := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then hdr := null;
  end;
  begin
    actor := convert_from(decode(hdr ->> 'x-acnhs-actor', 'base64'), 'UTF8')::jsonb;
  exception when others then actor := null;
  end;

  if tg_op <> 'INSERT' then
    o := jsonb_build_object('letter', coalesce(nullif(old.letter_grade, ''), old.grade), 'grade', old.grade, 'letter_grade', old.letter_grade,
      'grade_points', old.grade_points, 'credits', old.credits, 'term', old.term, 'academic_year', old.academic_year,
      'course_name', old.course_name, 'grade_items', old.grade_items, 'student_id', old.student_id, 'course_code', old.course_code);
  end if;
  if tg_op <> 'DELETE' then
    n := jsonb_build_object('letter', coalesce(nullif(new.letter_grade, ''), new.grade), 'grade', new.grade, 'letter_grade', new.letter_grade,
      'grade_points', new.grade_points, 'credits', new.credits, 'term', new.term, 'academic_year', new.academic_year,
      'course_name', new.course_name, 'grade_items', new.grade_items, 'student_id', new.student_id, 'course_code', new.course_code);
  end if;
  -- Saving the same values again (only updated_at changes) is not a modification
  if tg_op = 'UPDATE' and o = n then
    return new;
  end if;

  if tg_op = 'DELETE' then
    rec_id := old.id; rec_student := old.student_id; rec_course := old.course_code; rec_term := old.term;
  else
    rec_id := new.id; rec_student := new.student_id; rec_course := new.course_code; rec_term := new.term;
  end if;

  insert into public.grade_audit_log (action, grade_id, student_id, course_code, term, previous_grade, new_grade, previous_points, new_points,
    previous, updated, actor_role, actor_id, actor_name, actor_email, source)
  values (lower(tg_op), rec_id, rec_student, rec_course, rec_term, o ->> 'letter', n ->> 'letter',
    (o ->> 'grade_points')::numeric, (n ->> 'grade_points')::numeric, o, n,
    coalesce(nullif(actor ->> 'role', ''), 'database'), coalesce(actor ->> 'id', current_user), actor ->> 'name', actor ->> 'email',
    case when actor is null then 'database' else 'gateway' end);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.grade_audit_capture() from public, anon, authenticated;

drop trigger if exists grade_audit_capture on public.student_grades;
create trigger grade_audit_capture after insert or update or delete on public.student_grades
  for each row execute function public.grade_audit_capture();

-- ── 1b. Cumulative GPA kept by the database ────────────────────────────────────────────────────────────────────────────
-- A teacher only sees their own courses, so the browser cannot compute a student's cumulative GPA any more. The database keeps
-- students.metadata (cumulative_gpa, credits_earned, total_credits) current after every grade or transfer change, with the rule
-- the transcripts and portal-auth use: a course counts unless its letter (letter_grade, else grade) is blank / IP / IN PROGRESS;
-- approved transfer credit always counts.
create or replace function public.recompute_student_gpa(p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  cr numeric;
  q  numeric;
begin
  if p_student is null then return; end if;
  select coalesce(sum(c), 0), coalesce(sum(c * p), 0) into cr, q from (
    select g.credits::numeric c, coalesce(g.grade_points, 0)::numeric p
      from public.student_grades g
     where g.student_id = p_student
       and upper(trim(coalesce(nullif(g.letter_grade, ''), g.grade, ''))) not in ('', 'IP', 'IN PROGRESS')
    union all
    select coalesce(t.credits, 0)::numeric, coalesce(t.grade_points, 0)::numeric
      from public.transfer_credits t join public.students s on s.student_id = t.student_id
     where s.id = p_student and t.status = 'approved'
  ) x;
  update public.students
     set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
           'cumulative_gpa', case when cr > 0 then round(q / cr, 2) else 0 end,
           'credits_earned', cr, 'total_credits', cr)
   where id = p_student;
end $$;
revoke all on function public.recompute_student_gpa(uuid) from public, anon, authenticated;

create or replace function public.grades_recompute_gpa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'student_grades' then
    if tg_op <> 'INSERT' then perform public.recompute_student_gpa(old.student_id); end if;
    if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.student_id is distinct from old.student_id) then perform public.recompute_student_gpa(new.student_id); end if;
  else
    if tg_op <> 'INSERT' then perform public.recompute_student_gpa(s.id) from public.students s where s.student_id = old.student_id; end if;
    if tg_op <> 'DELETE' then perform public.recompute_student_gpa(s.id) from public.students s where s.student_id = new.student_id; end if;
  end if;
  return null;
end $$;
revoke all on function public.grades_recompute_gpa() from public, anon, authenticated;
drop trigger if exists student_grades_recompute_gpa on public.student_grades;
create trigger student_grades_recompute_gpa after insert or update or delete on public.student_grades
  for each row execute function public.grades_recompute_gpa();
drop trigger if exists transfer_credits_recompute_gpa on public.transfer_credits;
create trigger transfer_credits_recompute_gpa after insert or update or delete on public.transfer_credits
  for each row execute function public.grades_recompute_gpa();

-- ── 2. Grade tables: closed to the public key ──────────────────────────────────────────────────────────────────────────
drop policy if exists "Allow anon to read grades" on public.student_grades;
drop policy if exists "Allow anon to insert grades" on public.student_grades;
drop policy if exists "Allow anon to update grades" on public.student_grades;
drop policy if exists "Allow anon to delete grades" on public.student_grades;
drop policy if exists "sgi anon select" on public.student_grade_items;
drop policy if exists "sgi anon insert" on public.student_grade_items;
drop policy if exists "sgi anon update" on public.student_grade_items;
drop policy if exists "sgi anon delete" on public.student_grade_items;
drop policy if exists "Allow anonymous to read transfer credits" on public.transfer_credits;
drop policy if exists "Allow anonymous to insert transfer credits" on public.transfer_credits;
drop policy if exists "Allow anonymous to update transfer credits" on public.transfer_credits;
drop policy if exists "Allow anonymous to delete transfer credits" on public.transfer_credits;
alter table public.student_grades enable row level security;
alter table public.student_grade_items enable row level security;
alter table public.transfer_credits enable row level security;
revoke all on public.student_grades, public.student_grade_items, public.transfer_credits from anon, authenticated;
revoke all on public.v_student_course_grades from anon, authenticated;

-- ── 3. Who teaches what, who is enrolled, teacher accounts: changes by admins only ──────────────────────────────────────
revoke insert, update, delete, truncate on public.courses, public.course_enrollments, public.student_groups from anon, authenticated;

-- Teacher accounts: the password hash is no longer readable or writable with the public key (it could be overwritten to sign in
-- as any teacher). The teacher sign-in may still record last_login.
revoke all on public.teachers from anon, authenticated;
grant select (id, full_name, email, username, active, created_at, updated_at, created_by, last_login, subjects) on public.teachers to anon, authenticated;
grant update (last_login) on public.teachers to anon;

-- ── 4. Every course has an instructor ──────────────────────────────────────────────────────────────────────────────────
-- An AFTER trigger sees the final row, so an upsert that leaves teacher_id out keeps the existing instructor, and removing a
-- teacher who still has courses (teacher_id set to null by the foreign key) is refused until the courses are reassigned.
create or replace function public.course_requires_instructor() returns trigger
language plpgsql as $$
begin
  if new.teacher_id is null then
    raise exception 'Course % (%) must be assigned to an instructor', new.code, new.semester
      using errcode = '23514', hint = 'Choose the instructor for the course. To remove a teacher, first assign their courses to another instructor.';
  end if;
  return new;
end $$;
drop trigger if exists course_requires_instructor on public.courses;
create trigger course_requires_instructor after insert or update on public.courses
  for each row execute function public.course_requires_instructor();

commit;
