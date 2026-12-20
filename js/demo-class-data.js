/*
 * ACNHS demo class — sample data for the demonstration student's live class (test@acnhs.am).
 *
 * Loaded by the class pages (videocall-student.html, Videocall.html) and the attendance report (attendance.html), right after
 * js/supabase-config.js. Does nothing unless the demo session is active (js/demo-student.js answers every database request then).
 * Adds: today's live class, five past class sessions with attendance and activity history, chat, and saved name-banner overlays.
 * All people and records are fictional; the videos and ID photos are in assets/demo-class (see CREDITS.txt there).
 */
(function () {
  'use strict';
  if (!window.ACNHS_DEMO || typeof acnhsDemoActive !== 'function' || !acnhsDemoActive()) return;
  const D = window.ACNHS_DEMO;
  const T = D.tables;
  const NOW = Date.now();
  const MIN = 60000;
  const iso = (t) => new Date(t).toISOString();

  const CODE = 'ACNHS-DEMO01';
  const SESSION_ID = 'demo-session-nurs201';
  const COURSE = 'NURS 201 — Fundamentals of Nursing';
  const instructor = { id: 'demo-instructor', name: 'Dr. Anahit Grigoryan', role: 'Instructor', email: 'a.grigoryan@acnhs.am',
    video: 'instructor.mp4', banner: { title: 'Dr. Anahit Grigoryan', subtitle: 'Clinical Instructor · Nursing Fundamentals' } };
  const students = [
    ['demo-s01', 'Ani Petrosyan'], ['demo-s02', 'Davit Hakobyan'], ['demo-s03', 'Mariam Sargsyan'], ['demo-s04', 'Narek Avetisyan'],
    ['demo-s05', 'Tigran Harutyunyan'], ['demo-s06', 'Lilit Karapetyan'], ['demo-s07', 'Gor Manukyan'], ['demo-s08', 'Sona Mkrtchyan'],
    ['demo-s09', 'Arman Poghosyan'], ['demo-s10', 'Hayk Baghdasaryan'],
  ].map(([id, name], i) => {
    const n = String(i + 1).padStart(2, '0');
    const [first, last] = name.toLowerCase().split(' ');
    return { id, name, role: 'Student', email: `${first[0]}.${last}@acnhs.am`, video: `student-${n}.mp4`, photo: `assets/demo-class/photo-${n}.jpg` };
  });
  // the demonstration student themself
  const visitor = { id: String(D.account.studentId), name: D.account.name, role: 'Student', email: D.account.email, video: null, photo: 'assets/test@acnhs.am.jpg' };

  // a fixed pseudo-random sequence, so the sample history looks the same on every visit
  let seed = 20261220;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

  let rowN = 0;
  const logs = [], participants = [], sessions = [], chat = [];
  const log = (sess, who, t, event_type, detail) => logs.push({ id: `demo-log-${++rowN}`, ts: iso(t), session_id: sess.session_id, session_code: sess.room_code,
    session_name: sess.room_name, user_id: who.id, user_name: who.name, user_role: who.role, event_type, ...(detail ? { detail } : {}) });

  // ── Past sessions (newest first): who came, when they left, and what they did ──
  const day = (daysAgo, hour) => { const d = new Date(NOW); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 0, 0, 0); return d.getTime(); };
  const PAST = [
    [2, 10, 'NURS 201 — Infection Control & Hand Hygiene'],
    [5, 10, 'NURS 201 — Medication Administration Basics'],
    [7, 14, 'NURS 105 — The Cardiovascular System'],
    [9, 10, 'NURS 201 — Patient Safety & Fall Prevention'],
    [12, 14, 'NURS 105 — The Respiratory System'],
  ];
  PAST.forEach(([daysAgo, hour, name], si) => {
    const start = day(daysAgo, hour), length = 90 * MIN, end = start + length;
    const sess = { id: `demo-call-past-${si}`, session_id: `demo-session-past-${si}`, room_code: `ACNHS-PAST0${si + 1}`, room_name: name,
      status: 'ended', host_user_id: instructor.id, host_name: instructor.name, host_role: 'Instructor',
      created_at: iso(start - 2 * MIN), started_at: iso(start - 2 * MIN), ended_at: iso(end) };
    sessions.push(sess);
    log(sess, instructor, start - 2 * MIN, 'session_started');
    log(sess, instructor, start - 2 * MIN + 4000, 'joined');
    log(sess, instructor, start - MIN, 'camera_on');
    const people = [visitor, ...students];
    // how engaged each student usually is (a few quiet ones, so the report shows every participation zone)
    const QUIET = { 'demo-s06': 0.35, 'demo-s10': 0.5, 'demo-s07': 0.7 };
    people.forEach((p, pi) => {
      const engaged = QUIET[p.id] || 1;
      if (rnd() < (engaged < 0.5 ? 0.3 : 0.1) && p !== visitor) return;   // absent
      const late = rnd() < 0.18 ? (4 + rnd() * 14) * MIN : rnd() * 3 * MIN;
      const early = rnd() < 0.12 ? (8 + rnd() * 25) * MIN : rnd() * 2 * MIN;
      const joined = start + late, left = end - early;
      const req = joined - 25000;
      log(sess, p, req, 'lobby_request');
      log(sess, instructor, req + 12000, 'admitted_student', `Admitted ${p.name} (${p.email})`);
      log(sess, p, joined, 'joined');
      log(sess, p, joined + 3000, 'camera_on');
      // speaking turns: unmute, speak, mute (a hand goes up before some of them)
      const turns = Math.round(engaged * (1 + rnd() * 3));
      for (let k = 0; k < turns; k++) {
        const t = joined + (8 + (k + rnd()) * (60 / Math.max(1, turns))) * MIN;
        if (t > left - 3 * MIN) break;
        const talk = (20 + rnd() * 70) * 1000;
        if (rnd() < 0.6) { log(sess, p, t - 50000, 'hand_raised'); log(sess, p, t - 6000, 'hand_lowered'); }
        log(sess, p, t, 'mic_on');
        log(sess, p, t + 1500, 'started_speaking');
        log(sess, p, t + 1500 + talk, 'stopped_speaking');
        log(sess, p, t + 4000 + talk, 'mic_off');
      }
      if (rnd() < 0.4) log(sess, p, joined + (5 + rnd() * 60) * MIN, 'chat_message');
      // camera breaks: short for most, long for the quiet ones
      if (rnd() < (engaged < 1 ? 0.7 : 0.2)) { const t = joined + (20 + rnd() * 30) * MIN; log(sess, p, t, 'camera_off'); log(sess, p, t + (engaged < 1 ? 18 + rnd() * 20 : 2 + rnd() * 6) * MIN, 'camera_on'); }
      // a dropped connection now and then: left and joined again a minute later
      if (rnd() < 0.08) { const t = joined + (30 + rnd() * 30) * MIN; log(sess, p, t, 'left'); log(sess, p, t + 70000, 'joined'); }
      log(sess, p, left, 'left');
      participants.push({ id: `demo-att-${si}-${pi}`, session_id: sess.session_id, participant_user_id: p.id, participant_name: p.name, participant_role: p.role,
        participant_email: p.email, joined_at: iso(joined), left_at: iso(left), is_present: false, total_duration_seconds: Math.round((left - joined) / 1000) });
    });
    log(sess, instructor, start + 30 * MIN, 'screen_on');
    log(sess, instructor, start + 52 * MIN, 'screen_off');
    log(sess, instructor, end, 'session_ended');
    log(sess, instructor, end + 2000, 'left');
    participants.push({ id: `demo-att-${si}-host`, session_id: sess.session_id, participant_user_id: instructor.id, participant_name: instructor.name, participant_role: 'Instructor',
      participant_email: instructor.email, joined_at: iso(start - 2 * MIN), left_at: iso(end + 2000), is_present: false, total_duration_seconds: Math.round((length + 2 * MIN) / 1000) });
  });

  // ── Today's live class (started 18 minutes ago; the instructor and ten students are in it) ──
  const liveStart = NOW - 18 * MIN;
  const live = { id: 'demo-call-live', session_id: SESSION_ID, room_code: CODE, room_name: COURSE, status: 'live',
    host_user_id: instructor.id, host_name: instructor.name, host_role: 'Instructor', created_at: iso(liveStart), started_at: iso(liveStart), ended_at: null };
  sessions.unshift(live);
  log(live, instructor, liveStart, 'session_started');
  [instructor, ...students].forEach((p, i) => {
    const joined = liveStart + (i ? 40000 + i * 36000 : 3000);
    if (i) { log(live, p, joined - 20000, 'lobby_request'); log(live, instructor, joined - 9000, 'admitted_student', `Admitted ${p.name} (${p.email})`); }
    log(live, p, joined, 'joined');
    log(live, p, joined + 2500, p.id === 'demo-s06' ? 'camera_off' : 'camera_on');
    participants.push({ id: `demo-att-live-${i}`, session_id: SESSION_ID, participant_user_id: p.id, participant_name: p.name, participant_role: p.role,
      participant_email: p.email, joined_at: iso(joined), left_at: null, is_present: true });
  });
  log(live, students[2], NOW - 9 * MIN, 'hand_raised');
  log(live, students[2], NOW - 8 * MIN, 'hand_lowered');
  log(live, instructor, NOW - 6 * MIN, 'screen_on');
  log(live, instructor, NOW - 3 * MIN, 'screen_off');
  const say = (p, message, minAgo) => chat.push({ id: `demo-chat-${chat.length + 1}`, session_id: SESSION_ID, session_code: CODE, user_id: p.id, user_name: p.name,
    user_role: p.role, message, sent_at: iso(NOW - minAgo * MIN) });
  say(instructor, 'Good morning, everyone. We start in a minute — please keep your microphones muted unless you are speaking.', 16);
  say(students[0], 'Good morning, Dr. Grigoryan!', 15.5);
  say(students[7], 'Good morning 👋', 15.2);
  say(instructor, 'Today: vital signs assessment — temperature, pulse, respirations, blood pressure and SpO₂.', 14);

  logs.sort((a, b) => (a.ts < b.ts ? -1 : 1));
  T.video_call_sessions = sessions;
  T.video_call_participants = participants;
  T.video_call_activity_log = logs;
  T.video_call_chat = chat;
  T.video_call_lobby = [];
  T.video_camera_off_images = [];
  // saved name banners the instructors can reuse (Set Overlay → Saved overlays)
  const preset = (n, name, title, subtitle, align) => ({ id: `demo-preset-${n}`, name, title, subtitle, title_align: align, logo: 'acnhs-seal',
    logo_scale: 9, logo_x: 3, logo_y: 5, created_at: iso(NOW - (30 - n) * 86400000), updated_at: iso(NOW - (30 - n) * 86400000) });
  T.video_overlay_presets = [
    preset(1, 'Dr. Anahit Grigoryan', 'Dr. Anahit Grigoryan', 'Clinical Instructor · Nursing Fundamentals', 'right'),
    preset(2, 'Prof. Armen Hovsepyan', 'Prof. Armen Hovsepyan', 'Anatomy & Physiology', 'right'),
    preset(3, 'Narine Abrahamyan, RN', 'Narine Abrahamyan, RN', 'Skills Laboratory Coordinator', 'left'),
    preset(4, 'Guest lecture', 'Guest Lecture', 'Yerevan Medical Centre', 'center'),
  ];

  D.classroom = { code: CODE, sessionId: SESSION_ID, course: COURSE, instructor, students, visitor };
})();
