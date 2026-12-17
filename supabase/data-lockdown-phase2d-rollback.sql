-- Rollback of phase 2D (supabase/data-lockdown-phase2d.sql). Generated from the live grants and policies before 2D.
begin;
drop policy if exists "Public can join the waiting list" on public.registrations;
drop policy if exists "Public read active alerts" on public.portal_alerts;
drop function if exists public.waitlist_link(uuid, text);
drop function if exists public.waitlist_answer(uuid, text, text);
revoke all on public.class_join_links from anon;
grant delete, insert, references, select, trigger, truncate, update on public.class_join_links to anon;
revoke all on public.class_join_links from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.class_join_links to authenticated;
revoke all on public.cold_call_responses from anon;
grant delete, insert, references, select, trigger, truncate, update on public.cold_call_responses to anon;
revoke all on public.cold_call_responses from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cold_call_responses to authenticated;
revoke all on public.cold_call_sessions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.cold_call_sessions to anon;
revoke all on public.cold_call_sessions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cold_call_sessions to authenticated;
revoke all on public.group_course_schedule from anon;
grant delete, insert, references, select, trigger, truncate, update on public.group_course_schedule to anon;
revoke all on public.group_course_schedule from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.group_course_schedule to authenticated;
revoke all on public.invoices from anon;
grant delete, insert, references, select, trigger, truncate, update on public.invoices to anon;
revoke all on public.invoices from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.invoices to authenticated;
revoke all on public.module_progress from anon;
grant delete, insert, references, select, trigger, truncate, update on public.module_progress to anon;
revoke all on public.module_progress from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.module_progress to authenticated;
revoke all on public.portal_alert_impressions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alert_impressions to anon;
revoke all on public.portal_alert_impressions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alert_impressions to authenticated;
revoke all on public.portal_alert_responses from anon;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alert_responses to anon;
revoke all on public.portal_alert_responses from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alert_responses to authenticated;
revoke all on public.portal_alerts from anon;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alerts to anon;
revoke all on public.portal_alerts from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.portal_alerts to authenticated;
revoke all on public.profile_update_requests from anon;
grant delete, insert, references, select, trigger, truncate, update on public.profile_update_requests to anon;
revoke all on public.profile_update_requests from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.profile_update_requests to authenticated;
revoke all on public.published_notes from anon;
grant delete, insert, references, select, trigger, truncate, update on public.published_notes to anon;
revoke all on public.published_notes from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.published_notes to authenticated;
revoke all on public.registrations from anon;
grant delete, insert, references, select, trigger, truncate, update on public.registrations to anon;
revoke all on public.registrations from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.registrations to authenticated;
revoke all on public.saved_test_sessions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.saved_test_sessions to anon;
revoke all on public.saved_test_sessions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.saved_test_sessions to authenticated;
revoke all on public.teacher_sessions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.teacher_sessions to anon;
revoke all on public.teacher_sessions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.teacher_sessions to authenticated;
revoke all on public.test_attempts from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_attempts to anon;
revoke all on public.test_attempts from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_attempts to authenticated;
revoke all on public.test_configs from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_configs to anon;
revoke all on public.test_configs from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_configs to authenticated;
revoke all on public.test_grade_history from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_grade_history to anon;
revoke all on public.test_grade_history from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_grade_history to authenticated;
revoke all on public.test_questions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_questions to anon;
revoke all on public.test_questions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_questions to authenticated;
revoke all on public.test_subjects from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_subjects to anon;
revoke all on public.test_subjects from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_subjects to authenticated;
revoke all on public.test_topics from anon;
grant delete, insert, references, select, trigger, truncate, update on public.test_topics to anon;
revoke all on public.test_topics from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.test_topics to authenticated;
revoke all on public.video_call_activity_log from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_activity_log to anon;
revoke all on public.video_call_activity_log from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_activity_log to authenticated;
revoke all on public.video_call_chat from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_chat to anon;
revoke all on public.video_call_chat from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_chat to authenticated;
revoke all on public.video_call_lobby from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_lobby to anon;
revoke all on public.video_call_lobby from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_lobby to authenticated;
revoke all on public.video_call_participants from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_participants to anon;
revoke all on public.video_call_participants from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_participants to authenticated;
revoke all on public.video_call_sessions from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_sessions to anon;
revoke all on public.video_call_sessions from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_call_sessions to authenticated;
revoke all on public.video_library from anon;
grant delete, insert, references, select, trigger, truncate, update on public.video_library to anon;
revoke all on public.video_library from authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.video_library to authenticated;
drop policy if exists "admin_delete_class_links" on public.class_join_links;
create policy "admin_delete_class_links" on public.class_join_links as permissive for delete to anon
  using (true);
drop policy if exists "admin_insert_class_links" on public.class_join_links;
create policy "admin_insert_class_links" on public.class_join_links as permissive for insert to anon
  with check (true);
drop policy if exists "admin_update_class_links" on public.class_join_links;
create policy "admin_update_class_links" on public.class_join_links as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "anon_select_active_links" on public.class_join_links;
create policy "anon_select_active_links" on public.class_join_links as permissive for select to anon
  using (true);
drop policy if exists "anon_all_cold_call_responses" on public.cold_call_responses;
create policy "anon_all_cold_call_responses" on public.cold_call_responses as permissive for all to anon
  using (true)
  with check (true);
drop policy if exists "anon_all_cold_call_sessions" on public.cold_call_sessions;
create policy "anon_all_cold_call_sessions" on public.cold_call_sessions as permissive for all to anon
  using (true)
  with check (true);
drop policy if exists "Allow anon to delete group_course_schedule" on public.group_course_schedule;
create policy "Allow anon to delete group_course_schedule" on public.group_course_schedule as permissive for delete to anon
  using (true);
drop policy if exists "Allow anon to insert group_course_schedule" on public.group_course_schedule;
create policy "Allow anon to insert group_course_schedule" on public.group_course_schedule as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anon to read group_course_schedule" on public.group_course_schedule;
create policy "Allow anon to read group_course_schedule" on public.group_course_schedule as permissive for select to anon
  using (true);
drop policy if exists "Allow anon to update group_course_schedule" on public.group_course_schedule;
create policy "Allow anon to update group_course_schedule" on public.group_course_schedule as permissive for update to anon
  using (true);
drop policy if exists "Allow anon update invoices" on public.invoices;
create policy "Allow anon update invoices" on public.invoices as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "Allow anonymous delete invoices" on public.invoices;
create policy "Allow anonymous delete invoices" on public.invoices as permissive for delete to anon
  using (true);
drop policy if exists "Allow anonymous insert invoices" on public.invoices;
create policy "Allow anonymous insert invoices" on public.invoices as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anonymous select invoices" on public.invoices;
create policy "Allow anonymous select invoices" on public.invoices as permissive for select to anon
  using (true);
drop policy if exists "Allow anonymous update invoices" on public.invoices;
create policy "Allow anonymous update invoices" on public.invoices as permissive for update to anon
  using (true);
drop policy if exists "anon can upsert own progress" on public.module_progress;
create policy "anon can upsert own progress" on public.module_progress as permissive for all to anon
  using (true)
  with check (true);
drop policy if exists "Admin can read impressions" on public.portal_alert_impressions;
create policy "Admin can read impressions" on public.portal_alert_impressions as permissive for select to anon
  using (true);
drop policy if exists "Allow anon insert impressions" on public.portal_alert_impressions;
create policy "Allow anon insert impressions" on public.portal_alert_impressions as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anon read own impressions" on public.portal_alert_impressions;
create policy "Allow anon read own impressions" on public.portal_alert_impressions as permissive for select to anon
  using (true);
drop policy if exists "Students can insert own impressions" on public.portal_alert_impressions;
create policy "Students can insert own impressions" on public.portal_alert_impressions as permissive for insert to anon
  with check (true);
drop policy if exists "Admin can read responses" on public.portal_alert_responses;
create policy "Admin can read responses" on public.portal_alert_responses as permissive for select to anon
  using (true);
drop policy if exists "Students can insert own responses" on public.portal_alert_responses;
create policy "Students can insert own responses" on public.portal_alert_responses as permissive for insert to anon
  with check (true);
drop policy if exists "Admin full access to alerts" on public.portal_alerts;
create policy "Admin full access to alerts" on public.portal_alerts as permissive for all to anon
  using (true)
  with check (true);
drop policy if exists "Allow anonymous insert" on public.profile_update_requests;
create policy "Allow anonymous insert" on public.profile_update_requests as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anonymous select" on public.profile_update_requests;
create policy "Allow anonymous select" on public.profile_update_requests as permissive for select to anon
  using (true);
drop policy if exists "Allow anonymous update" on public.profile_update_requests;
create policy "Allow anonymous update" on public.profile_update_requests as permissive for update to anon
  using (true);
drop policy if exists "Allow anonymous to manage published notes" on public.published_notes;
create policy "Allow anonymous to manage published notes" on public.published_notes as permissive for all to anon
  using (true);
drop policy if exists "Allow anonymous to read published notes" on public.published_notes;
create policy "Allow anonymous to read published notes" on public.published_notes as permissive for select to anon
  using (true);
drop policy if exists "Allow anonymous read registrations" on public.registrations;
create policy "Allow anonymous read registrations" on public.registrations as permissive for select to anon
  using (true);
drop policy if exists "Public can delete registrations" on public.registrations;
create policy "Public can delete registrations" on public.registrations as permissive for delete to anon
  using (true);
drop policy if exists "Public can read registrations" on public.registrations;
create policy "Public can read registrations" on public.registrations as permissive for select to anon
  using (true);
drop policy if exists "Public can submit registrations" on public.registrations;
create policy "Public can submit registrations" on public.registrations as permissive for insert to anon
  with check (true);
drop policy if exists "Public can update registrations" on public.registrations;
create policy "Public can update registrations" on public.registrations as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "owner_delete" on public.saved_test_sessions;
create policy "owner_delete" on public.saved_test_sessions as permissive for delete to anon, authenticated
  using ((student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text))));
drop policy if exists "owner_insert" on public.saved_test_sessions;
create policy "owner_insert" on public.saved_test_sessions as permissive for insert to anon, authenticated
  with check (((student_id IS NOT NULL) AND (student_id <> 'guest'::text) AND (student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)))));
drop policy if exists "owner_select" on public.saved_test_sessions;
create policy "owner_select" on public.saved_test_sessions as permissive for select to anon, authenticated
  using ((student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text))));
drop policy if exists "owner_update" on public.saved_test_sessions;
create policy "owner_update" on public.saved_test_sessions as permissive for update to anon, authenticated
  using ((student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text))));
drop policy if exists "sts_delete_own_role" on public.saved_test_sessions;
create policy "sts_delete_own_role" on public.saved_test_sessions as permissive for delete to anon
  using (((student_id = ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)) AND (user_role = COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text))));
drop policy if exists "sts_insert_own_role" on public.saved_test_sessions;
create policy "sts_insert_own_role" on public.saved_test_sessions as permissive for insert to anon
  with check (((student_id = ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)) AND (user_role = COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text))));
drop policy if exists "sts_select_own_role" on public.saved_test_sessions;
create policy "sts_select_own_role" on public.saved_test_sessions as permissive for select to anon
  using (((student_id = ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)) AND (user_role = COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text))));
drop policy if exists "sts_update_own_role" on public.saved_test_sessions;
create policy "sts_update_own_role" on public.saved_test_sessions as permissive for update to anon
  using (((student_id = ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)) AND (user_role = COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text))))
  with check (((student_id = ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)) AND (user_role = COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text))));
drop policy if exists "Allow anonymous create sessions" on public.teacher_sessions;
create policy "Allow anonymous create sessions" on public.teacher_sessions as permissive for insert to anon
  with check (true);
drop policy if exists "Allow anonymous delete sessions" on public.teacher_sessions;
create policy "Allow anonymous delete sessions" on public.teacher_sessions as permissive for delete to anon
  using (true);
drop policy if exists "Allow anonymous read active sessions" on public.teacher_sessions;
create policy "Allow anonymous read active sessions" on public.teacher_sessions as permissive for select to anon
  using ((is_active = true));
drop policy if exists "Allow anonymous update sessions" on public.teacher_sessions;
create policy "Allow anonymous update sessions" on public.teacher_sessions as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "ts_teacher_insert" on public.teacher_sessions;
create policy "ts_teacher_insert" on public.teacher_sessions as permissive for insert to anon
  with check ((COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text) = ANY (ARRAY['teacher'::text, 'admin'::text, 'superadmin'::text, 'instructor'::text])));
drop policy if exists "ts_teacher_select" on public.teacher_sessions;
create policy "ts_teacher_select" on public.teacher_sessions as permissive for select to anon
  using (((COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text) = ANY (ARRAY['teacher'::text, 'admin'::text, 'superadmin'::text, 'instructor'::text])) OR ((COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text) = 'student'::text) AND (is_active = true))));
drop policy if exists "ts_teacher_update" on public.teacher_sessions;
create policy "ts_teacher_update" on public.teacher_sessions as permissive for update to anon
  using ((COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text) = ANY (ARRAY['teacher'::text, 'admin'::text, 'superadmin'::text, 'instructor'::text])))
  with check ((COALESCE(((current_setting('request.headers'::text, true))::json ->> 'x-owner-role'::text), 'student'::text) = ANY (ARRAY['teacher'::text, 'admin'::text, 'superadmin'::text, 'instructor'::text])));
drop policy if exists "Anyone can submit test attempts" on public.test_attempts;
create policy "Anyone can submit test attempts" on public.test_attempts as permissive for insert to public
  with check (true);
drop policy if exists "Users can view own test attempts" on public.test_attempts;
create policy "Users can view own test attempts" on public.test_attempts as permissive for select to public
  using (true);
drop policy if exists "owner_insert" on public.test_attempts;
create policy "owner_insert" on public.test_attempts as permissive for insert to anon, authenticated
  with check (((student_id IS NOT NULL) AND (student_id <> 'guest'::text) AND (student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text)))));
drop policy if exists "owner_select" on public.test_attempts;
create policy "owner_select" on public.test_attempts as permissive for select to anon, authenticated
  using ((student_id = COALESCE(((auth.jwt())::json ->> 'email'::text), ((current_setting('request.headers'::text, true))::json ->> 'x-owner-id'::text))));
drop policy if exists "Anyone can view active test configs" on public.test_configs;
create policy "Anyone can view active test configs" on public.test_configs as permissive for select to public
  using ((is_active = true));
drop policy if exists "anon_all_test_grade_history" on public.test_grade_history;
create policy "anon_all_test_grade_history" on public.test_grade_history as permissive for all to anon
  using (true)
  with check (true);
drop policy if exists "Allow anonymous deletes from test_questions" on public.test_questions;
create policy "Allow anonymous deletes from test_questions" on public.test_questions as permissive for delete to public
  using (true);
drop policy if exists "Allow anonymous inserts into test_questions" on public.test_questions;
create policy "Allow anonymous inserts into test_questions" on public.test_questions as permissive for insert to public
  with check (true);
drop policy if exists "Allow anonymous updates to test_questions" on public.test_questions;
create policy "Allow anonymous updates to test_questions" on public.test_questions as permissive for update to public
  using (true)
  with check (true);
drop policy if exists "Anyone can view active test questions" on public.test_questions;
create policy "Anyone can view active test questions" on public.test_questions as permissive for select to public
  using ((is_active = true));
drop policy if exists "allow anon update is_flagged" on public.test_questions;
create policy "allow anon update is_flagged" on public.test_questions as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "Anyone can view active subjects" on public.test_subjects;
create policy "Anyone can view active subjects" on public.test_subjects as permissive for select to public
  using ((is_active = true));
drop policy if exists "Authenticated can manage subjects" on public.test_subjects;
create policy "Authenticated can manage subjects" on public.test_subjects as permissive for all to public
  using ((auth.role() = 'authenticated'::text));
drop policy if exists "Anyone can view active topics" on public.test_topics;
create policy "Anyone can view active topics" on public.test_topics as permissive for select to public
  using ((is_active = true));
drop policy if exists "Anyone can view published topics" on public.test_topics;
create policy "Anyone can view published topics" on public.test_topics as permissive for select to public
  using ((status = 'published'::text));
drop policy if exists "Authenticated can manage topics" on public.test_topics;
create policy "Authenticated can manage topics" on public.test_topics as permissive for all to public
  using ((auth.role() = 'authenticated'::text));
drop policy if exists "allow_anon_insert_activity" on public.video_call_activity_log;
create policy "allow_anon_insert_activity" on public.video_call_activity_log as permissive for insert to anon
  with check (true);
drop policy if exists "allow_anon_select_activity" on public.video_call_activity_log;
create policy "allow_anon_select_activity" on public.video_call_activity_log as permissive for select to anon
  using (true);
drop policy if exists "vcc_anon_insert" on public.video_call_chat;
create policy "vcc_anon_insert" on public.video_call_chat as permissive for insert to anon
  with check (true);
drop policy if exists "vcc_anon_select" on public.video_call_chat;
create policy "vcc_anon_select" on public.video_call_chat as permissive for select to anon
  using (true);
drop policy if exists "vcl_anon_delete" on public.video_call_lobby;
create policy "vcl_anon_delete" on public.video_call_lobby as permissive for delete to anon
  using (true);
drop policy if exists "vcl_anon_insert" on public.video_call_lobby;
create policy "vcl_anon_insert" on public.video_call_lobby as permissive for insert to anon
  with check (true);
drop policy if exists "vcl_anon_select" on public.video_call_lobby;
create policy "vcl_anon_select" on public.video_call_lobby as permissive for select to anon
  using (true);
drop policy if exists "vcl_anon_update" on public.video_call_lobby;
create policy "vcl_anon_update" on public.video_call_lobby as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "vcp_anon_insert" on public.video_call_participants;
create policy "vcp_anon_insert" on public.video_call_participants as permissive for insert to anon
  with check (true);
drop policy if exists "vcp_anon_select" on public.video_call_participants;
create policy "vcp_anon_select" on public.video_call_participants as permissive for select to anon
  using (true);
drop policy if exists "vcp_anon_update" on public.video_call_participants;
create policy "vcp_anon_update" on public.video_call_participants as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "vcs_anon_insert" on public.video_call_sessions;
create policy "vcs_anon_insert" on public.video_call_sessions as permissive for insert to anon
  with check (true);
drop policy if exists "vcs_anon_select" on public.video_call_sessions;
create policy "vcs_anon_select" on public.video_call_sessions as permissive for select to anon
  using (true);
drop policy if exists "vcs_anon_update" on public.video_call_sessions;
create policy "vcs_anon_update" on public.video_call_sessions as permissive for update to anon
  using (true)
  with check (true);
drop policy if exists "Admin can delete videos" on public.video_library;
create policy "Admin can delete videos" on public.video_library as permissive for delete to public
  using (true);
drop policy if exists "Admin can insert videos" on public.video_library;
create policy "Admin can insert videos" on public.video_library as permissive for insert to public
  with check (true);
drop policy if exists "Admin can update videos" on public.video_library;
create policy "Admin can update videos" on public.video_library as permissive for update to public
  using (true)
  with check (true);
drop policy if exists "Admin can view all videos" on public.video_library;
create policy "Admin can view all videos" on public.video_library as permissive for select to public
  using (true);
drop policy if exists "Students can view published videos" on public.video_library;
create policy "Students can view published videos" on public.video_library as permissive for select to public
  using (((is_published = true) AND ((group_access IS NULL) OR (group_access = '{}'::text[]) OR (EXISTS ( SELECT 1
   FROM students
  WHERE ((students.id = auth.uid()) AND (students.group_name = ANY (video_library.group_access))))))));
drop policy if exists "Students can view published videos (anon)" on public.video_library;
create policy "Students can view published videos (anon)" on public.video_library as permissive for select to public
  using (((is_published = true) AND (group_access IS NOT NULL) AND (group_access <> '{}'::text[])));
commit;
