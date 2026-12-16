# Student / teacher password security (portal-auth)

Student, applicant and teacher passwords are no longer readable with the public (anon) key.

## What changed
- **`portal-auth` Edge Function** checks passwords on the server: `student-verify`, `student-change-password`, `teacher-verify`.
  Pages call it through `js/portal-auth.js` (`PortalAuth.verifyStudent / changeStudentPassword / verifyTeacher`).
  Failed attempts are throttled (8 per account+IP and 60 per IP in 10 minutes).
- **`admin-auth`** got three admin-only actions (signed admin token required): `student-credentials-get`,
  `student-credentials-set`, `teacher-set-password` (`AdminAuth.studentCredentials.get/set`, `AdminAuth.teachers.setPassword`).
- **`application_secrets` table** (RLS on, no access for `anon`/`authenticated`) holds each application's password hash, plain-text
  password (admins view/e-mail it), the "latest credentials" password and every other password that used to sit inside
  `applications.payload`. `applications.password_hash` / `plain_password` and those payload keys are now always empty.
- **Triggers on `applications`** move any secret a browser writes (admission form, old pages) into `application_secrets`
  and blank it in the row. A browser can set secrets only when it INSERTS a new application; an UPDATE that tries to
  change a password is ignored, so nobody can take over an account by writing to the table.
- **`teachers.password_hash`** is invisible and read-only for browsers (column privileges). Pages must list columns
  explicitly (`select('*')` and `insert(...).select()` on `teachers` are denied). Legacy plain-text teacher passwords are
  re-saved as PBKDF2 hashes the first time the teacher signs in.
- The student-viewer test account (`test@acnhs.am`) is verified by `admin-auth` (`viewer-login`) against the Supabase secrets
  `STUDENT_VIEWER_EMAIL` and `STUDENT_VIEWER_PASSWORD_HASH`.

## Files
- `supabase/portal-auth-step1-private-passwords.sql` — additive: secrets table, helper functions, backfill (safe to re-run)
- `supabase/portal-auth-step2-lock.sql` — attaches the triggers, blanks existing rows, locks `teachers.password_hash`
- `supabase/portal-auth-rollback.sql` — puts everything back and re-opens the columns

## Deploy / roll back
```bash
supabase functions deploy portal-auth --project-ref eyhksbiceueoiamwnqpr
supabase functions deploy admin-auth  --project-ref eyhksbiceueoiamwnqpr
supabase db query --linked -f supabase/portal-auth-step1-private-passwords.sql
# publish the pages, wait ~15 minutes for browser caches, then:
supabase db query --linked -f supabase/portal-auth-step2-lock.sql
# rollback: supabase db query --linked -f supabase/portal-auth-rollback.sql
```
Secret `PORTAL_AUTH_ORIGINS` (comma list, default: the site + local dev origins) should be set to
`https://www.acnhs.am,https://acnhs.am` in production.

## Still open
- Student/applicant personal data in `applications` (names, documents, ...) and ~45 other tables remain readable/writable
  with the public key. They need the same treatment (tokens per student/admin) as a separate project.
- Passwords are still unsalted SHA-256 in `application_secrets` (same value the pages always sent) and the default password
  `Welcome2026!` is assigned to every enrolled student.

## Salted, slow password storage and the forced first change
- **Stored form:** `p2:<iterations>:<salt>:<PBKDF2-SHA256>` (210,000 rounds, random 16-byte salt) computed over the SHA-256 value the pages send, so
  nothing the pages do had to change. Admins (`admin_users.password_hash`), students (`application_secrets.password_hash`) and teachers
  (`teachers.password_hash`, computed over the plain password they send) all use it. Old bare SHA-256 values still work and are replaced the
  first time the owner signs in; `rehash-passwords` (admin action, repeat until `remaining` is 0) converts the ones the server can verify
  against the plain text it holds.
- **Default password:** `Welcome<current year>!` (computed in `admin-applications.html`). Setting a default or an admin-set password sends
  `mustChange: true`; the `application_secrets.must_change` flag makes `student-verify` answer `mustChange: true` and withhold the session token.
  The login pages then show the "Create your new password" window (`PortalAuth.promptNewPassword`); `student-change-password` stores the new
  password salted and slow, does **not** keep its plain text, clears the flag and returns the token. The new password may not look like the default
  (`Welcome<year>!`) or equal the old one.
- **Not covered:** an admin whose stored hash is bcrypt (`$2a$...`, e.g. `hrach@acnhs.am`) cannot sign in until another admin sets a new
  password for them in User Management (it is then stored salted and slow). Students who chose their own password before this change still have
  their old plain text saved; it is removed when they next change their password.

## Switching off sign-in (User Management → Enrolled Students / Application Status)
- **Setup (once):** `supabase db query --linked -f supabase/student-login-disable.sql` (adds `login_disabled` and `application_view_disabled` to
  `application_secrets`), then redeploy both functions: `supabase functions deploy admin-auth portal-auth --project-ref eyhksbiceueoiamwnqpr`.
- **Two tabs:** every application is listed once. Status `ENROLLED` goes under **Enrolled Students** (toggle = student-portal sign-in, `login_disabled`);
  everyone else, including "ACTIVE STUDENT" records that were never enrolled, goes under **Application Status** (toggle = `field: 'both'`: the application
  status sign-in and the portal sign-in, so one switch closes every way in). New applicants/students appear automatically, enabled, with no row needed.
  Rows can be ticked and switched on/off together.
- **Switch:** `admin-auth` `student-login-set { applicationIds, field: 'portal' | 'application' | 'both', disabled }`. `portal-auth` then answers `student-verify`
  (`scope` `portal` or `application`) with `account_disabled` / `application_disabled` (403, no token) even when the password is right, and refuses
  `student-change-password`. A student whose portal is off also gets no session token from the application sign-in. `student-status { applicationId, scope }`
  lets `Student-page.html` and `application-status.html` sign out someone who is already logged in.


## Transcript verification codes (QR)

The verification page answers at both `www.acnhs.am/verify-transcript` and `www.acnhs.am/verify`. `verify.html` is an exact copy
of `verify-transcript.html` rather than a redirect, so both open the page directly with `?code=` / `?ctrl=` / `?fp=` intact.
After editing the page, run `cp verify-transcript.html verify.html`.

The code printed on a transcript and encoded in its QR is issued by the server, never by the browser.

- `portal-auth` action `transcript-codes`: the portal sends the student's session token (or, for an admin viewing a student,
  the admin token plus `studentId`). The function looks up the student itself, computes GPA and earned credits from
  `student_grades` and `transfer_credits`, and returns one code per layout (`standard`, `ministry`, `useval`).
- The same codes are returned on every visit. When the GPA or credits change, the previous records are marked `superseded`
  (an outdated printout then shows "Superseded" when scanned) and new codes are issued.
- `public.transcripts` has no browser access at all. The verification page calls `public.verify_transcript(code)`, which answers
  for one exact code and returns only status, name, program, issue date and layout.
- Migration: `supabase/transcripts-lockdown.sql` (idempotent; also removed the duplicate rows the old portal wrote on every visit).
- **Document fingerprint (SHA-256)** (`supabase/transcripts-fingerprint.sql`). Each record stores `content_hash`, the SHA-256 of the
  canonical academic record built by the server from the grade tables (student ID, name, date of birth, programme, every course and
  transfer credit with its term, credits, grade and points, plus cumulative credits and GPA). It also stores `document_fingerprint`,
  the SHA-256 of the code, layout, issue date and `content_hash`. The fingerprint is printed at the foot of every layout, and its
  first 16 hex digits go in the QR (`verify-transcript?code=…&fp=…`).
- Any change to the academic record supersedes the old codes, even when the GPA and credits stay the same.
- The verification page calls `public.verify_transcript_document(code, fingerprint)`. The results are:
  - **Verified**: the fingerprint matches. GPA and credits are shown so they can be compared with the paper.
  - **Altered**: a fingerprint was given and it does not match.
  - **Revoked** / **Superseded**: the record's status, whatever fingerprint was given.
  - **Not found**: no record has that code.
  - Code only: shows "content not checked".
- Records issued before fingerprints existed are bound to the current content on the student's next portal visit (if the totals
  still match). Otherwise they are superseded.
- If the codes cannot be issued (signed out, offline), "View Official Copy" and "Download Secure PDF" refuse to produce a copy
  instead of printing a code that would not verify.

### Test transcript (demo account test@acnhs.am)

The demo student ACNHS-9000001 has three real records in `public.transcripts` (marked `metadata.demo = true`), so its QR codes
verify on any device: `TR-2026-ACNHS-9000001-20C370F6` (standard), `TR-2026-ACNHS-9000001-AC04DC39` (ministry) and
`TR-2026-ACNHS-9000001-F1EDD07E` (US evaluation). The codes are fixed in `js/demo-student.js` (`DEMO_TRANSCRIPT`); keep them in
sync if the records are ever replaced. Their SHA-256 fingerprints (`DEMO_TRANSCRIPT.fingerprints`) are stored in
`document_fingerprint`, so the QR and manual fingerprint checks work too.
Its acceptance letter (control number `ACNHS-CTRL-9000001`, also in `js/demo-student.js`) is answered by
`public.verify_application` (`supabase/application-verification.sql`), because the demo has no row in `applications`. To withdraw them: `update public.transcripts set status = 'revoked' where student_id = 'ACNHS-9000001';`

## Official transcript pages and PDF (`js/transcript-pages.js`)

"View Official Copy", Print and "Download Secure PDF" all show the same pages. The transcript window lays the record out on
real sheets (`ACNHS_TX.paginate`), and the PDF is made from those sheets one page at a time (`ACNHS_TX.toPdf`), so the PDF
never cuts a page in the middle of a row. Page sizes and margins are set in `TRANSCRIPT_PAGE_SETUP` in `Student-page.html`:

| Layout | Paper | Margins (top / right / bottom / left) |
|---|---|---|
| Standard | US Letter 8.5 × 11 in | 0.75 / 0.73 / 0.92 / 0.73 in |
| Ministry (Armenian, bilingual) | A4 210 × 297 mm | 17 / 17 / 23 / 17 mm |
| U.S. credential evaluation | US Letter 8.5 × 11 in | 0.63 / 0.63 / 0.75 / 0.63 in |

- **Every page** repeats the security frames and the watermark. Its footer gives the student name and ID, the verification code,
  the first 16 hex digits of the SHA-256 fingerprint, and "Page X of Y" (Ministry: "Էջ X / Y · Page X of Y").
- **Pages 2 onward** start with a continuation header: the college name, "Official Academic Transcript — continued", the
  student name and ID, and the code.
- **Never split**: rows, the student information block, signatures, the seal, QR codes, the fingerprint block, or summary
  boxes (`.keep` / `data-keep` can mark more).
- **Split tables**:
  - The column header is repeated, and so is the term title, marked "(continued)". In the Ministry layout the semester row
    is repeated with "— continued · շարունակություն".
  - Each side of a break keeps at least two course rows.
  - Term totals and GPA lines never go over without course rows.
- **Titles** never end a page.
- **The "END OF ACADEMIC RECORD / TRANSCRIPT" line** never starts a page on its own. It goes over with the last rows of the
  block above it.
- **Print** uses `@page` with the same paper size and no margin, and puts one sheet on each page.

## Admin hub → Grades & GPA (same rules as the transcript)

`admin-hub.html` (Grade Manager) writes `student_grades` rows in the shape the transcripts and the `portal-auth` fingerprint
read:
- `grade` and `letter_grade` are the letter (or `IP`), `grade_points` comes from the ACNHS scale, and the row carries
  `term` (e.g. `Fall 2026`) and `academic_year` (`2026-2027`). Fall Y belongs to Y–Y+1; Spring and Summer Y belong to Y−1–Y.
- Rows are updated by `id` or inserted. The table has no unique key on `(student_id, course_code)`, so upsert cannot be used.
- The scale (`GM_GRADE_SCALE`) matches the transcript grading keys: A 4.00 … D+ 1.30, D 1.00, F 0.00, IP, with the national
  5/4/3/2 equivalents. The percent cut-offs only turn component scores into a letter.
- An admin can also record a letter or IP directly, without component scores.
- The student's record is grouped as on the transcript: transfer credit, then each term with its credits and term GPA.
- **Overall GPA** = (institution quality points + approved transfer quality points) ÷ graded credits. IP is excluded. The
  result is saved to `students.metadata.cumulative_gpa` / `credits_earned`. Transcript codes are re-issued on the student's
  next portal visit, because the record changed.
