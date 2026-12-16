-- Academic structure: Students → Groups → Semesters → Course catalog + Instructors → Course offerings → Grades & GPA
-- (see ACADEMIC-STRUCTURE.md). Idempotent; keeps every existing record.
--
--   supabase db query --linked -f supabase/academic-structure.sql
--
--  academic_semesters   one per calendar term; code 2026-FA (generated); planned / active / closed (closed = frozen)
--  student_groups       + code GRP-2026-001 (generated, permanent) + semester_id; members must be enrolled students
--  courses              the permanent catalog: unique, permanent code; name fixed once offered or graded
--  course_offerings     course + semester + group + instructor (the only place an instructor is assigned)
--  course_offering_roster        eligible students of every offering (derived from the group, never typed twice)
--  course_offerings_overview     every offering with names and its student count
--  student_grades       + offering_id, semester_id, group_id, instructor_id; an offering grade takes course, credits, term and
--                       academic year from the offering, and its student must be on the offering's roster

begin;

-- Skips the audit log while existing grades are linked to their new offerings (the grades themselves do not change)
set local acnhs.migration = 'on';

-- ── Shared helpers ────────────────────────────────────────────────────────────────────────────────────────────────────
-- The signed-in person the admin-data gateway passes with a change (base64 JSON {role,id,name,email}); null = direct database access
create or replace function public.acnhs_actor() returns jsonb
language plpgsql stable as $$
declare hdr jsonb;
begin
  begin
    hdr := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then return null;
  end;
  begin
    return convert_from(decode(hdr ->> 'x-acnhs-actor', 'base64'), 'UTF8')::jsonb;
  exception when others then return null;
  end;
end $$;

-- Officially enrolled = an active (or enrolled) student record
create or replace function public.is_enrolled_student(p_student uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from public.students s
     where s.id = p_student
       and coalesce(s.status, 'active') in ('active', 'enrolled')
       and coalesce(s.enrollment_status, 'active') in ('active', 'enrolled'))
$$;

-- ── 1. Students: unique, generated, permanent student ID ──────────────────────────────────────────────────────────────
create or replace function public.students_student_id_guard() returns trigger
language plpgsql as $$
declare candidate text;
begin
  if tg_op = 'UPDATE' then
    if new.student_id is distinct from old.student_id then
      raise exception 'The student ID % is permanent', old.student_id using errcode = '23514';
    end if;
    return new;
  end if;
  if new.student_id is null or btrim(new.student_id) = '' then
    loop
      candidate := 'ACNHS-' || (1000000 + floor(random() * 9000000))::int::text;
      exit when not exists (select 1 from public.students where student_id = candidate);
    end loop;
    new.student_id := candidate;
  end if;
  return new;
end $$;
drop trigger if exists students_student_id_guard on public.students;
create trigger students_student_id_guard before insert or update of student_id on public.students
  for each row execute function public.students_student_id_guard();

-- ── 2. Academic semesters ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.academic_semesters (
  id            uuid primary key default gen_random_uuid(),
  season        text not null check (season in ('Winter', 'Spring', 'Summer', 'Fall')),
  year          integer not null check (year between 2000 and 2100),
  code          text generated always as (year::text || '-' || case season when 'Winter' then 'WI' when 'Spring' then 'SP' when 'Summer' then 'SU' else 'FA' end) stored,
  name          text generated always as (season || ' ' || year::text) stored,
  academic_year text generated always as (case when season = 'Fall' then year::text || '-' || (year + 1)::text else (year - 1)::text || '-' || year::text end) stored,
  sort_key      integer generated always as (year * 10 + case season when 'Winter' then 0 when 'Spring' then 1 when 'Summer' then 2 else 3 end) stored,
  starts_on     date,
  ends_on       date,
  status        text not null default 'planned' check (status in ('planned', 'active', 'closed')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    text,
  constraint academic_semesters_code_key unique (code),
  constraint academic_semesters_term_key unique (season, year),
  constraint academic_semesters_dates check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

-- The terms that already have grades are history (closed); Fall 2026 is the current term
insert into public.academic_semesters (season, year, status, created_by)
select case lower(m[1]) when 'autumn' then 'Fall' else initcap(m[1]) end, m[2]::int, 'closed', 'migration'
  from (select distinct regexp_match(term, '(winter|spring|summer|fall|autumn)\D*(\d{4})', 'i') m from public.student_grades where term is not null) x
 where m is not null and not (lower(m[1]) = 'fall' and m[2] = '2026')
on conflict (season, year) do nothing;
insert into public.academic_semesters (season, year, status, created_by) values ('Fall', 2026, 'active', 'migration')
on conflict (season, year) do nothing;

create or replace function public.academic_semesters_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists academic_semesters_touch on public.academic_semesters;
create trigger academic_semesters_touch before update on public.academic_semesters
  for each row execute function public.academic_semesters_touch();

-- A semester that has groups or offerings cannot be deleted (history)
create or replace function public.semester_status(p_semester uuid) returns text
language sql stable as $$ select status from public.academic_semesters where id = p_semester $$;

-- ── 3. Academic groups ────────────────────────────────────────────────────────────────────────────────────────────────
create sequence if not exists public.student_group_code_seq;
create or replace function public.next_group_code(p_year integer default null) returns text
language sql volatile as $$
  select 'GRP-' || coalesce(p_year, extract(year from now())::int)::text || '-' || lpad(nextval('public.student_group_code_seq')::text, 3, '0')
$$;

alter table public.student_groups add column if not exists code text;
alter table public.student_groups add column if not exists semester_id uuid references public.academic_semesters(id) on delete restrict;
comment on column public.student_groups.semester is 'Program level of the group (e.g. Semester 1 of the BSN programme). The academic term is semester_id.';

update public.student_groups g set code = public.next_group_code(extract(year from coalesce(g.created_at, now()))::int)
 where g.code is null;
alter table public.student_groups alter column code set default public.next_group_code();
alter table public.student_groups alter column code set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'student_groups_code_key') then
    alter table public.student_groups add constraint student_groups_code_key unique (code);
  end if;
end $$;
update public.student_groups set semester_id = (select id from public.academic_semesters where season = 'Fall' and year = 2026)
 where semester_id is null;
create index if not exists student_groups_semester_idx on public.student_groups (semester_id);

create or replace function public.student_groups_guard() returns trigger
language plpgsql as $$
declare
  sem_status text;
  bad text;
begin
  if tg_op = 'DELETE' then
    if public.semester_status(old.semester_id) = 'closed' then
      raise exception 'Group % belongs to a closed semester and is kept as history', old.code using errcode = '23514';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and new.code is distinct from old.code then
    raise exception 'The group code % is permanent', old.code using errcode = '23514';
  end if;
  if new.semester_id is null and tg_op = 'UPDATE' then new.semester_id := old.semester_id; end if;
  if new.semester_id is null then
    select id into new.semester_id from public.academic_semesters where status = 'active' order by sort_key desc limit 1;
  end if;
  if new.semester_id is null then
    raise exception 'Assign the group % to an academic semester', new.name using errcode = '23514';
  end if;

  -- Members: each student once, only existing records
  new.student_ids := array(
    select distinct x from unnest(coalesce(new.student_ids, '{}'::text[])) x
     where x is not null and exists (select 1 from public.students s where s.id::text = x));

  sem_status := public.semester_status(new.semester_id);
  if tg_op = 'INSERT' and sem_status = 'closed' then
    raise exception 'Groups cannot be created in a closed semester' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if public.semester_status(old.semester_id) = 'closed'
       and (new.student_ids is distinct from old.student_ids or new.semester_id is distinct from old.semester_id or new.name is distinct from old.name) then
      raise exception 'Group % belongs to a closed semester and is kept as history', old.code using errcode = '23514';
    end if;
    if new.semester_id is distinct from old.semester_id and exists (select 1 from public.course_offerings o where o.group_id = old.id) then
      raise exception 'Group % already has course offerings in its semester. Create a new group for the next semester.', old.code using errcode = '23514';
    end if;
  end if;

  -- Only officially enrolled students can be added
  select string_agg(coalesce(s.full_name, x), ', ') into bad
    from unnest(new.student_ids) x left join public.students s on s.id::text = x
   where (tg_op = 'INSERT' or not (x = any(coalesce(old.student_ids, '{}'::text[])))) and not public.is_enrolled_student(x::uuid);
  if bad is not null then
    raise exception 'Only enrolled students can be assigned to a group (not enrolled: %)', bad using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- students.group (the label other pages show) follows the group a student belongs to in the most recent semester
create or replace function public.sync_student_group_label(p_student text) returns void
language plpgsql security definer set search_path = public as $$
declare label text;
begin
  select g.name into label
    from public.student_groups g left join public.academic_semesters s on s.id = g.semester_id
   where p_student = any(g.student_ids)
   order by s.sort_key desc nulls last, g.created_at desc
   limit 1;
  update public.students set "group" = label where id::text = p_student and "group" is distinct from label;
end $$;

create or replace function public.student_groups_sync_labels() returns trigger
language plpgsql security definer set search_path = public as $$
declare x text;
begin
  for x in
    select distinct v from unnest(coalesce(case when tg_op <> 'INSERT' then old.student_ids end, '{}'::text[])
                               || coalesce(case when tg_op <> 'DELETE' then new.student_ids end, '{}'::text[])) v
  loop
    perform public.sync_student_group_label(x);
  end loop;
  return null;
end $$;

-- course_offerings must exist before the group guard refers to it; created below, triggers attached after

-- ── 4. Course catalog (permanent) ─────────────────────────────────────────────────────────────────────────────────────
alter table public.courses drop constraint if exists courses_code_semester_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'courses_code_key') then
    alter table public.courses add constraint courses_code_key unique (code);
  end if;
end $$;
drop trigger if exists course_requires_instructor on public.courses;
drop function if exists public.course_requires_instructor();
comment on column public.courses.semester is 'Program level the course is normally taken in (e.g. Semester 1); the academic term is on the course offering.';
comment on column public.courses.teacher_id is 'Superseded: instructors are assigned per course offering (course_offerings.instructor_id).';

-- Every graded course is in the catalog: historical courses are added as archived records
insert into public.courses (code, name, semester, credits, course_type, status, description, created_by)
select g.course_code, max(g.course_name), 'Archived', greatest(1, coalesce(max(g.credits), 3)), 'theory', 'archived',
       'Added from historical grade records', 'migration'
  from public.student_grades g
 where g.course_code is not null and not exists (select 1 from public.courses c where c.code = g.course_code)
 group by g.course_code;
insert into public.courses (code, name, semester, credits, course_type, status, description, created_by)
select i.course_code, i.course_code, 'Archived', 3, 'theory', 'archived', 'Added from historical grade item records', 'migration'
  from (select distinct course_code from public.student_grade_items where course_code is not null) i
 where not exists (select 1 from public.courses c where c.code = i.course_code);

-- ── 5. Course offerings ───────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.course_offerings (
  id            uuid primary key default gen_random_uuid(),
  code          text,
  course_id     uuid not null references public.courses(id) on delete restrict,
  semester_id   uuid not null references public.academic_semesters(id) on delete restrict,
  group_id      text not null references public.student_groups(id) on delete restrict,
  instructor_id uuid not null references public.teachers(id) on delete restrict,
  status        text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    text,
  constraint course_offerings_unique unique (course_id, semester_id, group_id),
  constraint course_offerings_code_key unique (code)
);
create index if not exists course_offerings_instructor_idx on public.course_offerings (instructor_id);
create index if not exists course_offerings_semester_idx on public.course_offerings (semester_id);
create index if not exists course_offerings_group_idx on public.course_offerings (group_id);

create table if not exists public.course_offering_history (
  id          bigint generated always as identity primary key,
  changed_at  timestamptz not null default now(),
  offering_id uuid,
  action      text not null,
  previous    jsonb,
  updated     jsonb,
  actor_role  text not null,
  actor_id    text,
  actor_name  text,
  actor_email text
);
create index if not exists course_offering_history_offering_idx on public.course_offering_history (offering_id, changed_at desc);

create or replace function public.course_offerings_guard() returns trigger
language plpgsql as $$
declare
  grp_sem uuid;
  c_code text;
  c_status text;
  g_code text;
  s_code text;
begin
  if tg_op = 'DELETE' then
    if public.semester_status(old.semester_id) = 'closed' then
      raise exception 'Offerings of a closed semester are kept as history' using errcode = '23514';
    end if;
    if exists (select 1 from public.student_grades g where g.offering_id = old.id) then
      raise exception 'Offering % has grades. Mark it completed or cancelled instead of deleting it.', old.code using errcode = '23514';
    end if;
    return old;
  end if;

  select semester_id, code into grp_sem, g_code from public.student_groups where id = new.group_id;
  if grp_sem is distinct from new.semester_id then
    raise exception 'Group % belongs to another semester', coalesce(g_code, new.group_id) using errcode = '23514';
  end if;
  select code, status into c_code, c_status from public.courses where id = new.course_id;
  if not exists (select 1 from public.teachers t where t.id = new.instructor_id and t.active)
     and (tg_op = 'INSERT' or new.instructor_id is distinct from old.instructor_id) then
    raise exception 'The instructor must be an active teacher' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if public.semester_status(new.semester_id) = 'closed' then
      raise exception 'Offerings cannot be added to a closed semester' using errcode = '23514';
    end if;
    if c_status = 'archived' and coalesce(new.created_by, '') <> 'migration' then
      raise exception 'Course % is archived' , c_code using errcode = '23514';
    end if;
  else
    if public.semester_status(old.semester_id) = 'closed' then
      raise exception 'Offerings of a closed semester are kept as history' using errcode = '23514';
    end if;
    if (new.course_id, new.semester_id, new.group_id) is distinct from (old.course_id, old.semester_id, old.group_id)
       and exists (select 1 from public.student_grades g where g.offering_id = old.id) then
      raise exception 'Offering % has grades and cannot be moved. Create a new offering instead.', old.code using errcode = '23514';
    end if;
    new.updated_at := now();
  end if;
  select code into s_code from public.academic_semesters where id = new.semester_id;
  new.code := s_code || '-' || regexp_replace(upper(c_code), '[^A-Z0-9]', '', 'g') || '-' || g_code;
  return new;
end $$;
drop trigger if exists course_offerings_guard on public.course_offerings;
create trigger course_offerings_guard before insert or update or delete on public.course_offerings
  for each row execute function public.course_offerings_guard();

create or replace function public.course_offerings_history() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor jsonb := public.acnhs_actor();
begin
  insert into public.course_offering_history (offering_id, action, previous, updated, actor_role, actor_id, actor_name, actor_email)
  values (coalesce(new.id, old.id), lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end,
          coalesce(nullif(actor ->> 'role', ''), 'database'), coalesce(actor ->> 'id', current_user), actor ->> 'name', actor ->> 'email');
  return null;
end $$;
drop trigger if exists course_offerings_history on public.course_offerings;
create trigger course_offerings_history after insert or update or delete on public.course_offerings
  for each row execute function public.course_offerings_history();

-- Group triggers (they refer to course_offerings)
drop trigger if exists student_groups_guard on public.student_groups;
create trigger student_groups_guard before insert or update or delete on public.student_groups
  for each row execute function public.student_groups_guard();
drop trigger if exists student_groups_sync_labels on public.student_groups;
create trigger student_groups_sync_labels after insert or update or delete on public.student_groups
  for each row execute function public.student_groups_sync_labels();

-- Clean the existing groups through the guard (drops members whose student record no longer exists)
update public.student_groups set student_ids = student_ids;

-- Fix teacher ↔ group links that stored the group name instead of its id
update public.teacher_group_assignments a set group_id = g.id
  from public.student_groups g where a.group_id = g.name and a.group_id <> g.id;

-- The existing course ↔ group enrolments become Fall 2026 offerings, taught by the course's current instructor
insert into public.course_offerings (course_id, semester_id, group_id, instructor_id, created_by)
select c.id, g.semester_id, g.id, c.teacher_id, 'migration'
  from public.course_enrollments e
  join public.courses c on c.code = e.course_code
  cross join lateral unnest(coalesce(e.enrolled_group_ids, '{}'::text[])) gid
  join public.student_groups g on g.id = gid
 where c.teacher_id is not null
on conflict (course_id, semester_id, group_id) do nothing;
comment on table public.course_enrollments is 'Superseded by course_offerings (kept read-only as history).';

-- ── 6. Rosters ───────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace view public.course_offerings_overview as
select o.id as offering_id, o.code as offering_code, o.status as offering_status, o.created_at,
       c.id as course_id, c.code as course_code, c.name as course_name, c.credits, c.course_type, c.grade_items,
       s.id as semester_id, s.code as semester_code, s.name as semester_name, s.academic_year, s.status as semester_status, s.sort_key as semester_sort,
       g.id as group_id, g.code as group_code, g.name as group_name, g.semester as program_level,
       t.id as instructor_id, t.full_name as instructor_name, t.email as instructor_email,
       (select count(*) from unnest(g.student_ids) m join public.students st on st.id::text = m) as student_count
  from public.course_offerings o
  join public.courses c on c.id = o.course_id
  join public.academic_semesters s on s.id = o.semester_id
  join public.student_groups g on g.id = o.group_id
  join public.teachers t on t.id = o.instructor_id;

create or replace view public.course_offering_roster as
select o.id as offering_id, o.code as offering_code, c.code as course_code, o.semester_id, o.group_id, o.instructor_id,
       st.id as student_id, st.student_id as student_code, st.full_name as student_name,
       public.is_enrolled_student(st.id) as enrolled
  from public.course_offerings o
  join public.courses c on c.id = o.course_id
  join public.student_groups g on g.id = o.group_id
  cross join lateral unnest(g.student_ids) m
  join public.students st on st.id::text = m
 where o.status <> 'cancelled';
-- Enrollment is checked when a student joins a group; a student who later graduates or withdraws stays on the roster, so the
-- offering's grades (and a W) remain reachable.

-- ── 7. Grades linked to the offering ──────────────────────────────────────────────────────────────────────────────────
alter table public.student_grades add column if not exists offering_id uuid references public.course_offerings(id) on delete restrict;
alter table public.student_grades add column if not exists semester_id uuid references public.academic_semesters(id) on delete restrict;
alter table public.student_grades add column if not exists group_id text references public.student_groups(id) on delete restrict;
alter table public.student_grades add column if not exists instructor_id uuid references public.teachers(id) on delete restrict;
-- A full constraint (not a partial index) so upserts can name it in ON CONFLICT; legacy rows without an offering are NULL and never collide
drop index if exists public.student_grades_offering_student_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'student_grades_offering_student_key') then
    alter table public.student_grades add constraint student_grades_offering_student_key unique (offering_id, student_id);
  end if;
end $$;
create index if not exists student_grades_semester_idx on public.student_grades (semester_id);

create or replace function public.student_grades_link() returns trigger
language plpgsql as $$
declare
  o record;
  actor jsonb := public.acnhs_actor();
  m text[];
begin
  if tg_op = 'DELETE' then
    if coalesce(actor ->> 'role', '') = 'teacher' and public.semester_status(old.semester_id) = 'closed' then
      raise exception 'Grades of a closed semester can only be corrected by the Registrar' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.offering_id is not null then
    select oo.semester_id, oo.group_id, oo.instructor_id, c.code, c.name, c.credits, s.name as sname, s.academic_year, s.status as sstatus
      into o
      from public.course_offerings oo join public.courses c on c.id = oo.course_id join public.academic_semesters s on s.id = oo.semester_id
     where oo.id = new.offering_id;
    if not found then
      raise exception 'Unknown course offering' using errcode = '23503';
    end if;
    if tg_op = 'INSERT' or new.offering_id is distinct from old.offering_id or new.student_id is distinct from old.student_id then
      if not exists (select 1 from public.course_offering_roster r where r.offering_id = new.offering_id and r.student_id = new.student_id) then
        raise exception 'The student is not on the roster of this course offering' using errcode = '23514';
      end if;
    end if;
    -- Course, credits, term and academic year come from the offering: never entered twice
    new.course_code := o.code;
    new.course_name := o.name;
    -- Credits are a snapshot taken when the grade is created: a later catalog change does not rewrite old grades
    if tg_op = 'INSERT' or new.offering_id is distinct from old.offering_id or old.credits is null then
      new.credits := o.credits;
    else
      new.credits := old.credits;
    end if;
    new.term := o.sname;
    new.academic_year := o.academic_year;
    new.semester_id := o.semester_id;
    new.group_id := o.group_id;
    new.instructor_id := o.instructor_id;
  elsif new.term is not null and (new.semester_id is null or (tg_op = 'UPDATE' and new.term is distinct from old.term)) then
    m := regexp_match(new.term, '(winter|spring|summer|fall|autumn)\D*(\d{4})', 'i');
    if m is not null then
      select id into new.semester_id from public.academic_semesters
       where season = case lower(m[1]) when 'autumn' then 'Fall' else initcap(m[1]) end and year = m[2]::int;
    end if;
  end if;

  if coalesce(actor ->> 'role', '') = 'teacher'
     and (public.semester_status(new.semester_id) = 'closed' or (tg_op = 'UPDATE' and public.semester_status(old.semester_id) = 'closed')) then
    raise exception 'Grades of a closed semester can only be corrected by the Registrar' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists student_grades_link on public.student_grades;
create trigger student_grades_link before insert or update or delete on public.student_grades
  for each row execute function public.student_grades_link();

-- Link the existing grades: to the offering they belong to (same course, term and group), otherwise to their term
update public.student_grades g set offering_id = o.id
  from public.course_offerings o
  join public.courses c on c.id = o.course_id
  join public.academic_semesters s on s.id = o.semester_id
  join public.student_groups gr on gr.id = o.group_id
 where g.offering_id is null and g.course_code = c.code and g.term = s.name and g.student_id::text = any(gr.student_ids);
update public.student_grades set term = term where semester_id is null and term is not null;

-- Every grade's course is in the catalog, and a catalog code can no longer change underneath a grade
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'student_grades_course_code_fkey') then
    alter table public.student_grades add constraint student_grades_course_code_fkey foreign key (course_code) references public.courses(code) on update restrict on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'student_grade_items_course_code_fkey') then
    alter table public.student_grade_items add constraint student_grade_items_course_code_fkey foreign key (course_code) references public.courses(code) on update restrict on delete restrict;
  end if;
end $$;

create or replace function public.courses_catalog_guard() returns trigger
language plpgsql as $$
begin
  if new.code is distinct from old.code then
    raise exception 'The course code % is permanent', old.code using errcode = '23514';
  end if;
  if new.name is distinct from old.name
     and (exists (select 1 from public.course_offerings o where o.course_id = old.id) or exists (select 1 from public.student_grades g where g.course_code = old.code)) then
    raise exception 'The name of % is permanent once the course has been offered or graded', old.code using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists courses_catalog_guard on public.courses;
create trigger courses_catalog_guard before update on public.courses
  for each row execute function public.courses_catalog_guard();

-- ── 8. Audit log records the offering, semester, group and instructor ────────────────────────────────────────────────
alter table public.grade_audit_log add column if not exists offering_id uuid;
alter table public.grade_audit_log add column if not exists semester_id uuid;
alter table public.grade_audit_log add column if not exists group_id text;
alter table public.grade_audit_log add column if not exists instructor_id uuid;
create index if not exists grade_audit_log_offering_idx on public.grade_audit_log (offering_id, changed_at desc);
-- Entries written before grades were linked to offerings get the links of their grade (the history stays complete)
alter table public.grade_audit_log disable trigger grade_audit_append_only;
update public.grade_audit_log l set offering_id = g.offering_id, semester_id = g.semester_id, group_id = g.group_id, instructor_id = g.instructor_id
  from public.student_grades g
 where l.grade_id = g.id and l.offering_id is null and g.offering_id is not null;
alter table public.grade_audit_log enable trigger grade_audit_append_only;

create or replace function public.grade_audit_capture() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor jsonb := public.acnhs_actor();
  o jsonb;
  n jsonb;
  r record;
begin
  if current_setting('acnhs.migration', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op <> 'INSERT' then
    o := jsonb_build_object('letter', coalesce(nullif(old.letter_grade, ''), old.grade), 'grade', old.grade, 'letter_grade', old.letter_grade,
      'grade_points', old.grade_points, 'credits', old.credits, 'term', old.term, 'academic_year', old.academic_year,
      'course_name', old.course_name, 'grade_items', old.grade_items, 'student_id', old.student_id, 'course_code', old.course_code,
      'offering_id', old.offering_id, 'semester_id', old.semester_id, 'group_id', old.group_id, 'instructor_id', old.instructor_id);
  end if;
  if tg_op <> 'DELETE' then
    n := jsonb_build_object('letter', coalesce(nullif(new.letter_grade, ''), new.grade), 'grade', new.grade, 'letter_grade', new.letter_grade,
      'grade_points', new.grade_points, 'credits', new.credits, 'term', new.term, 'academic_year', new.academic_year,
      'course_name', new.course_name, 'grade_items', new.grade_items, 'student_id', new.student_id, 'course_code', new.course_code,
      'offering_id', new.offering_id, 'semester_id', new.semester_id, 'group_id', new.group_id, 'instructor_id', new.instructor_id);
  end if;
  if tg_op = 'UPDATE' and o = n then
    return new;
  end if;
  if tg_op = 'DELETE' then r := old; else r := new; end if;

  insert into public.grade_audit_log (action, grade_id, student_id, course_code, term, previous_grade, new_grade, previous_points, new_points,
    previous, updated, actor_role, actor_id, actor_name, actor_email, source, offering_id, semester_id, group_id, instructor_id)
  values (lower(tg_op), r.id, r.student_id, r.course_code, r.term, o ->> 'letter', n ->> 'letter',
    (o ->> 'grade_points')::numeric, (n ->> 'grade_points')::numeric, o, n,
    coalesce(nullif(actor ->> 'role', ''), 'database'), coalesce(actor ->> 'id', current_user), actor ->> 'name', actor ->> 'email',
    case when actor is null then 'database' else 'gateway' end, r.offering_id, r.semester_id, r.group_id, r.instructor_id);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- ── 9. Access: everyone may read the structure; only admins (through the gateway) change it ──────────────────────────
alter table public.academic_semesters enable row level security;
alter table public.course_offerings enable row level security;
alter table public.course_offering_history enable row level security;
drop policy if exists "Read academic semesters" on public.academic_semesters;
create policy "Read academic semesters" on public.academic_semesters for select to anon, authenticated using (true);
drop policy if exists "Read course offerings" on public.course_offerings;
create policy "Read course offerings" on public.course_offerings for select to anon, authenticated using (true);
revoke all on public.academic_semesters, public.course_offerings, public.course_offering_history from anon, authenticated;
grant select on public.academic_semesters, public.course_offerings to anon, authenticated;
grant select on public.course_offerings_overview, public.course_offering_roster to anon, authenticated;
revoke insert, update, delete, truncate on public.teacher_group_assignments, public.course_enrollments from anon, authenticated;
revoke all on function public.sync_student_group_label(text) from public, anon, authenticated;

commit;
