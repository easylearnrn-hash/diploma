# Attendance

Admin hub → **Attendance**. Attendance is recorded per **course offering** (a course taught to a group in a semester, see
[ACADEMIC-STRUCTURE.md](ACADEMIC-STRUCTURE.md)). Migration: `supabase/attendance.sql`.

## Using it
- **Filters:** semester → course → group pick the offering; the student search narrows the lists.
- **Take attendance:** choose the date (‹ › jump between scheduled class days; future dates are not allowed) and the session type,
  mark each student **Present / Late / Absent / Excused**, add a note if needed, then **Save attendance**.
  - Bulk: *Mark everyone unmarked as …*, or tick students and *Mark selected as …*.
  - Keyboard: focus a row, press **P L A E** (marks and moves to the next student), **↑ ↓** to move, **Delete** to clear,
    **⌘S / Ctrl+S** to save. Unsaved changes are highlighted and you are warned before leaving them.
  - *Delete session* removes every record of that date and type.
- **Records & trends:** every student × every session with colour-coded cells, counts and each student's rate; filter by date
  range or *Below 90% only*. Click a date to open that session, click a cell to change one record (saved at once).
- **Student record:** click a name to see that student's attendance across all their courses, per course and per session.
- **Export CSV:** the selected offering (and date range), one row per student, one column per session.

## Attendance rate (one rule everywhere)
`(present + late) ÷ (present + late + absent)`; excused sessions are not counted. Required: **90%** (green ≥ 90, amber 80–89.9,
red < 80). The same figure fills the *Attendance / Participation* component in Grades & GPA and in the student hub.

## Rules enforced by the database (`attendance_link` trigger)
- A record belongs to an offering; course code, programme level, group, semester and instructor are copied from it.
  Records sent without an offering (older pages) join the open offering of that course whose group the student is in.
- Only members of the offering's group can be recorded; no future dates.
- Instructors cannot change attendance of a closed semester; administrators can correct it.
- `recorded_by` / `recorded_by_role` (first entry) and `updated_by` (last change) come from the signed-in person.

## Access
All requests go through the `admin-data` gateway (`attendance_records` is in `PROXIED_GRADE_TABLES` / `GRADE_TABLES`):

| Role | Access |
|---|---|
| Administrator | everything |
| Instructor | read, record, correct and delete — only their own offerings and the students of those groups; closed semesters read-only |
| Student | read their own |
| Public key | no access |

## Existing data
The 544 records from Feb–May 2026 were linked to the Fall 2026 offerings of BSN 101 (507 records). 37 records belong to student
ids that no longer exist; they are kept but not linked or shown.

## Deploy
```bash
supabase functions deploy admin-data --project-ref eyhksbiceueoiamwnqpr
supabase db query --linked -f supabase/attendance.sql   # after the pages are published (~15 min browser cache)
```
