/*
 * ACNHS demo student — sample learning-hub content (courses, notes, homework materials, videos, announcements,
 * test platform, schedule, live class, forms). Loaded only for the test@acnhs.am demo session, after demo-student.js.
 * Every record here is fictional sample content; nothing is read from or written to the real database.
 */
(function (root) {
  'use strict';
  var D = root.ACNHS_DEMO;
  if (!D) return;
  var H = D.helpers, T = D.tables, A = D.account;
  var NOW = H.NOW, iso = H.iso, ts = H.ts, pad = H.pad, addDays = H.addDays;
  var DATA = {"q": [[0, "A nurse measures an adult client's resting heart rate at 48 beats per minute. What is the priority action?", ["Document the finding and continue routine care", "Assess for symptoms such as dizziness or syncope and notify the provider", "Encourage the client to walk the hallway", "Repeat the measurement in 24 hours"], "b", "A heart rate below 60 (bradycardia) may reduce cardiac output. The nurse assesses for symptoms and reports the finding to the provider."], [0, "Which respiratory rate is within the normal range for a healthy adult at rest?", ["8 breaths/min", "14 breaths/min", "28 breaths/min", "34 breaths/min"], "b", "The normal adult respiratory rate is 12–20 breaths per minute."], [0, "When measuring blood pressure, an incorrectly small cuff will most likely result in:", ["A falsely low reading", "A falsely high reading", "No change in the reading", "An unreliable pulse oximetry value"], "b", "A cuff that is too small does not compress the artery evenly and produces a falsely high reading."], [0, "Which finding is the most reliable indicator of a client's pain intensity?", ["The client's facial expression", "The nurse's observation of vital signs", "The client's self-report", "The family member's description"], "c", "Pain is subjective; the client's self-report is the most reliable indicator."], [0, "A client's oral temperature is 38.6 °C. Which action should the nurse take first?", ["Apply a cooling blanket immediately", "Reassess the temperature with a different thermometer and assess the client", "Withhold fluids", "Place the client in the Trendelenburg position"], "b", "Verify the measurement and assess the client for associated signs before selecting an intervention."], [1, "Which action is the single most effective way to prevent the spread of infection in a healthcare setting?", ["Wearing gloves for all contact", "Hand hygiene", "Using disinfectant wipes on charts", "Isolating all clients"], "b", "Hand hygiene is the most effective measure to prevent healthcare-associated infection."], [1, "A client is placed on airborne precautions. Which room is appropriate?", ["A semi-private room", "A negative-pressure single room", "A room with the door propped open", "Any private room with a fan"], "b", "Airborne precautions require a negative-pressure room with the door closed."], [1, "In which order should a nurse remove personal protective equipment?", ["Mask, gloves, gown", "Gloves, gown, then mask", "Gown, mask, gloves", "Gloves, mask, gown"], "b", "Remove the most contaminated items first: gloves, then gown, then mask, followed by hand hygiene."], [1, "A client at high risk for falls should have which intervention in place?", ["Bed rails raised on all four sides", "Call light within reach and bed in the lowest position", "Restraints applied as needed", "Door closed for privacy"], "b", "Keep the call light in reach and the bed low; raising all four rails is a restraint and increases injury risk."], [1, "Which statement by a nursing student about standard precautions indicates correct understanding?", ["\"They apply only to clients with known infections.\"", "\"They apply to all clients regardless of diagnosis.\"", "\"They are used only in surgery.\"", "\"They replace hand hygiene.\""], "b", "Standard precautions apply to the care of all clients."], [2, "Which component of SBAR does the statement \"The client's blood pressure has dropped from 130/80 to 92/58\" represent?", ["Situation", "Background", "Assessment", "Recommendation"], "a", "The Situation states what is happening now, including the current problem."], [2, "Which entry is an example of objective documentation?", ["\"Client seems anxious\"", "\"Client states, 'I am worried'; pulse 104, restless\"", "\"Client is difficult\"", "\"Client appears to be in pain\""], "b", "Objective documentation records measurable and observable data, and direct quotes."], [2, "A nurse makes an error in a paper chart entry. What is the correct action?", ["Erase the entry and rewrite it", "Draw a single line through the error, write 'error', initial and date", "Use correction fluid", "Remove the page and replace it"], "b", "A single line, the word 'error', and the nurse's initials and date preserve the legal record."], [2, "Which communication technique encourages a client to expand on feelings?", ["Asking closed questions", "Using open-ended questions", "Giving reassurance", "Changing the subject"], "b", "Open-ended questions invite the client to elaborate."], [2, "Informed consent is valid only when the client:", ["Has signed the form", "Is given adequate information and is competent and free of coercion", "Is over 65", "Has a family member present"], "b", "Valid consent requires adequate information, capacity and voluntariness."], [3, "A prescriber orders 750 mg of a drug. The tablets available are 250 mg each. How many tablets should the nurse give?", ["2", "3", "4", "5"], "b", "750 mg ÷ 250 mg = 3 tablets."], [3, "Which is one of the 'rights' of medication administration?", ["Right nurse", "Right documentation", "Right color", "Right pharmacy"], "b", "The rights include client, drug, dose, route, time and documentation."], [3, "A nurse must administer 1,000 mL of IV fluid over 8 hours. At what rate (mL/hour) should the pump be set?", ["100 mL/hour", "125 mL/hour", "150 mL/hour", "200 mL/hour"], "b", "1,000 mL ÷ 8 hours = 125 mL/hour."], [3, "Before administering a medication, the nurse finds the client has a documented allergy to it. What should the nurse do first?", ["Give half the dose", "Withhold the medication and notify the prescriber", "Give it with an antihistamine", "Ask the client to sign a waiver"], "b", "Hold the drug and contact the prescriber; do not administer a medication the client is allergic to."], [3, "Which site is preferred for an intramuscular injection in an adult?", ["Dorsogluteal", "Ventrogluteal", "Biceps", "Abdomen"], "b", "The ventrogluteal site is deep, away from major nerves and vessels."], [4, "A client receiving a beta blocker has a heart rate of 52. What should the nurse do before administering the dose?", ["Give the dose as ordered", "Hold the dose and notify the prescriber", "Double the dose", "Give the dose with food"], "b", "Beta blockers lower the heart rate; hold and notify when the rate is below the ordered parameter."], [4, "Which laboratory value should be monitored for a client taking a loop diuretic?", ["Potassium", "Calcium only", "Hemoglobin A1c", "Bilirubin"], "a", "Loop diuretics cause potassium loss; monitor serum potassium."], [4, "A client taking an ACE inhibitor reports a persistent dry cough. This is:", ["An allergic reaction requiring epinephrine", "A common adverse effect to report to the provider", "A sign of overdose", "Expected and always harmless"], "b", "A dry cough is a common adverse effect; the provider may change the medication."], [4, "Which instruction is most important for a client taking warfarin?", ["Take with grapefruit juice", "Maintain a consistent intake of vitamin K–rich foods", "Double the dose after a missed one", "Avoid all vegetables"], "b", "Consistency in vitamin K intake keeps the INR stable."], [4, "Nitroglycerin sublingual tablets should be stored:", ["In a clear plastic bag", "In the original dark glass container", "In the refrigerator", "In a pill organizer"], "b", "Nitroglycerin is light- and air-sensitive and should stay in its original dark container."], [5, "Which finding is most consistent with left-sided heart failure?", ["Peripheral edema", "Crackles in the lungs", "Jugular vein distention", "Hepatomegaly"], "b", "Left-sided failure causes pulmonary congestion, producing crackles and dyspnea."], [5, "A client with chest pain is suspected of having an MI. What is the priority nursing action?", ["Obtain a 12-lead ECG and notify the provider", "Provide a clear-liquid diet", "Encourage ambulation", "Offer a back massage"], "a", "Rapid ECG and provider notification are priorities for suspected acute coronary syndrome."], [5, "Which position is best for a client with acute pulmonary edema?", ["Supine", "High Fowler's position", "Trendelenburg", "Left side-lying"], "b", "High Fowler's position reduces venous return and eases breathing."], [5, "A client's ECG shows ventricular fibrillation and the client is unresponsive. What is the priority?", ["Administer oral medication", "Begin CPR and defibrillate as soon as possible", "Place in recovery position", "Obtain a blood glucose"], "b", "Ventricular fibrillation is a lethal rhythm requiring immediate CPR and defibrillation."], [5, "Which dietary teaching is appropriate for a client with hypertension?", ["Increase sodium intake", "Reduce sodium and saturated fat intake", "Avoid all fruits", "Eat large meals late at night"], "b", "Reducing sodium and saturated fat helps lower blood pressure."], [6, "A client with COPD is receiving oxygen. Which flow rate is generally safest to avoid suppressing the respiratory drive?", ["15 L/min by mask", "1–2 L/min by nasal cannula", "10 L/min by non-rebreather", "Room air only"], "b", "Low-flow oxygen (1–2 L/min) is used in COPD to avoid suppressing the hypoxic drive."], [6, "Which assessment finding indicates a client's airway obstruction is worsening?", ["Clear speech", "Stridor", "Pink mucous membranes", "Normal oxygen saturation"], "b", "Stridor is a high-pitched sound that signals partial upper-airway obstruction."], [6, "The best method to verify correct placement of a nasogastric tube before feeding is:", ["Auscultating air over the stomach only", "Radiographic confirmation", "Asking the client to speak", "Observing for bubbling in water"], "b", "An x-ray is the gold standard for confirming NG tube placement."], [6, "Which action promotes effective use of an incentive spirometer?", ["Inhale quickly and hold for one second", "Inhale slowly and deeply and hold for 3–5 seconds", "Exhale forcefully into the device", "Use it once daily"], "b", "Slow, deep inhalation with a breath-hold expands the alveoli and prevents atelectasis."], [6, "A client has a pulse oximetry reading of 86% on room air. What should the nurse do first?", ["Document and reassess in 4 hours", "Apply oxygen and assess respiratory status", "Encourage fluids", "Remove the probe"], "b", "A low saturation requires prompt oxygen and a focused respiratory assessment."]], "topics": [["Vital Signs & Assessment", "Fundamentals of Nursing"], ["Infection Control & Safety", "Fundamentals of Nursing"], ["Communication & Documentation", "Fundamentals of Nursing"], ["Medication Safety & Calculations", "Pharmacology"], ["Cardiovascular Drugs", "Pharmacology"], ["Cardiovascular Nursing", "Medical-Surgical Nursing"], ["Respiratory Nursing", "Medical-Surgical Nursing"]], "noteIds": {"Fundamentals": ["note_1", "note_2", "note_3", "note_4", "note_5", "note_6", "note_7", "note_8", "note_9", "note_10", "note_11", "note_12", "note_13", "note_14", "note_15", "note_16", "note_17", "note_18", "note_19", "note_20", "note_21", "note_22", "note_23", "note_24", "note_25", "note_26", "note_27", "note_28", "note_29"], "Pharmacology": ["note_pharm_1", "note_pharm_2", "note_pharm_3", "note_pharm_4", "note_pharm_5", "note_pharm_6", "note_pharm_7", "note_pharm_8", "note_pharm_9", "note_pharm_10", "note_pharm_11", "note_pharm_12", "note_pharm_13", "note_pharm_14", "note_pharm_15", "note_pharm_16", "note_pharm_17", "note_pharm_18", "note_pharm_19", "note_pharm_20", "note_pharm_21", "note_pharm_22"], "Cardiovascular System": ["note_cv_1", "note_cv_2", "note_cv_3", "note_cv_4", "note_cv_5", "note_cv_6", "note_cv_7", "note_cv_8", "note_cv_9", "note_cv_10", "note_cv_11", "note_cv_12", "note_cv_13", "note_cv_14", "note_cv_15", "note_cv_16", "note_cv_17", "note_cv_19", "note_cv_20", "note_cv_21", "note_cv_22", "note_cv_23"], "Respiratory System": ["note_resp_1", "note_resp_2", "note_resp_3", "note_resp_4", "note_resp_5", "note_resp_6", "note_resp_7", "note_resp_8", "note_resp_9", "note_resp_10", "note_resp_11", "note_resp_12", "note_resp_13", "note_resp_14", "note_resp_15", "note_resp_16"], "Endocrine System": ["note_endo_1", "note_endo_2", "note_endo_3", "note_endo_4", "note_endo_5", "note_endo_6", "note_endo_7", "note_endo_8", "note_endo_9", "note_endo_10", "note_endo_11", "note_endo_12", "note_endo_13"]}};

  function uid(prefix, n) { return '9d3f7a10-0000-4000-8000-' + prefix + String(Math.floor(n)).padStart(6, '0') + '0000'; }

  // ── Current-term courses (the three nursing courses of the semester in progress) ──
  var current = H.currentCourses;            // student_grades rows with grade 'IP'
  var tpl = H.courseTemplate;

  // student_grade_items: per-assessment results shown in each course's Grade Breakdown / Assignments tabs
  var gradeItems = [], seq = 0;
  current.forEach(function (g) {
    tpl.forEach(function (item) {
      var score = g.grade_items ? g.grade_items[item.id] : null;
      gradeItems.push({
        id: uid('0a', ++seq), student_id: A.recordId, course_code: g.course_code,
        grade_item_id: item.id, grade_item_name: item.name,
        score: score == null ? null : score, status: score == null ? 'pending' : 'graded',
        graded_by: score == null ? null : 'Instructor of Nursing',
        notes: item.id === 'assignments' && score != null ? 'Well organised, good use of evidence.' : null
      });
    });
  });
  T.student_grade_items = gradeItems;

  // attendance_records: weekly sessions for the current courses
  var attendance = [], aseq = 0;
  var sessionDays = { 'NURS 201': [1, 3], 'NURS 202': [2], 'NURS 203': [4] };
  current.forEach(function (g) {
    var days = sessionDays[g.course_code] || [1];
    var start = H.termStart(H.terms.current), count = 0;
    for (var w = 0; w < 6; w++) {
      days.forEach(function (dow) {
        var d = addDays(start, w * 7 + ((dow - start.getDay() + 7) % 7));
        if (d > NOW) return;
        count++;
        var status = count === 4 ? 'late' : count === 7 ? 'excused' : 'present';
        attendance.push({ id: uid('0b', ++aseq), student_id: A.recordId, course_code: g.course_code, session_date: iso(d), status: status,
          session_type: g.course_code === 'NURS 202' ? 'lab' : 'theory' });
      });
    }
  });
  T.attendance_records = attendance;

  // ── Sample notes & homework materials (existing study notes, grouped per course) ──
  var NOTE_ID_GROUPS = DATA.noteIds;
  var materials = {
    'NURS 201 — Fundamentals of Nursing': [
      ['demo_201_1', 'Homework 1 — Vital Signs Interpretation', 'Fundamentals/vital-signs-interpretation-nursing.html'],
      ['demo_201_2', 'Homework 2 — SBAR Communication Practice', 'Fundamentals/sbar-communication-nursing.html'],
      ['demo_201_3', 'Week 4 Reading — Precautions & Infection Control', 'Fundamentals/precautions-nursing.html'],
      ['demo_201_4', 'Case Study — Informed Consent', 'Fundamentals/informed-consent-nursing.html']
    ],
    'NURS 202 — Health Assessment': [
      ['demo_202_1', 'Homework 1 — Head-to-Toe Assessment Checklist', 'Fundamentals/head-to-toe-assessment-nursing.html'],
      ['demo_202_2', 'Homework 2 — Pain Assessment Tools', 'Fundamentals/pain-assessment-nursing-nclex.html'],
      ['demo_202_3', 'Reading — Physical Exam & Bowel Sounds', 'Fundamentals/physical-exam-bowel-sounds-nursing.html'],
      ['demo_202_4', 'Case Study — Physical Assessment', 'Fundamentals/physical-assessment-nursing.html']
    ],
    'NURS 203 — Pharmacology I': [
      ['demo_203_1', 'Homework 1 — General Pharmacology', 'Pharmacology/General-Pharmacology.html'],
      ['demo_203_2', 'Homework 2 — Medication Calculation & Administration', 'Pharmacology/Medication-Calculation-Administration.html'],
      ['demo_203_3', 'Reading — Beta Blockers', 'Pharmacology/Beta-Blockers.html'],
      ['demo_203_4', 'Case Study — High-Alert Medications & Safety', 'Pharmacology/High-Alert-Medications.html']
    ],
    'Medical Terminology': [
      ['demo_mt_2', 'Medical Terminology — Prefixes & Suffixes', 'MedicalTerminology/medical-terminology.html'],
      ['demo_mt_3', 'Medical Terminology — Body Systems', 'MedicalTerminology/medical-terminology.html']
    ]
  };
  var demoTopics = Object.keys(materials).map(function (title, i) {
    return { id: 'demo_topic_' + i, title: title, created: ts(NOW), notes: materials[title].map(function (m) {
      return { id: m[0], title: m[1], content: '', created: ts(NOW), type: 'html', htmlFile: m[2] };
    }) };
  });

  var published = [], pseq = 0;
  function publish(noteId, daysAgo) {
    published.push({ id: uid('0c', ++pseq), student_id: A.recordId, note_id: noteId, published_at: ts(addDays(NOW, -daysAgo)), published_by: 'Instructor of Nursing' });
  }
  ['Fundamentals', 'Pharmacology', 'Cardiovascular System', 'Respiratory System', 'Endocrine System'].forEach(function (t, ti) {
    (NOTE_ID_GROUPS[t] || []).forEach(function (id, i) { publish(id, 40 - ti * 6 - (i % 5)); });
  });
  Object.keys(materials).forEach(function (t, ti) { materials[t].forEach(function (m, i) { publish(m[0], 12 - ti * 2 - i); }); });
  publish('note_mt_1', 45);
  T.published_notes = published;

  // module progress (Medical Terminology modules)
  function progress(noteId, ha, sfx, dc, days, clicks) {
    var arr = function (n) { var a = []; for (var i = 0; i < n; i++) a.push('item' + (i + 1)); return a; };
    return { id: uid('0d', noteId.length + ha), student_id: A.recordId, note_id: noteId, ha: arr(ha), sfx: arr(sfx), dc: arr(dc), ms: days * 86400000, clicks: clicks, updated_at: ts(NOW) };
  }
  T.module_progress = [progress('note_mt_1', 5, 14, 12, 3, 240), progress('demo_mt_2', 3, 9, 8, 1.5, 120), progress('demo_mt_3', 1, 3, 2, 0.5, 40)];

  // ── Course catalog shown on the hub dashboard (localStorage COURSE_CATALOG, supplied only for the demo) ──
  var courseTypes = { 'NURS 201': 'Lecture + Clinical', 'NURS 202': 'Lecture + Skills Lab', 'NURS 203': 'Lecture' };
  var catalogCourses = current.map(function (g) {
    return { code: g.course_code, name: g.course_name, credits: g.credits, type: courseTypes[g.course_code] || 'Lecture', semester: g.term,
      gradeItems: tpl.map(function (i) { return { id: i.id, name: i.name, weight: i.weight }; }) };
  });
  var catalog = {};
  for (var s = 1; s <= 8; s++) catalog['Semester ' + s] = catalogCourses;
  catalog[H.termLabel(H.terms.current)] = catalogCourses;

  // localStorage reads/writes are answered from the demo data and never persisted (so nothing leaks to real accounts)
  var nativeGet = Storage.prototype.getItem, nativeSet = Storage.prototype.setItem;
  Storage.prototype.getItem = function (key) {
    if (this === root.localStorage && D.active()) {
      if (key === 'COURSE_CATALOG') return JSON.stringify(catalog);
      if (key === 'acnhs_topics') return JSON.stringify(demoTopics);
      if (key === 'acnhs_deleted_notes') return '{}';
    }
    return nativeGet.apply(this, arguments);
  };
  Storage.prototype.setItem = function (key) {
    if (this === root.localStorage && D.active() && (key === 'COURSE_CATALOG' || key === 'acnhs_topics' || key === 'acnhs_deleted_notes')) return;
    return nativeSet.apply(this, arguments);
  };

  // ── Videos (play a local sample page, no third-party content) ──
  function thumb(title, hue) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0c2444"/><stop offset="1" stop-color="#04111f"/></linearGradient></defs>' +
      '<rect width="640" height="360" fill="url(#g)"/><circle cx="320" cy="150" r="46" fill="none" stroke="' + hue + '" stroke-width="4"/>' +
      '<path d="M306 128l34 22-34 22z" fill="' + hue + '"/>' +
      '<text x="320" y="262" text-anchor="middle" font-family="Georgia,serif" font-size="24" font-weight="700" fill="#f0e3bc">' + title.replace(/&/g, '&amp;') + '</text>' +
      '<text x="320" y="296" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#8a8070">ACNHS Sample Lecture</text></svg>';
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  }
  function video(n, title, desc, cat, dur, daysAgo, hue) {
    return { id: uid('0e', n), title: title, description: desc, category: cat, duration: dur, is_published: true, view_count: 20 + n * 7,
      embed_url: 'demo-class.html?mode=video&title=' + encodeURIComponent(title) + '&duration=' + encodeURIComponent(dur),
      thumbnail_url: thumb(title, hue), created_at: ts(addDays(NOW, -daysAgo)) };
  }
  T.video_library = [
    video(1, 'Hand Hygiene & Standard Precautions', 'Step-by-step technique for hand hygiene and the correct use of personal protective equipment.', 'Nursing Skills', '12:40', 3, '#c9a84c'),
    video(2, 'Measuring Vital Signs', 'Temperature, pulse, respiration and blood pressure: technique, normal ranges and common errors.', 'Nursing Skills', '18:05', 8, '#d4b56a'),
    video(3, 'Head-to-Toe Assessment Walkthrough', 'A systematic physical assessment demonstrated in the skills laboratory.', 'Health Assessment', '24:30', 13, '#c9a84c'),
    video(4, 'Medication Calculations Made Simple', 'Dosage calculation, IV rates and unit conversions with worked examples.', 'Pharmacology', '21:15', 18, '#e2cc92'),
    video(5, 'SBAR & Therapeutic Communication', 'Structured handoff communication and communicating with clients and families.', 'Fundamentals', '15:20', 24, '#d4b56a'),
    video(6, 'The Cardiac Cycle Explained', 'Heart anatomy, conduction and the cardiac cycle for nursing students.', 'Anatomy & Physiology', '19:45', 30, '#c9a84c')
  ];

  // ── Announcements / alerts (toast, shown once) ──
  function alertRow(n, title, html, severity, daysAgo) {
    return { id: uid('0f', n), title: title, message_html: html, severity: severity, is_active: true, created_at: ts(addDays(NOW, -daysAgo)),
      target_type: 'all', lifecycle_status: 'published', display_surface: 'portal', display_position: 'toast_br', display_mode: 'once_ever',
      date_rule_type: 'always', priority: 'normal', dismiss_behavior: 'dismissible', requires_response: false };
  }
  T.portal_alerts = [
    alertRow(1, 'Welcome to the ACNHS Student Portal', '<p>This is a demonstration account with sample data. Explore every tab to see how the portal works.</p>', 'info', 1),
    alertRow(2, 'Open Skills Laboratory — Thursdays', '<p>Open skills laboratory hours are available every Thursday afternoon for check-off practice.</p>', 'success', 4),
    alertRow(3, 'Midterm Examination Reminder', '<p>Review the exam rules before your proctored midterm. Make sure your camera and microphone work.</p>', 'warning', 6)
  ];

  // ── Live class (Join Class button, in the portal and the hub) ──
  T.class_join_links = [{
    id: uid('10', 1), group_id: 'all', url: 'demo-class.html?mode=class&course=' + encodeURIComponent('NURS 201 — Fundamentals of Nursing'),
    platform: 'ACNHS Live Class', is_active: true, ended_at: null, created_at: ts(addDays(NOW, 0)), expires_at: ts(new Date(NOW.getTime() + 3 * 3600000)),
    created_by: 'Instructor of Nursing'
  }];

  // ── Hub grades: practice-test history and end-of-semester calculator results ──
  function testRow(n, title, topics, pct, correct, total, daysAgo) {
    var letter = pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : 'F';
    return { id: uid('11', n), owner_id: A.email, test_title: title, topics: topics, score_percent: pct, letter_grade: letter,
      correct_count: correct, total_questions: total, taken_at: ts(addDays(NOW, -daysAgo)) };
  }
  T.test_grade_history = [
    testRow(1, 'Fundamentals — Vital Signs Practice', 'Vital Signs & Assessment', 80, 4, 5, 2),
    testRow(2, 'Pharmacology — Medication Safety', 'Medication Safety & Calculations', 100, 5, 5, 5),
    testRow(3, 'Infection Control Quiz', 'Infection Control & Safety', 80, 4, 5, 9),
    testRow(4, 'Cardiovascular Nursing Review', 'Cardiovascular Nursing, Cardiovascular Drugs', 90, 9, 10, 14),
    testRow(5, 'Communication & Documentation', 'Communication & Documentation', 60, 3, 5, 20),
    testRow(6, 'Respiratory Nursing Review', 'Respiratory Nursing', 80, 4, 5, 27)
  ];
  var prev = H.terms.previous;
  function calc(n, course, theory, exam, fin, quiz, letter) {
    return { id: uid('12', n), student_id: A.recordId, course_id: course, semester: H.termLabel(prev), theory_final: theory, exam_avg: exam, final_exam: fin,
      quiz_avg: quiz, letter_grade: letter, course_outcome: 'PASS', gate_exam_passed: true, gate_final_passed: true, gate_clinical_passed: true,
      gate_attendance_passed: true, is_finalized: true, created_at: ts(addDays(NOW, -170)) };
  }
  T.student_grades_calculator = [calc(1, 'BIO 102 — Human Physiology with Lab', 94.5, 93.0, 96.0, 97.0, 'A'), calc(2, 'BIO 201 — Microbiology with Lab', 89.5, 88.0, 90.0, 93.0, 'A-')];

  // ── Forms / student services and profile updates ──
  function form(n, key, title, category, subject, status, daysAgo, history) {
    var at = addDays(NOW, -daysAgo);
    return { id: uid('13', n), reference_number: 'ACNHS-FRM-DEMO-' + pad(n) + '00', form_key: key, form_title: title, form_category: category,
      student_id: A.studentId, full_name: A.name, institutional_email: A.email, program: 'Bachelor of Science in Nursing (BSN)', subject: subject,
      statement: 'Sample request for demonstration purposes.', status: status, priority: 'normal', attachments: [],
      submitted_at: ts(at), updated_at: ts(at), reviewed_at: status === 'submitted' ? null : ts(addDays(at, 2)),
      action_history: history || [{ action: 'Submitted', by: A.email, at: ts(at) }] };
  }
  T.student_form_submissions = [
    form(1, 'enrollment-verification', 'Enrollment Verification Letter', 'Documents', 'Enrollment verification letter', 'approved', 30,
      [{ action: 'Submitted', by: A.email, at: ts(addDays(NOW, -30)) }, { action: 'Approved', by: 'registrar@acnhs.am', at: ts(addDays(NOW, -28)) }]),
    form(2, 'schedule-change', 'Schedule Change Request', 'Academic', 'Request to attend the Thursday laboratory section', 'in_review', 9),
    form(3, 'document-upload', 'Document Submission', 'Documents', 'Updated immunization record', 'submitted', 2)
  ];
  T.profile_update_requests = [{
    id: uid('14', 1), student_id: A.studentId, update_type: 'phone number', status: 'approved', submitted_at: ts(addDays(NOW, -45)),
    reviewed_at: ts(addDays(NOW, -43)), updated_at: ts(addDays(NOW, -43))
  }];

  // ── Sample assignments (Assignments page): a realistic mix of graded, submitted and upcoming work ──
  function dueAt(days, hour) { var d = addDays(NOW, days); d.setHours(hour == null ? 23 : hour, hour == null ? 59 : 0, 0, 0); return ts(d); }
  function asg(n, code, name, title, type, points, due, status, extra) {
    var r = { id: uid('0d', n), student_id: A.recordId, course_code: code, course_name: name, title: title, type: type, points: points,
      posted_at: ts(addDays(NOW, due - 21)), due_at: dueAt(due), status: status, submitted_at: null, score: null, feedback: null,
      description: '', instructions: [], resources: [] };
    for (var k in extra) r[k] = extra[k];
    return r;
  }
  var res = function (m) { return { title: m[1], file: m[2] }; };
  var m201 = materials['NURS 201 — Fundamentals of Nursing'], m202 = materials['NURS 202 — Health Assessment'], m203 = materials['NURS 203 — Pharmacology I'];
  var F = 'NURS 201', Hc = 'NURS 202', P = 'NURS 203', FN = 'Fundamentals of Nursing', HN = 'Health Assessment', PN = 'Pharmacology I';
  T.student_assignments = [
    asg(1, F, FN, 'Homework 1 — Vital Signs Interpretation', 'Written Assignment', 20, -26, 'graded', {
      submitted_at: dueAt(-27, 20), score: 18, feedback: 'Accurate interpretation of all five cases. Remember to state the normal range next to each abnormal finding.',
      description: 'Interpret a set of vital sign records and identify findings that need follow-up.',
      instructions: ['Review the five client records provided in class.', 'Identify each abnormal value and state the expected range.', 'Write one sentence on the priority nursing action for each case.'], resources: [res(m201[0])] }),
    asg(2, F, FN, 'Case Study — Informed Consent', 'Case Study', 25, -12, 'graded', {
      submitted_at: dueAt(-13, 18), score: 22, feedback: 'Strong analysis of capacity and voluntariness. Cite the course reading when discussing the nurse\'s role.',
      description: 'Analyse a scenario in which a client\'s consent is questioned, and describe the nurse\'s responsibilities.',
      instructions: ['Read the case scenario.', 'Explain whether the consent is valid and why.', 'Describe the nurse\'s role and the appropriate communication with the provider.'], resources: [res(m201[3])] }),
    asg(3, F, FN, 'Homework 2 — SBAR Communication Practice', 'Written Assignment', 20, -2, 'submitted', {
      submitted_at: dueAt(-3, 21),
      description: 'Rewrite three unstructured handoff reports in SBAR format.',
      instructions: ['Use the SBAR worksheet from the course materials.', 'Keep each report under 120 words.', 'Include a clear recommendation in every report.'], resources: [res(m201[1])] }),
    asg(4, F, FN, 'Nursing Care Plan — Impaired Physical Mobility', 'Care Plan', 40, 3, 'assigned', {
      description: 'Prepare a full nursing care plan for a client with impaired physical mobility using the nursing process.',
      instructions: ['Complete the assessment data and list two nursing diagnoses in priority order.', 'Write one SMART goal and three interventions with rationales for each diagnosis.', 'Add an evaluation statement for every goal.', 'Submit as a single PDF.'], resources: [res(m201[2])] }),
    asg(5, F, FN, 'Skills Laboratory Reflection — Hand Hygiene', 'Reflection', 15, 10, 'assigned', {
      description: 'A short reflective piece on your hand hygiene check-off in the skills laboratory.',
      instructions: ['Describe what you did well and what you would change.', 'Link your reflection to standard precautions.', '300–400 words.'] }),
    asg(6, Hc, HN, 'Homework 1 — Head-to-Toe Assessment Checklist', 'Written Assignment', 20, -20, 'graded', {
      submitted_at: dueAt(-21, 19), score: 19, feedback: 'Thorough and well sequenced. Good use of assessment terminology.',
      description: 'Build a systematic head-to-toe assessment checklist.',
      instructions: ['Organise the checklist by body system.', 'Note the technique (inspection, palpation, percussion, auscultation) for each step.'], resources: [res(m202[0])] }),
    asg(7, Hc, HN, 'Homework 2 — Pain Assessment Tools', 'Written Assignment', 20, -6, 'graded', {
      submitted_at: dueAt(-7, 22), score: 17, feedback: 'Good comparison of the numeric and FACES scales. Add a paragraph on assessing pain in clients who cannot self-report.',
      description: 'Compare common pain assessment tools and when each is appropriate.',
      instructions: ['Compare at least three tools.', 'Match each tool to a client population.', 'Include one worked example.'], resources: [res(m202[1])] }),
    asg(8, Hc, HN, 'Case Study — Physical Assessment', 'Case Study', 30, 1, 'assigned', {
      description: 'Document a focused physical assessment for a client presenting with shortness of breath.',
      instructions: ['Record subjective and objective findings in SOAP format.', 'Identify two priority problems.', 'Explain your assessment findings in the context of the client\'s history.'], resources: [res(m202[3]), res(m202[2])] }),
    asg(9, Hc, HN, 'Health History Interview Paper', 'Paper', 50, 17, 'assigned', {
      description: 'Conduct a health history interview with a peer volunteer and write it up as a structured paper.',
      instructions: ['Cover biographical data, chief complaint, history of present illness, past history and review of systems.', 'Reflect on your communication techniques.', '1,200–1,500 words; no identifying information about the volunteer.'] }),
    asg(10, P, PN, 'Homework 1 — General Pharmacology', 'Written Assignment', 20, -22, 'graded', {
      submitted_at: dueAt(-23, 17), score: 20, feedback: 'Excellent work. Complete and accurate.',
      description: 'Short-answer questions on pharmacokinetics and pharmacodynamics.',
      instructions: ['Answer all ten questions.', 'Use correct pharmacology terminology.'], resources: [res(m203[0])] }),
    asg(11, P, PN, 'Medication Calculation Worksheet', 'Worksheet', 25, 2, 'submitted', {
      submitted_at: dueAt(-1, 16),
      description: 'Dosage calculation and IV flow-rate problems.',
      instructions: ['Show every step of your working.', 'Round according to the rules given in class.'], resources: [res(m203[1])] }),
    asg(12, P, PN, 'Homework 2 — Medication Calculation & Administration', 'Written Assignment', 20, 6, 'assigned', {
      description: 'Apply the rights of medication administration to three clinical scenarios.',
      instructions: ['For each scenario, identify the rights that apply.', 'Calculate the dose to be given.', 'State what you would document.'], resources: [res(m203[1])] }),
    asg(13, P, PN, 'Case Study — High-Alert Medications & Safety', 'Case Study', 30, 14, 'assigned', {
      description: 'Analyse a medication error involving a high-alert drug and propose system-level prevention strategies.',
      instructions: ['Identify the contributing factors.', 'Describe how double-checks and technology can reduce risk.', 'Include at least two references from the course materials.'], resources: [res(m203[3])] }),
    asg(14, P, PN, 'Drug Card Portfolio — Cardiovascular Medications', 'Portfolio', 40, 24, 'assigned', {
      description: 'Create drug cards for ten commonly used cardiovascular medications.',
      instructions: ['Include class, action, indications, adverse effects and nursing considerations.', 'Include at least two beta blockers and one anticoagulant.'], resources: [res(m203[2])] })
  ];

  // ── Sample downloadable PDF materials (Downloads page); the PDFs are in downloads/sample/ ──
  function dl(n, title, description, category, code, url, pages, bytes, daysAgo) {
    return { id: uid('0e', n), student_id: A.recordId, title: title, description: description, category: category, course_code: code,
      file_url: url, file_type: 'pdf', page_count: pages, size_bytes: bytes, published_at: ts(addDays(NOW, -daysAgo)) };
  }
  T.student_downloads = [
    dl(1, "NURS 201 Syllabus \u2014 Fundamentals of Nursing", "Course description, learning outcomes, unit outline and grading components.", "Syllabi", "NURS 201", "downloads/sample/nurs-201-syllabus.pdf", 2, 162067, 58),
    dl(2, "NURS 202 Syllabus \u2014 Health Assessment", "Course description, learning outcomes, unit outline and grading components.", "Syllabi", "NURS 202", "downloads/sample/nurs-202-syllabus.pdf", 2, 161940, 58),
    dl(3, "NURS 203 Syllabus \u2014 Pharmacology I", "Course description, learning outcomes, unit outline and grading components.", "Syllabi", "NURS 203", "downloads/sample/nurs-203-syllabus.pdf", 2, 162048, 58),
    dl(4, "Vital Signs Quick Reference", "Adult reference ranges, measurement tips and a temperature conversion formula.", "Quick References", "NURS 201", "downloads/sample/vital-signs-quick-reference.pdf", 1, 156084, 30),
    dl(5, "Medication Calculation Formulas", "Core dosage and IV rate formulas with worked examples and unit conversions.", "Quick References", "NURS 203", "downloads/sample/medication-calculation-formulas.pdf", 2, 160846, 9),
    dl(6, "Head-to-Toe Assessment Checklist", "A printable checklist for recording findings by body system.", "Forms & Templates", "NURS 202", "downloads/sample/head-to-toe-assessment-checklist.pdf", 1, 157312, 21),
    dl(7, "Skills Laboratory Check-Off Record", "A record sheet for skills laboratory competency check-offs.", "Forms & Templates", "NURS 201", "downloads/sample/skills-lab-checkoff-record.pdf", 1, 153528, 45),
    dl(8, "Student Learning Hub \u2014 Quick Start Guide", "A short tour of every section of the Student Learning Hub.", "Student Guides", null, "downloads/sample/learning-hub-quick-start.pdf", 1, 157310, 60),
    dl(9, "Study Skills Guide for Nursing Students", "Practical, evidence-informed habits for studying and retaining nursing content.", "Student Guides", null, "downloads/sample/study-skills-guide.pdf", 1, 154847, 60)
  ];

  // ── Test platform (sample question bank) ──
  var subjectNames = ['Fundamentals of Nursing', 'Pharmacology', 'Medical-Surgical Nursing'];
  var subjects = subjectNames.map(function (name, i) {
    return { id: uid('20', i + 1), name: name, description: 'Sample question bank — ' + name, display_order: i + 1, is_active: true };
  });
  var topics = DATA.topics.map(function (t, i) {
    return { id: uid('21', i + 1), subject_id: subjects[subjectNames.indexOf(t[1])].id, name: t[0], display_order: i + 1, status: 'published' };
  });
  var TEST_ID = '00000000-0000-0000-0000-000000000001';
  var questions = DATA.q.map(function (q, i) {
    var letters = ['a', 'b', 'c', 'd'];
    return { id: uid('22', i + 1), test_id: TEST_ID, topic_id: topics[q[0]].id, question_stem: q[1],
      options: q[2].map(function (text, k) { return { id: letters[k], text: text }; }),
      correct_answers: [q[3]], is_multiple_choice: false, rationale: q[4], category: topics[q[0]].name, display_order: i + 1, points: 1, is_active: true };
  });
  T.test_subjects = subjects; T.test_topics = topics; T.test_questions = questions;
  T.test_configs = [{ id: TEST_ID, title: 'ACNHS Practice Test (Sample)', is_active: true, duration_minutes: 45, shuffle_questions: true,
    shuffle_options: false, show_back_button: true, allow_review: true, passing_score_percent: 70, question_count: 10 }];
  T.test_attempts = []; T.saved_test_sessions = []; T.teacher_sessions = [];
  D.rpc.get_topic_question_counts = function () {
    var counts = {};
    questions.forEach(function (q) { counts[q.topic_id] = (counts[q.topic_id] || 0) + 1; });
    return Object.keys(counts).map(function (id) { return { topic_id: id, question_count: counts[id], count: counts[id] }; });
  };
})(window);
