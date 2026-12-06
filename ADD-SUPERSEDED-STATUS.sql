-- Allow the "superseded" document status (a revised document has been issued).
-- Idempotent: safe to run more than once. Run in the Supabase SQL Editor.

DO $$
DECLARE
  con RECORD;
BEGIN
  -- transcripts: valid / invalid / revoked / superseded
  FOR con IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.transcripts'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.transcripts DROP CONSTRAINT %I', con.conname);
  END LOOP;
  ALTER TABLE public.transcripts
    ADD CONSTRAINT transcripts_status_check
    CHECK (status IN ('valid', 'invalid', 'revoked', 'superseded'));

  -- certificates: valid / revoked / superseded
  IF to_regclass('public.certificates') IS NOT NULL THEN
    FOR con IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.certificates'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.certificates DROP CONSTRAINT %I', con.conname);
    END LOOP;
    ALTER TABLE public.certificates
      ADD CONSTRAINT certificates_status_check
      CHECK (status IN ('valid', 'revoked', 'superseded'));
  END IF;
END $$;
