# Grades: role-based access and audit log

Who may see and change grades is decided on the server, not by the page.

| Role | Grades (`student_grades`, `student_grade_items`) | Change log (`grade_audit_log`) | Transfer credit |
|---|---|---|---|
| Administrator (`adminToken`) | everything | everything (read) | everything |
| Instructor (`portalToken`, role teacher) | read, enter, change, remove — only for the courses they are the instructor of, and only for students enrolled in that course | read, same scope | no access |
| Student (`portalToken`, role student) | read their own | no access | read their own |
| Test viewer | read | no access | read |
| Anyone with the public key only | no access | no access | no access |

- **Instructor of a course** = `courses.teacher_id`. Every course must have one: the database refuses a course without an
  instructor, and a teacher who still teaches courses cannot be removed until the courses are reassigned
  (Admin hub → Courses → course → Instructor).
- **Enrolled** = a member of a student group that is enrolled in that course offering (`course_enrollments` for the same code and
  semester → `student_groups.student_ids`).
- An instructor of several courses sees each course separately (course chips in Grades & GPA) and the server checks each
  (course, student) pair on its own.
- Only administrators can change who teaches a course, who is enrolled, student groups and teacher accounts
  (`courses`, `course_enrollments`, `student_groups`, `teachers`). Everyone can still read them. The teacher password hash can no
  longer be read or written with the public key.

## How it is enforced
- `js/supabase-config.js` sends every request for the grade tables to the **`admin-data` gateway** with the session token
  (`PROXIED_GRADE_TABLES`); changes to the four assignment tables go there when an admin is signed in (`PROXIED_ADMIN_WRITES`).
- The gateway (`supabase/functions/admin-data/grade-access.ts`) works out the instructor's courses and enrolled students itself
  and **appends its own filter** to every read, update and delete. PostgREST combines all filters with AND, so a page cannot widen
  it. Every row an instructor writes is checked; embedded selects (`select=*,students(*)`), choosing row ids and upserts on other
  keys are refused.
- `supabase/grades-rbac.sql` removes all public-key access to the grade tables, so the gateway is the only way in.
- Tests: `deno test --allow-net=jsr.io supabase/functions/admin-data/handler.test.ts`.

## Audit log
`public.grade_audit_log` gets one row for every insert, update and delete on `student_grades`, written by a database trigger:
date and time, action, student, course, term, previous grade and points, new grade and points, the full before/after record
(including component scores), and **who**: role, id, name and e-mail. The gateway passes the signed-in person to the trigger in the
`x-acnhs-actor` header; browsers cannot set it. A change made directly in the database is recorded with role `database`.
Saving identical values is not logged. The table is append-only: updates, deletes and truncation are refused, even for the service
role.

In Grades & GPA: **Change log** (beside Grading scale) lists recent changes; each grade's editor has **Change history**.

## Cumulative GPA
Instructors cannot see a student's other courses, so the database keeps `students.metadata.cumulative_gpa` / `credits_earned`
current after every grade or transfer change (`recompute_student_gpa`, same rule as the transcripts).

## Deploy / roll back
```bash
supabase functions deploy admin-data --project-ref eyhksbiceueoiamwnqpr
# publish the pages, wait ~15 minutes (browser cache), then
supabase db query --linked -f supabase/grades-rbac.sql
# rollback: supabase db query --linked -f supabase/grades-rbac-rollback.sql
```

## Not covered
`students` and `applications` are still readable with the public key (names, contact details, and the cumulative GPA in
`students.metadata`). `test_grade_history` (Test Platform exam attempts) and `teacher_group_assignments` are unchanged.
