# Data lockdown (admin data behind the admin session)

The public (anon) key is in every page, so any table it can read or write is public. Tables are being closed in phases.

## How admin pages keep working
`js/supabase-config.js` wraps the Supabase client's `fetch`. A request for a table listed in `PROXIED_TABLES` is sent to the
**`admin-data` Edge Function** instead of `/rest/v1`, with the signed admin token (`adminToken`, from admin-auth). The function checks
the token and that the admin is still active, then replays the identical request (method, query, body, `Prefer`, `Range`, `Accept`)
against PostgREST with the service role and returns the answer unchanged. Page code did not change.
- Only tables in `ADMIN_TABLES` (`supabase/functions/admin-data/handler.ts`) can be reached; `admin_users`, `application_secrets`,
  `teachers`, `applications`, RPC functions, etc. never can. Keep `PROXIED_TABLES` (browser) and `ADMIN_TABLES` (server) identical.
- A session opened before the update has no token: the page asks the admin to sign in again.

## Phase 1 (admin-only tables)
`documents`, (`email_configuration` is routed too but the table does not exist), `email_folder_rules`, `email_folders`, `email_forwarding_rules`, `email_spam_blocked`,
`invoice_drafts`, `invoice_templates`, `monthly_expenses`, `portal_alert_templates`, `user_tasks`.

```bash
supabase functions deploy admin-data --project-ref eyhksbiceueoiamwnqpr
# publish the pages, wait ~15 minutes (browser cache is 10 min), then
supabase db query --linked -f supabase/data-lockdown-phase1.sql
# rollback: supabase db query --linked -f supabase/data-lockdown-phase1-rollback.sql
```
Local testing (file:// or localhost) needs `http://localhost:8000,null` added to the `ADMIN_AUTH_ORIGINS` secret.

## Not locked yet
Tables that students, teachers or the public also use (`invoices`, video-call tables, ...). `applications`, `students` and
`certificates` are partly locked: see Phase 2B.
Grades, transfer credit and the course/enrollment/teacher tables are covered in [GRADES-RBAC-SETUP.md](GRADES-RBAC-SETUP.md).

## send-email is no longer open
`send-email` used to send for anyone on the internet, as any @acnhs.am address. It now decides by who is asking
(`supabase/functions/_shared/send-policy.ts`):

| Caller | Proof | May send |
|---|---|---|
| admin | `x-admin-token` | any sender and recipient (600/hour) |
| teacher | `x-portal-token` (from `teacher-verify`) | from `hub@acnhs.am` only (class notices) |
| student | `x-portal-token` (from `student-verify`) | only from their own campus address (30/hour, no attachments) |

A student's "own" addresses come only from their application: `institutional_email` (or the username once the status says
enrolled) and the personal `email` after the application leaves SUBMITTED. Admin mailboxes and office addresses
(`admissions@`, `student-services@`, `documents@`, ...) are never treated as a student's own, even if a form typed them in.
| test viewer | `x-portal-token` (from `viewer-login`) | from any @acnhs.am address |
| website forms (no login) | none | from `admissions@`, `student-services@`, `documents@`, `do-not-reply@`; to `student-services@acnhs.am`, `acnhs.2026@gmail.com`, or the applicant who applied in the last 3 hours (3 per address/hour, 10 per IP/hour, no attachments) |

`js/supabase-config.js` attaches the tokens to every request to `/functions/v1/send-email`; `PortalAuth` / `AdminAuth.viewerLogin`
store the portal token on a successful sign-in. Sessions opened before the update have no token: the page asks to sign in again.
Portal tokens are signed with a key derived from `ADMIN_TOKEN_SECRET` and cannot be used as admin tokens.

## receive-email (inbound mail webhook)
Anyone could post a forged "received e-mail" (which also triggers forwarding rules). `receive-email` now verifies the Resend (Svix)
signature as soon as the secret `RESEND_WEBHOOK_SECRET` is set (Resend dashboard → Webhooks → the endpoint → Signing secret, `whsec_...`):
```bash
supabase secrets set RESEND_WEBHOOK_SECRET='whsec_...' --project-ref eyhksbiceueoiamwnqpr
```
Until it is set the function behaves as before and logs a warning. Verbose logging of headers/payload was removed.

Emergency switch: `supabase secrets set SEND_EMAIL_ENFORCE=false` puts the send-email check in log-only mode (everything is allowed and
refusals are only logged); `supabase secrets unset SEND_EMAIL_ENFORCE` turns it back on. Re-deploy is not needed for the switch.

## Phase 2A (e-mail history, activity log, export sessions, private notes)
- `email_history`: the gateway now also accepts signed-in **students** and the **test viewer** (`x-portal-token`). A student may only read
  or delete rows whose sender/recipient is one of their own addresses (the request must pin it: `recipient=eq.<own>` or
  `or=(sender.eq.<own>,recipient.eq.<own>)`, or ids that belong to them); the viewer may only read a student's campus address.
  Admins are unrestricted. Realtime is no longer available for this table, so the mail pages poll for new messages.
- `user_activity_log`: the site can still insert lines, reads go through the gateway for admins only.
- `export_sessions`, `export_session_notes`: admin gateway. `admin_private_notes`: owner only (real Supabase login).
- `institutions`, `course_grade_items`, `sms_logs`, `sms_verifications`, `teacher_password_resets`: no page uses them; closed.
Apply with `supabase/data-lockdown-phase2a.sql`, roll back with `...-rollback.sql`.

## Phase 2B (applications, students, certificates)
Fixes for the user-management security audit. Apply with `supabase/data-lockdown-phase2b.sql`, roll back with `...-rollback.sql`.

| Who | `applications` | `students` | `certificates` |
|---|---|---|---|
| public (anon key) | read public-safe columns only (no `credentials_screenshot`, `admin_notes`, ...); insert a new form (status forced to SUBMITTED, `institutional_email`/`admin_notes`/`card_number` cleared); update form fields only; no delete | read safe columns; update `full_name`, `date_of_birth`, `metadata`; no insert/delete | read only (verify page) |
| admin (`x-admin-token`, gateway) | everything | everything | everything |
| student (`x-portal-token`) | own row, read + form fields | own row, read + allowed fields | read |
| teacher | nothing | roster students, read only | read |
| test viewer | read only | read only | read |

- `js/supabase-config.js` sends `applications`/`students` through the `admin-data` gateway when an admin or portal token exists;
  without a session `select=*` is narrowed to the public columns (`PUBLIC_COLUMNS`).
- `admin-auth` now checks permissions on the server (`ACTION_PERMS`): only `manage_users` can list/create/edit admins or disable
  students; non-primary admins cannot edit the primary admin (`admin_users.is_primary`, see `supabase/admin-permissions.sql`),
  change their own role/permissions, delete themselves, or grant permissions they do not have.
- Phase 2C (below) closes the remaining public reads of these tables.

## Phase 2C (no personal data or documents with the public key)
Apply with `supabase/data-lockdown-phase2c.sql` after the site and the `portal-auth` / `admin-data` functions are live; roll back with
`...-rollback.sql`. After 2C the public key can only *submit* an application or a student form and upload files.

| Page / flow | Before | Now |
|---|---|---|
| login.html student + application sign-in, Videocall pages | looked the account up with the public key, then checked the password | `portal-auth` `student-login`: lookup + password check on the server; the record comes back only on a match; unknown account and wrong password answer the same |
| application-status.html `?ctrl=` | showed the whole application to anyone with a control number | redirects to the public verification page; the page itself needs the signed session from the sign-in |
| final-form.html, info-form.html, login.html document upload | control number only | control number **and date of birth** → `portal-auth` `applicant-open` → 2-hour applicant session for that one application |
| final-form.html (enrollment questionnaire) | open to every applicant | invited applicants only: `applications.questionnaire_invited_at`, set when the admin window e-mails the questionnaire (`supabase/questionnaire-invitations.sql`); checked by `portal-auth` (`form: 'questionnaire'`) and by `admin-data` when it is saved |
| active-student-response.html | read the row with the public key | `applicant-open` with the link's application id + key |
| admission-form.html | insert + read back | the page chooses the row id, inserts without reading back, then opens an applicant session (`applicant-open` with id + verification code) for the follow-up updates |
| info.html, VID.html | public key | admin session (gateway) |

Portal token roles: `student`, `teacher`, `viewer`, and **`applicant`** (one application through the gateway: own `applications` row, own
`students` row, own `enrollment_questionnaires`; no e-mail, no grades, no mailbox).

Other tables:
- `enrollment_questionnaires` — gateway only (`owned-access.ts`): admins all; the student/applicant their own application's questionnaire
  (insert/upsert must carry their own application id and control number).
- `student_form_submissions` — filing a form stays public (status `submitted`, no office fields); reading and adding attachments through
  the gateway for the student's own forms; office changes by admins.
- `user_activity_log` — new lines only through the gateway, which stamps who wrote them (`cleanLogRows`); the admin activity view escapes
  everything it shows.

Documents (`storage-access.ts`): `application-documents`, `student-documents` and `email-attachments` are private. Stored public URLs are
not rewritten; `js/supabase-config.js` swaps every link/image/frame/`window.open`/`fetch` of such a URL for a 1-hour signed link from
`/functions/v1/admin-data/__storage/...`, and supabase-js `createSignedUrl` / `remove` calls go there too. Admins may sign any file and
remove files; students and applicants only files their own records point to; the read-only viewer any file; teachers none.

Phase 2D (below) covers the remaining tables.

## Passwords
- `admin-auth` `student-credentials-set` refuses the old shared `Welcome<year>!` password and anything under 8 characters. Enrolment keeps the
  password the applicant chose (`studentCredentials.ensure`); only an account without one gets a random 12-character temporary password
  (shown once to the admin, must be changed at the first sign-in). Admin resets also use random passwords.
- `portal-auth` refuses the old shared default (`Welcome<year>!`, any year) at sign-in and as the "current password" of a password
  change (`default_password_blocked`): accounts still on it need an admin reset (Applications → student → Reset Password, or the
  student page's Reset Password).

## Phase 2D (learning, finance, alert and video-call tables)
Apply with `supabase/data-lockdown-phase2d.sql` after `admin-data` and `create-payment-intent` are live; roll back with `...-rollback.sql`.
Rules live in `supabase/functions/admin-data/app-access.ts` (`RULES`); the browser routing in `js/supabase-config.js`
(`PROXIED_APP_PRIVATE`, `PROXIED_APP_PUBLIC_READ`).

| Tables | Public key | Student | Teacher | Admin |
|---|---|---|---|---|
| invoices | – | own; attach receipts | – | all |
| profile_update_requests | – | own; submit (status pending) | – | all |
| registrations | insert a waiting-list sign-up; e-mailed link via `waitlist_link` / `waitlist_answer` | – | – | all |
| published_notes, module_progress | – | own notes / own progress | – | all |
| portal_alert_impressions / _responses | – | own | – | all |
| test_attempts, saved_test_sessions | – | own (signed-in e-mail / ids) | own | all |
| test_grade_history | – | own | read all; add (cold call) | all |
| cold_call_sessions / _responses | – | own answers (read) | own sessions; record answers | all |
| video_call_chat | – | read per session; send as themselves | same | all |
| video_call_activity_log | – | add own lines | read; add own | all |
| video_overlay_presets (saved overlays, `supabase/video-overlay-presets.sql`) | – | – | read, save, change, delete (shared library) | all |
| video_camera_off_images (camera-off pictures, `supabase/video-camera-off-images.sql`; class participants get them from generate-livekit-token) | – | – | own picture: read, save, replace, remove | all |
| video_call_sessions, _participants, _lobby, teacher_sessions | read (live updates) | own presence / lobby request | host, admit/deny | all |
| test_questions, video_library | read | flag a question / count a view | same | all |
| test_subjects, test_topics, test_configs, group_course_schedule, portal_alerts (active), class_join_links | read | – | – | all |

The test viewer reads the student tables, never writes. Upserts cannot take over another person's row through the conflict key.

Card/bank payments in the student portal: `create-payment-intent` action `record-invoice-payment` (with the student's portal token) asks
Stripe that the PaymentIntent succeeded, was created for that invoice (`metadata.invoice_id`) and was not recorded before, checks the
invoice is the student's and the amount, then appends the payment to the notes and sets `partial`/`paid`. The portal can no longer change
an invoice's status or notes itself.

Still readable in public by design: call presence (names/e-mails of people in a live call), live class links, practice-test questions
including their answers (practice tests are checked in the browser), teacher list (no passwords).

## Video-call tokens
`generate-livekit-token` (`handler.ts`) used to give a 4-hour LiveKit token for any room and identity to anyone. It now needs a signed
session (admin token, or a teacher/student portal token; `js/supabase-config.js` attaches them), a class that exists and has not ended
(`video_call_sessions.room_code`), and for students a lobby entry the host has admitted. The token's identity is one of the caller's
own ids (the one the page uses), never someone else's.

## Payments and invoices: the owner account only
`invoices`, `invoice_drafts`, `invoice_templates` and `monthly_expenses` belong to one administrator, hrachfilm@gmail.com. Other administrators
(super administrators included), teachers and the test viewer are refused; a student still reads their own invoices in the student portal.

- **Server** (`admin-data/owner-access.ts`): the account id in the signed session must be the owner's id, and that account is looked up again for
  every request (active and `is_primary`); no answer means no. E-mail, role and permissions are not looked at. Refusals: `403 owner_only`.
- **Database** (`supabase/finance-owner-only.sql`): no rights and no policies for the public keys; a trigger keeps the owner's account row (id, address,
  status, owner mark) from being changed or deleted and stops any other account from becoming the owner; a trigger copies a changed study program to
  the student's invoices, because other administrators can no longer write there.
- **Pages**: `js/owner-only.js` first in `<head>` keeps `admin-payments.html` and `invoice.html` hidden until the server has confirmed the account.
  `acnhsIsFinanceOwner()` (supabase-config.js) leaves out the menu item, balances and invoice links for everybody else. This is tidiness, not protection.
- **Tests**: `deno test --allow-net=jsr.io supabase/functions/admin-data` ("payments and invoices").
- To hand the finances over: change the id in `owner-access.ts` and in the SQL file, and the address in the pages above.
