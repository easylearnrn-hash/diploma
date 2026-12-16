-- ==========================================
-- APPLICATION VERIFICATION (idempotent)
-- ==========================================
-- Public check behind "Application Authenticity" on verify-transcript.html and the QR code of acceptance letters
-- (www.acnhs.am/verify?ctrl=…). Answers for one exact control or reference number and returns only what the page shows.
-- The demo account (test@acnhs.am) has no row in public.applications (it would appear among real applicants), so its
-- acceptance letter number is answered here; keep it in sync with js/demo-student.js (application.control_number).

CREATE OR REPLACE FUNCTION public.verify_application(p_control text)
RETURNS TABLE (reference_number text, control_number text, status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH q AS (SELECT upper(trim(p_control)) AS v WHERE p_control IS NOT NULL AND length(trim(p_control)) BETWEEN 6 AND 60)
    (
        SELECT a.reference_number::text, a.control_number::text, a.status::text
        FROM public.applications a, q
        WHERE upper(a.control_number) = q.v OR upper(a.reference_number) = q.v
        LIMIT 1
    )
    UNION ALL
    (
        SELECT 'ACNHS-ADM-DEMO-9000001', 'ACNHS-CTRL-9000001', 'ENROLLED'
        FROM q
        WHERE q.v IN ('ACNHS-CTRL-9000001', 'ACNHS-ADM-DEMO-9000001')
          AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE upper(a.control_number) = q.v OR upper(a.reference_number) = q.v)
    );
$$;

REVOKE ALL ON FUNCTION public.verify_application(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_application(text) TO anon, authenticated, service_role;
