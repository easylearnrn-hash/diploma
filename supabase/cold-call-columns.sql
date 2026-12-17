-- Cold-call answers: test.html records question_id and selected_answer, and student-dashboard.html reads them, but the table never had
-- these columns, so every answer failed to save (and the dashboard query failed). Idempotent.
alter table public.cold_call_responses add column if not exists question_id text;
alter table public.cold_call_responses add column if not exists selected_answer text;
