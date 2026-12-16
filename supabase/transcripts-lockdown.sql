-- ==========================================
-- TRANSCRIPT VERIFICATION LOCKDOWN (idempotent)
-- ==========================================
-- Before: anyone with the public key could read every transcript record (incl. date of birth and GPA), insert records marked
-- 'valid' (forging a transcript that passes the QR check) and flip a revoked record back to valid.
-- After:
--   * only the service role (Edge Function portal-auth, action transcript-codes) can create or change records
--   * the public check is a single function that answers for one exact code and returns only what the verification page shows
--   * the duplicate rows the portal used to write on every page load are removed (newest per student and layout kept)

-- 1) Remove every browser-facing policy and privilege
DO $$
DECLARE p record;
BEGIN
    FOR p IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'transcripts' AND policyname <> 'Service role can manage transcripts'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.transcripts', p.policyname);
    END LOOP;
END$$;

REVOKE ALL ON public.transcripts FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.transcripts TO service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'transcripts' AND policyname = 'Service role can manage transcripts'
    ) THEN
        CREATE POLICY "Service role can manage transcripts" ON public.transcripts
            FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
END$$;

-- Some enrolled students have no date of birth on file; the record is still issued
ALTER TABLE public.transcripts ALTER COLUMN date_of_birth DROP NOT NULL;

-- 2) Public verification: exact code only, no listing, no DOB/GPA/credits/student ID
CREATE OR REPLACE FUNCTION public.verify_transcript(p_code text)
RETURNS TABLE (verification_code text, status text, student_name text, program text, issue_date date, transcript_type text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT t.verification_code, t.status, t.student_name, t.program, t.issue_date, t.transcript_type
    FROM public.transcripts t
    WHERE p_code IS NOT NULL
      AND length(p_code) BETWEEN 6 AND 80
      AND upper(t.verification_code) = upper(trim(p_code))
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.verify_transcript(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_transcript(text) TO anon, authenticated, service_role;

-- 3) One record per student and layout (the old portal inserted three new rows on every visit, none of which was ever printed)
DELETE FROM public.transcripts t
USING (
    SELECT id, row_number() OVER (PARTITION BY student_id, transcript_type ORDER BY created_at DESC NULLS LAST, id) AS rn
    FROM public.transcripts
) d
WHERE t.id = d.id AND d.rn > 1;
