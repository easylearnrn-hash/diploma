# Grades: role-based access and audit log

Who may see and change grades is decided on the server, not by the page.

| Role | Grades (`student_grades`, `student_grade_items`) | Change log (`grade_audit_log`) | Transfer credit |
|---|---|---|---|
| Administrator (`adminToken`) | everything | everything (read) | everything |
| Instructor (`portalToken`, role teacher) | read, enter, change, remove — only for the course offerings they are the instructor of, and only for students on that offering's roster; read-only once the semester is closed | read, same scope | no access |
| Student (`portalToken`, role student) | read their own | no access | read their own |
| Test viewer | read | no access | read |
| Anyone with the public key only | no access | no access | no access |

- **Instructor** = `course_offerings.instructor_id`: a course is taught to one group in one semester (a *course offering*, see
  [ACADEMIC-STRUCTURE.md](ACADEMIC-STRUCTURE.md)). Every offering must have an active instructor; a teacher who still has
  offerings cannot be removed until they are reassigned (Admin hub → Courses or Groups → Manage offerings).
- **Enrolled** = a member of the offering's group (`course_offering_roster`); only officially enrolled students can be added to a group.
- **Closed semesters** are frozen: an instructor can still read those grades but not change them. An administrator can correct
  them; the correction is recorded in the audit log like any other change.
- An instructor of several offerings picks each one separately (course → group in Grades & GPA) and the server checks each
  (offering, student) pair on its own.
- Only administrators can change semesters, offerings, groups, the course catalog and teacher accounts
  (`academic_semesters`, `course_offerings`, `courses`, `student_groups`, `teachers`). Everyone can still read them. The teacher
  password hash can no longer be read or written with the public key.

## How it is enforced
- `js/supabase-config.js` sends every request for the grade tables to the **`admin-data` gateway** with the session token
  (`PROXIED_GRADE_TABLES`); changes to the academic structure tables go there when an admin is signed in (`PROXIED_ADMIN_WRITES`).
- The gateway (`supabase/functions/admin-data/grade-access.ts`) works out the instructor's courses and enrolled students itself
  (open offerings are writable, closed-semester ones read-only) and **appends its own filter** to every read, update and delete. PostgREST combines all filters with AND, so a page cannot widen
  it. Every row an instructor writes is checked; embedded selects (`select=*,students(*)`), choosing row ids and upserts on other
  keys are refused (upserts must name `offering_id,student_id` for grades, `student_id,course_code,…` for grade items).
- The database itself also checks every grade (`student_grades_link`): the student must be on the offering's roster, and the
  course, credits, term, group and instructor are copied from the offering, so a grade can never point at the wrong course.
- `supabase/grades-rbac.sql` removes all public-key access to the grade tables, so the gateway is the only way in.
- Tests: `deno test --allow-net=jsr.io supabase/functions/admin-data/handler.test.ts`.

## Audit log
`public.grade_audit_log` gets one row for every insert, update and delete on `student_grades`, written by a database trigger:
date and time, action, student, course, term, offering, semester, group, instructor, previous grade and points, new grade and points, the full before/after record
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
`students.metadata`). `test_grade_history` (Test Platform exam attempts) is not limited to an instructor's offerings. Attendance follows the same
rules as grades (see [ATTENDANCE-SETUP.md](ATTENDANCE-SETUP.md)).
