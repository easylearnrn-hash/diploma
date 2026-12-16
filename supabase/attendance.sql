-- Attendance linked to course offerings (see ATTENDANCE-SETUP.md). Idempotent; keeps every existing record.
--
--   * Each record belongs to a course offering (course + semester + group + instructor); the database copies the course code,
--     programme level, group, semester and instructor from the offering, so they are never typed twice.
--   * Only members of the offering's group can be recorded; no future dates; instructors cannot change closed semesters.
--   * Who recorded / last changed a record is taken from the signed-in person the admin-data gateway passes (x-acnhs-actor).
--   * Only the gateway can read or write attendance (admins: everything; instructors: their own offerings; students: their own).
--
-- Attendance % (one rule everywhere): (present + late) / (present + late + absent). Excused sessions are not counted.
--
-- Requires supabase/academic-structure.sql (course_offerings, semester_status, acnhs_actor).

begin;
set local acnhs.migration = 'on';

alter table public.attendance_records add column if not exists offering_id uuid references public.course_offerings(id) on delete restrict;
alter table public.attendance_records add column if not exists semester_id uuid references public.academic_semesters(id) on delete restrict;
alter table public.attendance_records add column if not exists instructor_id uuid;
alter table public.attendance_records add column if not exists recorded_by_role text;
alter table public.attendance_records add column if not exists updated_by text;
alter table public.attendance_records alter column session_type set default 'lecture';
comment on column public.attendance_records.semester is 'Programme level of the group (e.g. Semester 1). The academic term is semester_id.';
comment on column public.attendance_records.instructor_id is 'Instructor of the offering when the session was recorded.';

create index if not exists attendance_records_offering_idx on public.attendance_records (offering_id, session_date);
create index if not exists attendance_records_student_idx on public.attendance_records (student_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'attendance_records_offering_session_key') then
    alter table public.attendance_records add constraint attendance_records_offering_session_key unique (offering_id, student_id, session_date, session_type);
  end if;
end $$;

create or replace function public.attendance_link() returns trigger
language plpgsql as $$
declare
  o record;
  actor jsonb := public.acnhs_actor();
  who text := nullif(coalesce(actor ->> 'email', actor ->> 'name', actor ->> 'id'), '');
  migrating boolean := coalesce(current_setting('acnhs.migration', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if coalesce(actor ->> 'role', '') = 'teacher' and public.semester_status(old.semester_id) = 'closed' then
      raise exception 'Attendance of a closed semester can only be corrected by the Registrar' using errcode = '42501';
    end if;
    return old;
  end if;

  -- A record without an offering (older pages) joins the open offering of that course whose group the student belongs to
  if new.offering_id is null and new.course_code is not null then
    select oo.id into new.offering_id
      from public.course_offerings oo
      join public.courses c on c.id = oo.course_id
      join public.student_groups g on g.id = oo.group_id
      join public.academic_semesters s on s.id = oo.semester_id
     where c.code = new.course_code and new.student_id = any(g.student_ids) and oo.status <> 'cancelled'
       and (migrating or s.status <> 'closed')
     order by s.sort_key desc
     limit 1;
  end if;

  if new.offering_id is not null then
    select c.code, g.semester as level, oo.group_id, oo.semester_id, oo.instructor_id, g.student_ids
      into o
      from public.course_offerings oo
      join public.courses c on c.id = oo.course_id
      join public.student_groups g on g.id = oo.group_id
     where oo.id = new.offering_id;
    if not found then
      raise exception 'Unknown course offering' using errcode = '23503';
    end if;
    if not migrating and (tg_op = 'INSERT' or new.offering_id is distinct from old.offering_id or new.student_id is distinct from old.student_id)
       and not (new.student_id = any(o.student_ids)) then
      raise exception 'The student is not a member of this course offering''s group' using errcode = '23514';
    end if;
    new.course_code := o.code;
    new.semester := coalesce(nullif(o.level, ''), new.semester, 'Semester 1');
    new.group_id := o.group_id;
    new.semester_id := o.semester_id;
    if tg_op = 'INSERT' or new.offering_id is distinct from old.offering_id or new.instructor_id is null then
      new.instructor_id := o.instructor_id;
    else
      new.instructor_id := old.instructor_id;
    end if;
  end if;

  if not migrating and (tg_op = 'INSERT' or new.session_date is distinct from old.session_date)
     and new.session_date > (now() at time zone 'Asia/Yerevan')::date then
    raise exception 'Attendance cannot be recorded for a future date' using errcode = '23514';
  end if;

  if coalesce(actor ->> 'role', '') = 'teacher'
     and (public.semester_status(new.semester_id) = 'closed' or (tg_op = 'UPDATE' and public.semester_status(old.semester_id) = 'closed')) then
    raise exception 'Attendance of a closed semester can only be corrected by the Registrar' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if who is not null then new.recorded_by := who; new.recorded_by_role := actor ->> 'role'; end if;
  else
    new.recorded_by := coalesce(old.recorded_by, new.recorded_by);
    new.recorded_by_role := coalesce(old.recorded_by_role, new.recorded_by_role);
    if who is not null and (new.status is distinct from old.status or new.notes is distinct from old.notes) then new.updated_by := who; end if;
  end if;
  return new;
end $$;
drop trigger if exists attendance_link on public.attendance_records;
create trigger attendance_link before insert or update or delete on public.attendance_records
  for each row execute function public.attendance_link();

-- Existing records: link them to the offering of the same course whose group the student belongs to
update public.attendance_records a set offering_id = (
  select oo.id from public.course_offerings oo
    join public.courses c on c.id = oo.course_id
    join public.student_groups g on g.id = oo.group_id
    join public.academic_semesters s on s.id = oo.semester_id
   where c.code = a.course_code and a.student_id = any(g.student_ids) and oo.status <> 'cancelled'
   order by s.sort_key desc limit 1)
 where a.offering_id is null;

-- Only the admin-data gateway (service role) reads and writes attendance
drop policy if exists "Allow anon delete attendance_records" on public.attendance_records;
drop policy if exists "Allow anon insert attendance_records" on public.attendance_records;
drop policy if exists "Allow anon read attendance_records" on public.attendance_records;
drop policy if exists "Allow anon update attendance_records" on public.attendance_records;
alter table public.attendance_records enable row level security;
revoke all on public.attendance_records from anon, authenticated;

commit;
