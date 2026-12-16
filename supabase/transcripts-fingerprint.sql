-- ==========================================
-- TRANSCRIPT DOCUMENT FINGERPRINT (idempotent)
-- ==========================================
-- Every transcript record is bound to the academic record it was issued from:
--   content_hash          SHA-256 of the canonical academic record (student, programme, every course and transfer credit with
--                         its grade, cumulative credits and GPA), computed by the Edge Function portal-auth from the grade tables
--   document_fingerprint  SHA-256 of (verification code, layout, issue date, content_hash); printed at the foot of the transcript
--                         and carried in its QR code
-- The verification page sends the code together with the printed fingerprint. A fingerprint that does not match the record issued
-- under that code means the document was altered or assembled from another transcript. Revoked/superseded/invalid records keep
-- answering with their status, whatever fingerprint is given.

ALTER TABLE public.transcripts ADD COLUMN IF NOT EXISTS content_hash text;
ALTER TABLE public.transcripts ADD COLUMN IF NOT EXISTS document_fingerprint text;

-- integrity:  match         the fingerprint (at least its first 16 hex digits) matches the issued record
--             mismatch      a fingerprint was given and it does not match: the document has been altered
--             not_provided  only the code was checked
--             unbound       the record was issued before fingerprints existed
-- GPA, credits and the full fingerprint are returned only for a valid record whose fingerprint matched (the caller has shown it
-- holds the document), so the printed figures can be compared with the institutional record.
CREATE OR REPLACE FUNCTION public.verify_transcript_document(p_code text, p_fingerprint text DEFAULT NULL)
RETURNS TABLE (verification_code text, status text, student_name text, program text, issue_date date, transcript_type text,
               integrity text, cumulative_gpa numeric, total_credits numeric, fingerprint text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
    t  public.transcripts%ROWTYPE;
    fp text := upper(regexp_replace(coalesce(p_fingerprint, ''), '[^0-9A-Fa-f]', '', 'g'));
BEGIN
    IF p_code IS NULL OR length(p_code) NOT BETWEEN 6 AND 80 OR length(coalesce(p_fingerprint, '')) > 200 THEN
        RETURN;
    END IF;
    SELECT * INTO t FROM public.transcripts x WHERE upper(x.verification_code) = upper(trim(p_code)) LIMIT 1;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    verification_code := t.verification_code;
    status            := t.status;
    student_name      := t.student_name;
    program           := t.program;
    issue_date        := t.issue_date;
    transcript_type   := t.transcript_type;

    IF t.document_fingerprint IS NULL OR t.document_fingerprint = '' THEN
        integrity := 'unbound';
    ELSIF fp = '' THEN
        integrity := 'not_provided';
    ELSIF length(fp) >= 16 AND length(fp) <= 64 AND left(upper(t.document_fingerprint), length(fp)) = fp THEN
        integrity := 'match';
    ELSE
        integrity := 'mismatch';
    END IF;

    IF integrity = 'match' AND t.status = 'valid' THEN
        cumulative_gpa := t.cumulative_gpa;
        total_credits  := t.total_credits;
        fingerprint    := upper(t.document_fingerprint);
    END IF;
    RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_transcript_document(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_transcript_document(text, text) TO anon, authenticated, service_role;
