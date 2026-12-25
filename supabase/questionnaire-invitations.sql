-- ==========================================
-- ENROLLMENT QUESTIONNAIRE: INVITED APPLICANTS ONLY (idempotent)
-- ==========================================
-- final-form.html opens only for applications with questionnaire_invited_at. The admin application window sets it when the
-- invitation is e-mailed. portal-auth (applicant-open with form 'questionnaire') and admin-data (owned-access.ts) check it.
-- No grant for anon/authenticated: applicants can neither read nor set it with the public key.

ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS questionnaire_invited_at timestamptz;

COMMENT ON COLUMN public.applications.questionnaire_invited_at IS
  'When the applicant was invited to the enrollment questionnaire (final-form.html); NULL = the form is closed for them';

-- Everyone invited by e-mail before this column existed (by address, or by the control number in the e-mail)
-- (MATERIALIZED: each ~40 KB e-mail is searched once, not once per application.) Run the ALTER above on its own first: this
-- part rewrites payloads of several MB and must not hold the lock the ALTER needs.
WITH mails AS MATERIALIZED (
  SELECT lower(recipient) AS address, substring(html_body FROM 'ACN-[0-9]{4}-[0-9]{6}') AS control, created_at
  FROM public.email_history
  WHERE subject = 'Enrollment Questionnaire Required'
), invited AS MATERIALIZED (
  SELECT a.id, max(m.created_at) AS at
  FROM public.applications a
  JOIN mails m ON m.address IN (lower(a.email), lower(a.institutional_email)) OR m.control = a.control_number
  GROUP BY a.id
)
UPDATE public.applications a SET questionnaire_invited_at = invited.at
FROM invited WHERE invited.id = a.id AND a.questionnaire_invited_at IS NULL;

-- Whoever already sent the questionnaire can still open it and correct their answers
UPDATE public.applications a SET questionnaire_invited_at = q.at
FROM (SELECT application_id, min(created_at) AS at FROM public.enrollment_questionnaires GROUP BY application_id) q
WHERE q.application_id = a.id AND a.questionnaire_invited_at IS NULL;
