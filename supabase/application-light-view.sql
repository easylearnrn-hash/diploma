-- ==========================================
-- APPLICATION LIGHT VIEW (idempotent)
-- ==========================================
-- applications.payload also stores the uploaded documents and the applicant photo as base64 (up to ~10 MB per row).
-- Pages that only need the application's data (acceptance letter, ID card fields) read this view instead: the payload is
-- returned without those two keys, so the database decompresses it once and sends a few KB instead of megabytes.
-- (Selecting payload->>key for many keys decompresses the whole payload once per key: ~0.7 s for 20 keys on a 5 MB row.)
-- security_invoker: the caller's row-level security on public.applications applies unchanged.

CREATE OR REPLACE VIEW public.application_light
WITH (security_invoker = true) AS
SELECT
    a.id, a.reference_number, a.control_number, a.document_id, a.verification_hash, a.applicant_name, a.program, a.start_term,
    a.submission_date, a.status, a.status_updated_at, a.status_history, a.date_of_birth, a.email, a.institutional_email, a.card_number,
    a.payload - 'documents' - 'applicantPhoto' AS payload,
    a.username,
    a.phone
FROM public.applications a;

REVOKE ALL ON public.application_light FROM PUBLIC;
GRANT SELECT ON public.application_light TO anon, authenticated, service_role;

-- The documents of an application without the files themselves: a file embedded in the application (up to ~7 MB together) is listed with
-- "stored": true and "at": its place in payload.documents, and read one at a time when somebody opens it.
CREATE OR REPLACE VIEW public.application_documents
WITH (security_invoker = true) AS
SELECT
    a.id,
    a.uploaded_documents,
    CASE WHEN jsonb_typeof(d.documents) = 'array' THEN (
        SELECT jsonb_agg(CASE WHEN jsonb_typeof(e.doc) = 'object'
            THEN (e.doc - 'data') || jsonb_build_object('stored', COALESCE(e.doc ->> 'data', '') <> '', 'at', e.place - 1)
            ELSE e.doc END ORDER BY e.place)
        FROM jsonb_array_elements(d.documents) WITH ORDINALITY AS e(doc, place)
    ) ELSE d.documents END AS documents
FROM public.applications a
CROSS JOIN LATERAL (SELECT a.payload -> 'documents' AS documents OFFSET 0) d;

REVOKE ALL ON public.application_documents FROM PUBLIC;
GRANT SELECT ON public.application_documents TO anon, authenticated, service_role;
