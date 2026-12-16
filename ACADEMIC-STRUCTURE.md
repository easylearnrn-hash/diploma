# Academic structure: students, groups, semesters, courses, offerings, grades

```
Enrolled students ─► Academic groups ─► Academic semesters
                                             │
Course catalog (permanent) ──┐               │
Instructors ─────────────────┴─► Course offerings (course + semester + group + instructor)
                                             │
                                 Roster (the offering's group members) ─► Grades & GPA ─► Transcript
```

Migration: `supabase/academic-structure.sql` (idempotent, keeps every existing record). Access rules for instructors:
[GRADES-RBAC-SETUP.md](GRADES-RBAC-SETUP.md).

| Entity | Table | Code (generated, permanent) | Rules |
|---|---|---|---|
| Student | `students` | `ACNHS-#######` (`student_id`) | Generated when missing; cannot be changed. Only students with status and enrollment status *active/enrolled* count as enrolled. |
| Academic semester | `academic_semesters` | `2026-FA` (season + year) | Status *planned → active → closed*. A closed semester is frozen: no group or offering changes, instructors read-only, admin corrections audited. Only an empty semester can be deleted. |
| Academic group | `student_groups` | `GRP-2026-001` | Belongs to one semester (`semester_id`); `semester` is the programme level (Semester 1–6). Only enrolled students can be members; duplicates and unknown students are dropped. The semester cannot change once the group has offerings. `students.group` is kept in sync automatically. |
| Course (catalog) | `courses` | the course code, e.g. `ENG 101` (unique) | Permanent, reusable record: one row per code. The name is locked once the course has been offered or graded. Courses that only exist in old grades are kept as *archived*. |
| Course offering | `course_offerings` | `2026-FA-ENG101-GRP-2026-001` | One course for one group in one semester, with one active instructor. Unique per (course, semester, group). The group must belong to that semester. Cannot be deleted or moved once graded (cancel it instead). Every change is kept in `course_offering_history`. |
| Grade | `student_grades` | — | One per (offering, student). The database copies course, term, academic year, semester, group and instructor from the offering (credits are a snapshot taken when the grade is created) and refuses students who are not on the roster. Grades from before offerings existed keep their course code and term. |

Views: `course_offerings_overview` (offering with course, semester, group, instructor and student count) and
`course_offering_roster` (the students of every offering, with an `enrolled` flag). Enrollment is checked when a student joins a group; a student who later graduates or withdraws stays on the roster, so the offering's grades stay reachable.

## Workflow in the admin hub
1. **Semesters** — create the term (e.g. Spring 2027), activate it; close the previous one when its grades are final.
2. **Groups** — create the group in that semester and add enrolled students.
3. **Courses** — add a course to the catalog once; reuse it every semester.
4. **Courses → Manage offerings** (or **Groups → Courses**) — offer a course to a group and assign the instructor.
5. **Grades & GPA** — pick the course and group: the roster appears automatically. Instructors see only their own offerings.
6. The grade feeds the student's GPA and transcript automatically (same rule everywhere; see the transcript docs).
7. **Attendance** — recorded per offering for the same roster ([ATTENDANCE-SETUP.md](ATTENDANCE-SETUP.md)).

Changing the instructor of an offering, or teaching the same course to another group or in another semester, never touches
earlier offerings or their grades.

## What the migration did to existing data
- Created Spring 2025, Fall 2025, Spring 2026 (closed) and Fall 2026 (active) from the terms found in the grades.
- Put group BSN 101 in Fall 2026 and removed a member id that no longer exists.
- Turned the three course enrolments of BSN 101 into Fall 2026 offerings with their instructors (ENG 101, NUR101, NUR 302).
- Linked the Fall 2026 grades to those offerings; every grade now has a semester.
- Added the 21 course codes that only existed in old grades to the catalog as archived courses.
- Fixed `teacher_group_assignments` rows that stored a group name instead of its id.
- `course_enrollments` and `courses.teacher_id` are kept for history only and are no longer used.
