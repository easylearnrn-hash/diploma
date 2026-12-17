-- Phase 2D: learning, finance, alert and video-call tables (see DATA-LOCKDOWN-SETUP.md). Idempotent.
-- Apply after the site and the Edge Functions (admin-data, create-payment-intent) of the same change are live.
--   private (gateway only): invoices, registrations, profile_update_requests, portal_alert_impressions, portal_alert_responses, module_progress, published_notes, test_attempts, saved_test_sessions, test_grade_history, cold_call_sessions, cold_call_responses, video_call_chat, video_call_activity_log
--     a waiting-list sign-up (insert into registrations) stays public; the e-mailed waiting-list link uses waitlist_link / waitlist_answer.
--   public read, gateway writes: video_call_sessions, video_call_participants, video_call_lobby, teacher_sessions, test_questions, video_library, test_subjects, test_topics, test_configs, group_course_schedule, portal_alerts, class_join_links
--     (reference data, live class links and call presence: the pages read them directly and get live updates)
-- Rollback: supabase/data-lockdown-phase2d-rollback.sql

begin;

-- ── private tables: no access with the public key ─────────────────────────────────────────────────────────────────────
do $$ declare p record; begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and tablename = any(array['invoices','registrations','profile_update_requests','portal_alert_impressions','portal_alert_responses','module_progress','published_notes','test_attempts','saved_test_sessions','test_grade_history','cold_call_sessions','cold_call_responses','video_call_chat','video_call_activity_log'])
    and (roles && array['anon', 'authenticated', 'public']::name[]) and policyname <> 'Public can join the waiting list' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
revoke all on public.invoices from anon, authenticated;
revoke all on public.registrations from anon, authenticated;
revoke all on public.profile_update_requests from anon, authenticated;
revoke all on public.portal_alert_impressions from anon, authenticated;
revoke all on public.portal_alert_responses from anon, authenticated;
revoke all on public.module_progress from anon, authenticated;
revoke all on public.published_notes from anon, authenticated;
revoke all on public.test_attempts from anon, authenticated;
revoke all on public.saved_test_sessions from anon, authenticated;
revoke all on public.test_grade_history from anon, authenticated;
revoke all on public.cold_call_sessions from anon, authenticated;
revoke all on public.cold_call_responses from anon, authenticated;
revoke all on public.video_call_chat from anon, authenticated;
revoke all on public.video_call_activity_log from anon, authenticated;

-- waiting list: the public sign-up form only inserts a new, unanswered registration
grant insert (full_name, date_of_birth, email, phone, education_level, preferred_start_date, status) on public.registrations to anon, authenticated;
drop policy if exists "Public can join the waiting list" on public.registrations;
create policy "Public can join the waiting list" on public.registrations for insert to anon, authenticated
  with check (coalesce(status, 'pending') = 'pending');

-- the e-mailed waiting-list link: id + token, checked here; the table itself stays private
create or replace function public.waitlist_link(p_id uuid, p_token text)
returns table (id uuid, full_name text, status text, wl_response text)
language sql stable security definer set search_path = public as $$
  select r.id, r.full_name, r.status, r.wl_response from public.registrations r
  where r.id = p_id and length(coalesce(p_token, '')) >= 8 and r.wl_response_token = p_token
$$;
create or replace function public.waitlist_answer(p_id uuid, p_token text, p_answer text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if upper(coalesce(p_answer, '')) not in ('YES', 'NO') or length(coalesce(p_token, '')) < 8 then return false; end if;
  update public.registrations set wl_response = upper(p_answer), status = case when upper(p_answer) = 'YES' then 'contacted' else 'rejected' end
   where id = p_id and wl_response_token = p_token and wl_response is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.waitlist_link(uuid, text), public.waitlist_answer(uuid, text, text) from public;
grant execute on function public.waitlist_link(uuid, text), public.waitlist_answer(uuid, text, text) to anon, authenticated;

-- ── public-read tables: read only with the public key ─────────────────────────────────────────────────────────────────
do $$ declare p record; begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and tablename = any(array['video_call_sessions','video_call_participants','video_call_lobby','teacher_sessions','test_questions','video_library','test_subjects','test_topics','test_configs','group_course_schedule','portal_alerts','class_join_links'])
    and (roles && array['anon', 'authenticated', 'public']::name[]) and cmd <> 'SELECT' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
revoke all on public.video_call_sessions from anon, authenticated;
grant select on public.video_call_sessions to anon, authenticated;
revoke all on public.video_call_participants from anon, authenticated;
grant select on public.video_call_participants to anon, authenticated;
revoke all on public.video_call_lobby from anon, authenticated;
grant select on public.video_call_lobby to anon, authenticated;
revoke all on public.teacher_sessions from anon, authenticated;
grant select on public.teacher_sessions to anon, authenticated;
revoke all on public.test_questions from anon, authenticated;
grant select on public.test_questions to anon, authenticated;
revoke all on public.video_library from anon, authenticated;
grant select on public.video_library to anon, authenticated;
revoke all on public.test_subjects from anon, authenticated;
grant select on public.test_subjects to anon, authenticated;
revoke all on public.test_topics from anon, authenticated;
grant select on public.test_topics to anon, authenticated;
revoke all on public.test_configs from anon, authenticated;
grant select on public.test_configs to anon, authenticated;
revoke all on public.group_course_schedule from anon, authenticated;
grant select on public.group_course_schedule to anon, authenticated;
revoke all on public.portal_alerts from anon, authenticated;
grant select on public.portal_alerts to anon, authenticated;
revoke all on public.class_join_links from anon, authenticated;
grant select on public.class_join_links to anon, authenticated;

-- portal_alerts only had an "everything" policy: the portal and the homepage read the active alerts
drop policy if exists "Public read active alerts" on public.portal_alerts;
create policy "Public read active alerts" on public.portal_alerts for select to anon, authenticated using (is_active = true);

commit;
