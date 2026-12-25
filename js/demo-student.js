/*
 * ACNHS demo student — "Hrach Vardanyan" (test@acnhs.am).
 *
 * Demonstration account for showing the student portal fully populated. It is a sandbox:
 *  - every Supabase request made while the demo session is active is answered here, in the browser,
 *    from the fixture data below; nothing is read from or written to the real database;
 *  - Edge Function calls (payments, e-mail, password changes, ...) are never sent;
 *  - the demo session carries no admin or portal token and is not a viewer session, so it cannot reach real students.
 *
 * The session is only active while sessionStorage.demoStudent === 'true' and the signed-in e-mail is the demo e-mail.
 * All names, contact details and records below are fictional.
 */
(function (root) {
  'use strict';

  var DEMO = {
    email: 'test@acnhs.am',
    personalEmail: 'hrach.vardanyan@example.com',
    name: 'Hrach Vardanyan',
    studentId: 'ACNHS-9000001',
    recordId: '9d3f7a10-0000-4000-8000-000000000001',
    applicationId: '9d3f7a10-0000-4000-8000-000000000002',
    invoiceNumber: 'INV-DEMO-0001',
    group: 'BSN 101'
  };

  // The flag lives in both storages so pages opened in a new tab stay in demo mode; any other sign-in changes userEmail,
  // which ends it (and login/logout also clear the flag).
  var nativeGetItem = Storage.prototype.getItem;
  function stored(storage, key) { try { return nativeGetItem.call(storage, key); } catch (_) { return null; } }
  function active() {
    var flag = stored(sessionStorage, 'demoStudent') === 'true' || stored(localStorage, 'demoStudent') === 'true';
    var email = String(stored(sessionStorage, 'userEmail') || stored(localStorage, 'userEmail') || '').toLowerCase();
    return flag && email === DEMO.email;
  }

  // ── Dates (everything is relative to today so the account never looks stale) ──
  var NOW = new Date();
  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function ts(d) { return new Date(d.getTime()).toISOString(); }

  // Academic terms: Fall = Sep–Dec, Spring = Jan–Aug
  function currentTerm() {
    var m = NOW.getMonth(), y = NOW.getFullYear();
    return m >= 8 ? { season: 'Fall', year: y } : { season: 'Spring', year: y };
  }
  function termBack(t, n) {
    var season = t.season, year = t.year;
    for (var i = 0; i < n; i++) {
      if (season === 'Fall') { season = 'Spring'; } else { season = 'Fall'; year -= 1; }
    }
    return { season: season, year: year };
  }
  function termLabel(t) { return t.season + ' Semester ' + t.year; }
  function termLong(t) {
    return termLabel(t) + (t.season === 'Fall' ? ' (Late August – Early September)' : ' (Early – Mid January)');
  }
  function termStart(t) { return t.season === 'Fall' ? new Date(t.year, 8, 1) : new Date(t.year, 0, 12); }

  var T0 = currentTerm();      // in progress
  var T1 = termBack(T0, 1);    // completed
  var T2 = termBack(T0, 2);    // completed (start term)
  var ENROLLED = termStart(T2);

  // ── Courses (from the published BSN plan in js/curriculum-data.js when available) ──
  var FALLBACK_COURSES = {
    1: [['BIO 101', 'Human Anatomy with Lab', 4], ['HCS 100', 'Introduction to Healthcare Systems', 3], ['GEN ED', 'General Education Elective', 3]],
    2: [['BIO 102', 'Human Physiology with Lab', 4], ['BIO 201', 'Microbiology with Lab', 4], ['SOC 101', 'Sociology / Cultural Diversity', 3], ['COM 101', 'Oral Communication', 3], ['NURS 100', 'Introduction to Nursing Concepts', 2]],
    3: [['NURS 201', 'Fundamentals of Nursing', 6], ['NURS 202', 'Health Assessment', 3], ['NURS 203', 'Pharmacology I', 3]]
  };
  function semesterCourses(n, skip) {
    var out = [];
    var C = root.ACNHS_CURRICULUM;
    if (C && C.programs && C.programs.bsn) {
      C.programs.bsn.plan.forEach(function (y) { y.semesters.forEach(function (s) {
        if (s.n === n) s.courses.forEach(function (c) { if (c.credits) out.push([c.code, c.title, c.credits]); });
      }); });
    } else {
      out = (FALLBACK_COURSES[n] || []).slice();
    }
    return out.filter(function (c) { return skip.indexOf(c[0]) === -1; });
  }

  // Courses transferred from a prior institution (so they are not repeated in the ACNHS terms)
  var TRANSFERRED = ['ENG 101', 'PSY 101'];

  var SCORES = [94.5, 91, 88.5, 96, 90, 87, 93, 89.5, 92, 85.5];
  var gradeCursor = 0;
  function gradeFor(score) {
    if (score >= 93) return ['A', 4.0];
    if (score >= 90) return ['A-', 3.7];
    if (score >= 87) return ['B+', 3.3];
    if (score >= 83) return ['B', 3.0];
    return ['B-', 2.7];
  }

  var COURSE_TEMPLATE = [
    { id: 'attendance', name: 'Attendance & Participation', weight: 10 },
    { id: 'quizzes', name: 'Quizzes', weight: 10 },
    { id: 'assignments', name: 'Assignments / Case Studies', weight: 20 },
    { id: 'midterm', name: 'Midterm Examination', weight: 25 },
    { id: 'final', name: 'Final Examination', weight: 35 }
  ];
  var COURSE_INFO = {
    'BIO 101': ['Lecture + Lab', 'Structure of the human body: tissues, skeletal, muscular, nervous and cardiovascular systems, with laboratory identification.', 'None'],
    'BIO 102': ['Lecture + Lab', 'Function of the major body systems and how they maintain homeostasis, with laboratory exercises.', 'BIO 101'],
    'BIO 201': ['Lecture + Lab', 'Microorganisms, infection and immunity, aseptic technique and basic laboratory methods.', 'BIO 101'],
    'HCS 100': ['Lecture', 'Organisation of healthcare delivery, professional roles, quality, safety and ethics.', 'None'],
    'SOC 101': ['Lecture', 'Society, culture, health beliefs and diversity in care settings.', 'None'],
    'COM 101': ['Lecture', 'Professional oral communication, presentations and therapeutic communication basics.', 'None'],
    'GEN ED': ['Lecture', 'General education elective.', 'None'],
    'NURS 100': ['Lecture', 'Introduction to the nursing profession, concepts and the nursing process.', 'None'],
    'NURS 201': ['Lecture + Clinical', 'Foundations of nursing practice: vital signs, hygiene, mobility, infection control, communication and documentation, with supervised clinical practice.', 'NURS 100, BIO 102'],
    'NURS 202': ['Lecture + Skills Lab', 'Systematic health history and head-to-toe physical assessment with skills laboratory practice.', 'NURS 100, BIO 102'],
    'NURS 203': ['Lecture', 'Principles of pharmacology, medication safety, dose calculation and major drug classes.', 'BIO 102'],
    'ENG 101': ['Lecture', 'Academic writing and composition.', 'None'],
    'PSY 101': ['Lecture', 'Introduction to psychology and human behaviour.', 'None']
  };

  var courses = [];
  var grades = [];
  var certificates = [];
  var gradeSeq = 0;

  function addTerm(term, semNo, inProgress) {
    semesterCourses(semNo, TRANSFERRED).forEach(function (c) {
      var code = c[0], title = c[1], credits = c[2];
      var row = {
        id: '9d3f7a10-0000-4000-8000-0000000100' + pad(++gradeSeq),
        student_id: DEMO.recordId,
        course_code: code,
        course_name: title,
        credits: credits,
        term: termLabel(term),
        semester: termLabel(term),
        academic_year: term.season === 'Fall' ? term.year + ' – ' + (term.year + 1) : (term.year - 1) + ' – ' + term.year,
        created_at: ts(addDays(termStart(term), 60))
      };
      var items = {};
      if (inProgress) {
        row.grade = 'IP'; row.letter_grade = 'IP'; row.grade_points = 0;
        var cur = SCORES[gradeCursor++ % SCORES.length];
        items = { attendance: 96, quizzes: Math.min(100, cur + 1), assignments: 91 };
        if (/NURS/.test(code)) items.midterm = cur;
      } else {
        var score = SCORES[gradeCursor++ % SCORES.length];
        var g = gradeFor(score);
        row.grade = g[0]; row.letter_grade = g[0]; row.grade_points = g[1];
        items = { attendance: 97, quizzes: Math.min(100, score + 1), assignments: Math.min(100, score + 2), midterm: score - 1, final: score };
      }
      row.grade_items = items;
      grades.push(row);
      if (!courses.some(function (x) { return x.code === code; })) {
        var info = COURSE_INFO[code] || ['Lecture', 'Course in the Bachelor of Science in Nursing curriculum.', 'None'];
        courses.push({ code: code, name: title, credits: credits, course_type: info[0], description: info[1], prerequisites: info[2],
          semester: termLabel(term), grade_items: COURSE_TEMPLATE });
      }
    });
  }
  addTerm(T2, 1, false);
  addTerm(T1, 2, false);
  addTerm(T0, 3, true);

  var transfers = [
    { id: '9d3f7a10-0000-4000-8000-000000000301', student_id: DEMO.studentId, course_code: 'ENG 101', course_name: 'English Composition',
      credits: 3, grade: 'A', letter_grade: 'A', grade_points: 4.0, term_completed: 'Spring', year_completed: T2.year - 1,
      institution_name: 'Yerevan State University', status: 'approved', acnhs_equivalent_course: 'ENG 101' },
    { id: '9d3f7a10-0000-4000-8000-000000000302', student_id: DEMO.studentId, course_code: 'PSY 101', course_name: 'Introduction to Psychology',
      credits: 3, grade: 'B+', letter_grade: 'B+', grade_points: 3.3, term_completed: 'Spring', year_completed: T2.year - 1,
      institution_name: 'Yerevan State University', status: 'approved', acnhs_equivalent_course: 'PSY 101' }
  ];

  function cert(n, exam, score, grade, term, date, officer) {
    return {
      id: '9d3f7a10-0000-4000-8000-0000000004' + pad(n),
      cert_number: 'CERT-ACNHS-DEMO' + pad(n) + '0000',
      student_id: DEMO.studentId, student_name: DEMO.name, program: 'Bachelor of Science in Nursing (BSN)',
      exam_title: exam, score: score, grade: grade, semester: termLabel(term),
      academic_year: term.season === 'Fall' ? term.year + ' – ' + (term.year + 1) : (term.year - 1) + ' – ' + term.year,
      issue_date: date, officer: officer || 'Dr. Hrachya A. Vardanyan', officer_title: 'Dean of Academic Affairs',
      status: 'valid', created_at: ts(NOW)
    };
  }
  function longDate(d) { return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }); }
  certificates.push(cert(1, 'Human Anatomy — Midterm Examination', 92.0, 'A-', T2, longDate(addDays(termStart(T2), 52))));
  certificates.push(cert(2, 'Human Anatomy — End-of-Course Examination', 94.5, 'A', T2, longDate(addDays(termStart(T2), 110))));
  certificates.push(cert(3, 'Human Physiology — Midterm Examination', 90.0, 'A-', T1, longDate(addDays(termStart(T1), 52))));
  certificates.push(cert(4, 'Microbiology — End-of-Course Examination', 88.5, 'B+', T1, longDate(addDays(termStart(T1), 110))));

  // ── Transcript / profile numbers (computed the same way the portal does) ──
  var completed = grades.filter(function (g) { return g.grade !== 'IP'; });
  var earnedCredits = completed.reduce(function (s, g) { return s + g.credits; }, 0) + transfers.reduce(function (s, t) { return s + t.credits; }, 0);

  var finalExamDate = iso(addDays(NOW, 34));
  var gradYear = T2.year + 4;

  var metadata = {
    institutional_email: DEMO.email,
    personal_email: DEMO.personalEmail,
    contact: { email: DEMO.personalEmail, phone: '+374 77 123 456' },
    gender: 'Male',
    nationality: 'Armenian',
    emergency_contact: { name: 'Anna Vardanyan', relation: 'Mother', phone: '+374 77 654 321' },
    group: DEMO.group,
    study_mode: 'Hybrid (online theory · in-person laboratory, simulation & clinical)',
    current_semester: termLabel(T0),
    credits_required: 90,
    standing: 'Good Standing',
    clinical_clearance_status: 'Cleared',
    last_audit: iso(addDays(NOW, -21)),
    dean: 'Dr. Hrachya A. Vardanyan',
    transcript_hash: 'TR-' + NOW.getFullYear() + '-ACNHS9000001-D3M0A1B2',
    transcript_issue_date: iso(addDays(NOW, -14)),
    transcript_issue_authority: 'Office of the Registrar',
    attendance_summary: {
      summaryCards: [
        { label: 'Theory Attendance', value: '96%', detail: 'Meets the 90% requirement' },
        { label: 'Clinical Hours Completed', value: '58h', detail: 'of 135h in NURS 201' },
        { label: 'Simulation Compliance', value: '100%', detail: 'All scheduled sessions attended' }
      ],
      warning: '',
      compliance: [
        { requirement: 'CPR / BLS Certification', status: 'Verified', timestamp: iso(addDays(NOW, -120)) },
        { requirement: 'Immunization Records (MMR, Varicella, Hep B, TB/PPD, Flu)', status: 'Verified', timestamp: iso(addDays(NOW, -110)) },
        { requirement: 'Signed Clinical Site Compliance Documents', status: 'Verified', timestamp: iso(addDays(NOW, -100)) },
        { requirement: 'Health Insurance Verification', status: 'Verified', timestamp: iso(addDays(NOW, -100)) },
        { requirement: 'Skills Laboratory Competency Check-offs', status: 'In Progress', timestamp: iso(addDays(NOW, -9)) }
      ]
    },
    exams: [
      { name: 'Fundamentals of Nursing — Midterm Examination', score: '91.0%', status: 'Passed', reviewer: 'Instructor of Nursing', date: iso(addDays(NOW, -26)) },
      { name: 'Health Assessment — Skills Competency Check-off', score: 'Pass', status: 'Passed', reviewer: 'Clinical Faculty', date: iso(addDays(NOW, -12)) }
    ],
    documents: [
      { id: 'doc-acceptance', name: 'Acceptance Letter', type: 'PDF', issued: iso(addDays(ENROLLED, -20)), description: 'Official acceptance into the Bachelor of Science in Nursing program', url: 'acceptance-letter.html' },
      { id: 'doc-student-card', name: 'Student ID Card', type: 'PDF', issued: iso(addDays(ENROLLED, 5)), description: 'Official student identification', url: 'student-card.html' },
      { id: 'doc-transcript', name: 'Official Transcript', type: 'PDF', issued: iso(addDays(NOW, -14)), description: 'Verified academic record for completed terms', url: 'transcript.html' }
    ],
    announcements: [
      { date: iso(addDays(NOW, -2)), title: 'Skills Laboratory Schedule Update', detail: 'Open laboratory hours are available every Thursday afternoon for check-off practice. Bring your student ID.' },
      { date: iso(addDays(NOW, -8)), title: 'Final Examination Schedule Published', detail: 'Your final examination date and time are now visible on the Exams & Assessments tab. Please review the exam rules in the Policies tab.' },
      { date: iso(addDays(NOW, -15)), title: 'Clinical Placement Reminder', detail: 'Clinical rotations are scheduled by the college. Confirm your clearance documents are current before your next rotation.' }
    ],
    graduation: {
      unlocked: false,
      expectedTerm: 'Spring Semester ' + gradYear,
      notes: 'Graduation clearance opens after the final registrar audit.',
      checklist: [
        { label: 'Complete all courses in the published curriculum plan', status: 'In Progress' },
        { label: 'Complete all required clinical-course hours', status: 'In Progress' },
        { label: 'Clear financial obligations', status: 'In Progress' }
      ]
    },
    credentials: { default_password: false, must_change_password: false, password_last_changed: ts(addDays(NOW, -150)) }
  };

  // Demo student's portrait (served with the site)
  var PHOTO = 'assets/test@acnhs.am.jpg';

  var student = {
    id: DEMO.recordId,
    student_id: DEMO.studentId,
    application_id: DEMO.applicationId,
    full_name: DEMO.name,
    email: DEMO.email,
    phone: '+374 77 123 456',
    date_of_birth: '2002-05-14',
    gender: 'Male',
    nationality: 'Armenian',
    program: 'Bachelor of Science in Nursing (BSN)',
    start_term: termLong(T2),
    status: 'active',
    emergency_contact_name: 'Anna Vardanyan',
    emergency_contact_relation: 'Mother',
    emergency_contact_phone: '+374 77 654 321',
    metadata: metadata,
    invoice_url: 'invoice-view.html?id=' + DEMO.invoiceNumber,
    enrollment_date: iso(ENROLLED),
    group: DEMO.group,
    final_exam_date: finalExamDate,
    final_exam_time: '10:00',
    final_exam_status: null,
    current_semester: termLabel(T0),
    program_track: 'Bachelor of Science in Nursing (BSN)',
    study_mode: 'Hybrid',
    enrollment_status: 'Active',
    academic_standing: 'Good Standing',
    credits_required: 90,
    expected_graduation: gradYear + '-06-15',
    card_number: 'ACNHS-CARD-9000001',
    photo: PHOTO,
    created_at: ts(addDays(ENROLLED, -20))
  };

  var application = {
    id: DEMO.applicationId,
    applicant_name: DEMO.name,
    email: DEMO.personalEmail,
    date_of_birth: '2002-05-14',
    status: 'enrolled',
    control_number: 'ACNHS-CTRL-9000001',
    reference_number: 'ACNHS-ADM-DEMO-9000001',
    document_id: 'ACNHS-DOC-9000001',
    questionnaire_invited_at: ts(addDays(ENROLLED, -10)),
    program: 'Bachelor of Science in Nursing (BSN)',
    start_term: termLabel(T2),
    submission_date: ts(addDays(ENROLLED, -45)),
    status_updated_at: ts(addDays(ENROLLED, -1)),
    // Admission decision on the day the acceptance letter in the document vault is dated
    status_history: [
      { status: 'UNDER REVIEW', changed_at: ts(addDays(ENROLLED, -40)), changed_by: 'admin', message: null },
      { status: 'APPROVED', changed_at: ts(addDays(ENROLLED, -20)), changed_by: 'admin', message: null },
      { status: 'ACCEPTANCE LETTER SENT', changed_at: ts(addDays(ENROLLED, -19)), changed_by: 'admin', message: null },
      { status: 'ENROLLED', changed_at: ts(addDays(ENROLLED, -1)), changed_by: 'admin', message: null }
    ],
    username: DEMO.email,
    photo: PHOTO,
    created_at: ts(addDays(ENROLLED, -45)),
    uploaded_documents: [
      { doc_name: 'Passport', filename: 'passport-hrach-vardanyan.pdf', public_url: '#', size: 482113, uploaded_at: ts(addDays(ENROLLED, -40)), uploaded_by: 'student' },
      { doc_name: 'High School Diploma', filename: 'diploma-hrach-vardanyan.pdf', public_url: '#', size: 913402, uploaded_at: ts(addDays(ENROLLED, -40)), uploaded_by: 'student' },
      { doc_name: 'Official Transcript', filename: 'transcript-hrach-vardanyan.pdf', public_url: '#', size: 733210, uploaded_at: ts(addDays(ENROLLED, -39)), uploaded_by: 'student' },
      { doc_name: 'English Proficiency (IELTS)', filename: 'ielts-hrach-vardanyan.pdf', public_url: '#', size: 301229, uploaded_at: ts(addDays(ENROLLED, -39)), uploaded_by: 'student' }
    ],
    payload: {
      applicantPhoto: PHOTO,
      firstName: 'Hrach', middleName: 'Aram', lastName: 'Vardanyan', preferredName: 'Hrach',
      dateOfBirth: '2002-05-14', gender: 'Male', nationality: 'Armenian', citizenship: 'Armenia',
      placeOfBirth: 'Yerevan', armenianCitizen: 'Yes', passportNumber: 'AB0000000', maritalStatus: 'Single',
      email: DEMO.personalEmail, phone: '+374 77 123 456', alternatePhone: '+374 10 000 000',
      address: '12 Demo Street', address2: 'Apt. 7', city: 'Yerevan', state: 'Yerevan', zipCode: '0010', country: 'Armenia',
      emergencyContactName: 'Anna Vardanyan', emergencyContactRelationship: 'Mother', emergencyContactPhone: '+374 77 654 321',
      emergencyContactEmail: 'anna.vardanyan@example.com',
      highSchoolName: 'Yerevan Secondary School No. 1', highSchoolCity: 'Yerevan', highSchoolCountry: 'Armenia',
      highSchoolGraduationYear: String(T2.year - 1), gpa: '3.8',
      previousCollege: 'Yerevan State University', collegeCity: 'Yerevan', collegeCountry: 'Armenia',
      ieltsScore: '7.0',
      program: 'Bachelor of Science in Nursing (BSN)', startDate: termLabel(T2)
    }
  };

  // Tuition invoice: partly paid, with the current month's tuition outstanding
  function monthName(d) { return d.toLocaleDateString('en-US', { month: 'long' }); }
  var invItems = [{ description: 'Enrollment / Down Payment', quantity: 1, price: 1200, discount: 0 }];
  for (var mi = -2; mi <= 3; mi++) {
    var md = new Date(NOW.getFullYear(), NOW.getMonth() + mi, 1);
    invItems.push({ description: monthName(md) + ' ' + md.getFullYear() + ' Tuition', quantity: 1, price: 450, discount: 0 });
  }
  var invTotal = invItems.reduce(function (s, i) { return s + i.quantity * i.price * (1 - i.discount / 100); }, 0);
  var invNotes =
    '--- PARTIAL PAYMENT RECORDED ---\nAmount: $1,200.00\nApplied To: Enrollment / Down Payment\nDate: ' + longDate(addDays(NOW, -75)) + '\n' +
    '--- PARTIAL PAYMENT RECORDED ---\nAmount: $450.00\nApplied To: ' + monthName(new Date(NOW.getFullYear(), NOW.getMonth() - 2, 1)) + ' ' + new Date(NOW.getFullYear(), NOW.getMonth() - 2, 1).getFullYear() + ' Tuition\nDate: ' + longDate(addDays(NOW, -50)) + '\n' +
    '--- PARTIAL PAYMENT RECORDED ---\nAmount: $450.00\nApplied To: ' + monthName(new Date(NOW.getFullYear(), NOW.getMonth() - 1, 1)) + ' ' + new Date(NOW.getFullYear(), NOW.getMonth() - 1, 1).getFullYear() + ' Tuition\nDate: ' + longDate(addDays(NOW, -20)) + '\n';
  var invoices = [{
    id: '9d3f7a10-0000-4000-8000-000000000501',
    invoice_number: DEMO.invoiceNumber,
    student_id: DEMO.studentId, student_name: DEMO.name, program: 'Bachelor of Science in Nursing (BSN)',
    invoice_date: iso(addDays(NOW, -80)), due_date: iso(addDays(NOW, 12)),
    items: invItems, subtotal: invTotal, tax_rate: 0, tax_amount: 0, total: invTotal,
    status: 'partial', payment_method: 'Bank Transfer', notes: invNotes,
    payment_receipts: [], created_at: ts(addDays(NOW, -80))
  }];

  // E-mail (student-email.html)
  function mail(n, from, to, subject, body, daysAgo) {
    return { id: 'demo-mail-' + n, sender: from, recipient: to, subject: subject, body: body, html_body: null, status: 'sent',
      sent_at: ts(addDays(NOW, -daysAgo)), resend_id: null, error: null };
  }
  var emails = [
    mail(1, 'student-services@acnhs.am', DEMO.email, 'Welcome to ACNHS, Hrach', 'Dear Hrach,\n\nWelcome to the Armenian College of Nursing & Health Sciences. Your campus account is active. Please review the Student Handbook and your clinical clearance requirements.\n\nStudent Services', 150),
    mail(2, 'registrar@acnhs.am', DEMO.email, 'Your transcript is available', 'Dear Hrach,\n\nYour unofficial transcript for the completed terms is available in the student portal under Transcript.\n\nOffice of the Registrar', 14),
    mail(3, 'hub@acnhs.am', DEMO.email, 'Class link — Fundamentals of Nursing', 'Dear students,\n\nThe class link for Fundamentals of Nursing will be posted in the portal when the session begins.\n\nACNHS Hub', 3),
    mail(4, DEMO.email, 'student-services@acnhs.am', 'Question about open laboratory hours', 'Hello,\n\nCould you confirm the open skills laboratory hours for this week?\n\nThank you,\nHrach Vardanyan', 5)
  ];

  // Weekly class schedule for the demo group (current-term nursing courses): classroom theory, clinical placements and the nursing skills laboratory
  var GROUP_UUID = '9d3f7a10-0000-4000-8000-000000000601';
  function sched(n, code, name, type, days, start, end, location) {
    var row = { id: '9d3f7a10-0000-4000-8000-0000000007' + pad(n), group_id: GROUP_UUID, course_code: code, course_name: name,
      session_type: type, location: location || null, semester: 'Fall Semester 2026',
      start_time: start, end_time: end, monday: false, tuesday: false, wednesday: false, thursday: false, friday: false, saturday: false, sunday: false };
    days.forEach(function (d) { row[d] = true; });
    return row;
  }
  var schedule = [
    // Theory
    sched(1, 'NURS 201', 'Fundamentals of Nursing', 'theory', ['monday', 'wednesday'], '09:00', '10:30', 'Room 204'),
    sched(2, 'NURS 203', 'Pharmacology I', 'theory', ['monday', 'wednesday'], '11:00', '12:30', 'Room 204'),
    sched(3, 'NURS 202', 'Health Assessment', 'theory', ['tuesday', 'thursday'], '15:00', '16:30', 'Room 108'),
    sched(4, 'NURS 203', 'Pharmacology I — Case Review', 'theory', ['friday'], '09:00', '10:30', 'Room 112'),
    // Nursing skills laboratory
    sched(5, 'NURS 202', 'Physical Assessment Lab', 'skills', ['monday'], '13:30', '15:30', 'Skills Laboratory B'),
    sched(6, 'NURS 201', 'Fundamental Nursing Skills Lab', 'skills', ['wednesday'], '13:30', '15:30', 'Skills Laboratory A'),
    sched(7, 'NURS 203', 'Medication Administration Lab', 'skills', ['friday'], '11:00', '13:00', 'Simulation Center'),
    // Clinical placements
    sched(8, 'NURS 201', 'Fundamentals Clinical Practicum', 'clinical', ['tuesday', 'thursday'], '07:30', '13:30', 'Partner Hospital · Ward 3'),
    sched(9, 'NURS 202', 'Health Assessment Clinical', 'clinical', ['friday'], '14:00', '17:00', 'Community Health Clinic')
  ];

  // ── Tables ──
  var TABLES = {
    students: [student],
    applications: [application],
    application_light: [application],
    student_grades: grades,
    transfer_credits: transfers,
    certificates: certificates,
    courses: courses,
    invoices: invoices,
    email_history: emails,
    class_join_links: [],
    profile_update_requests: [],
    student_form_submissions: [],
    user_activity_log: [],
    portal_alerts: [],
    student_groups: [{ id: GROUP_UUID, name: DEMO.group }],
    group_course_schedule: schedule,
    published_notes: []
  };

  // ── Minimal PostgREST emulation ──
  function getPath(row, path) {
    var parts = path.split(/->>|->/);
    var v = row;
    for (var i = 0; i < parts.length; i++) { v = v == null ? undefined : v[parts[i]]; }
    return v;
  }
  function norm(v) { return v == null ? '' : String(v); }
  function parseList(s) { return s.replace(/^\(|\)$/g, '').split(',').map(function (x) { return x.replace(/^"|"$/g, ''); }); }

  function testOne(row, col, expr) {
    var v = getPath(row, col);
    var neg = false;
    if (expr.indexOf('not.') === 0) { neg = true; expr = expr.slice(4); }
    var dot = expr.indexOf('.');
    var op = expr.slice(0, dot), arg = expr.slice(dot + 1);
    var ok;
    switch (op) {
      case 'eq': ok = norm(v) === arg; break;
      case 'neq': ok = norm(v) !== arg; break;
      case 'gt': ok = Number(v) > Number(arg) || (isNaN(Number(v)) && norm(v) > arg); break;
      case 'gte': ok = Number(v) >= Number(arg) || (isNaN(Number(v)) && norm(v) >= arg); break;
      case 'lt': ok = Number(v) < Number(arg) || (isNaN(Number(v)) && norm(v) < arg); break;
      case 'lte': ok = Number(v) <= Number(arg) || (isNaN(Number(v)) && norm(v) <= arg); break;
      case 'in': ok = parseList(arg).indexOf(norm(v)) !== -1; break;
      case 'is': ok = arg === 'null' ? v == null : (arg === 'true' ? v === true : arg === 'false' ? v === false : false); break;
      case 'like': case 'ilike': {
        var re = new RegExp('^' + arg.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/%/g, '.*') + '$', op === 'ilike' ? 'i' : '');
        ok = re.test(norm(v)); break;
      }
      default: ok = true;
    }
    return neg ? !ok : ok;
  }
  // "(a.eq.1,b.eq.2)" -> match any
  function testOr(row, expr) {
    var inner = expr.replace(/^\(|\)$/g, '');
    return inner.split(/,(?![^()]*\))/).some(function (part) {
      var i = part.indexOf('.');
      return testOne(row, part.slice(0, i), part.slice(i + 1));
    });
  }

  function respond(body, status, extra) {
    var headers = Object.assign({ 'Content-Type': 'application/json' }, extra || {});
    return new Response(body == null ? null : JSON.stringify(body), { status: status || 200, headers: headers });
  }

  function restQuery(table, search, method, init) {
    var rows = TABLES[table] ? TABLES[table].slice() : [];
    var params = new URLSearchParams(search);
    params.forEach(function (value, key) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].indexOf(key) !== -1) return;
      if (key === 'or') { rows = rows.filter(function (r) { return testOr(r, value); }); return; }
      if (key === 'and') { rows = rows.filter(function (r) { return testOr(r, value); }); return; }
      rows = rows.filter(function (r) { return testOne(r, key, value); });
    });
    var order = params.get('order');
    if (order) {
      var parts = order.split(',').map(function (o) { var p = o.split('.'); return { col: p[0], desc: p[1] === 'desc' }; });
      rows.sort(function (a, b) {
        for (var i = 0; i < parts.length; i++) {
          var x = getPath(a, parts[i].col), y = getPath(b, parts[i].col);
          if (x === y) continue;
          var r = x == null ? 1 : y == null ? -1 : (x > y ? 1 : -1);
          return parts[i].desc ? -r : r;
        }
        return 0;
      });
    }
    var off = Number(params.get('offset') || 0), lim = params.get('limit');
    if (off) rows = rows.slice(off);
    if (lim != null) rows = rows.slice(0, Number(lim));

    var headers = (init && init.headers) ? new Headers(init.headers) : new Headers();
    var wantsObject = /vnd\.pgrst\.object/.test(headers.get('Accept') || '');
    var cr = { 'Content-Range': rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0' };
    if (method === 'HEAD') return new Response(null, { status: 200, headers: cr });
    if (wantsObject) {
      if (rows.length !== 1) {
        return respond({ code: 'PGRST116', details: 'The result contains ' + rows.length + ' rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' }, 406);
      }
      return respond(rows[0], 200, cr);
    }
    return respond(rows, 200, cr);
  }

  function parseBody(init) {
    try { return init && typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch (_) { return null; }
  }

  var DEMO_TRANSCRIPT = {
    issueDate: '2026-12-08',
    codes: { standard: 'TR-2026-ACNHS-9000001-20C370F6', ministry: 'TR-2026-ACNHS-9000001-AC04DC39', useval: 'TR-2026-ACNHS-9000001-F1EDD07E' },
    types: { standard: 'standard', ministry: 'ministry', useval: 'us-evaluation' },
    // SHA-256 document fingerprints stored with the three records (code + layout + issue date + hash of the demo academic record)
    fingerprints: {
      standard: 'AD3C34B1EB783F06920E7B010E2F1AD5CBCFB593D6E0AB051F18E1388BD21902',
      ministry: 'B49D9C9338DB0D1A1E8C82C9C07F14CB15276ADF9B3B2338B43881CFEDEE92E6',
      useval: '6B20501D713CCC88104B0E762FF1D3F26A7A2960C43B8D9F637459FE0ABE3501'
    }
  };
  var RPC = {
    // The verification page inside a demo session answers the same as the live database
    verify_transcript: function (args) {
      var code = String((args && args.p_code) || '').trim().toUpperCase();
      for (var k in DEMO_TRANSCRIPT.codes) {
        if (DEMO_TRANSCRIPT.codes[k] === code) {
          return [{ verification_code: code, status: 'valid', student_name: DEMO.name, program: 'Bachelor of Science in Nursing (BSN)', issue_date: DEMO_TRANSCRIPT.issueDate, transcript_type: DEMO_TRANSCRIPT.types[k] }];
        }
      }
      return [];
    },
    verify_application: function (args) {
      var v = String((args && args.p_control) || '').trim().toUpperCase();
      return v === application.control_number || v === application.reference_number
        ? [{ reference_number: application.reference_number, control_number: application.control_number, status: 'ENROLLED' }]
        : [];
    },
    verify_transcript_document: function (args) {
      var code = String((args && args.p_code) || '').trim().toUpperCase();
      var given = String((args && args.p_fingerprint) || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
      for (var k in DEMO_TRANSCRIPT.codes) {
        if (DEMO_TRANSCRIPT.codes[k] !== code) continue;
        var fp = DEMO_TRANSCRIPT.fingerprints[k];
        var integrity = !given ? 'not_provided' : (given.length >= 16 && given.length <= 64 && fp.indexOf(given) === 0 ? 'match' : 'mismatch');
        var ok = integrity === 'match';
        return [{ verification_code: code, status: 'valid', student_name: DEMO.name, program: 'Bachelor of Science in Nursing (BSN)', issue_date: DEMO_TRANSCRIPT.issueDate,
          transcript_type: DEMO_TRANSCRIPT.types[k], integrity: integrity, cumulative_gpa: ok ? 3.69 : null, total_credits: ok ? 32 : null, fingerprint: ok ? fp : null }];
      }
      return [];
    }
  };
  var DISABLED = 'This action is disabled in the demo account.';

  function handleFunction(name, init) {
    if (name === 'send-email') return respond({ success: true, demo: true, id: 'demo-' + Date.now() });
    if (name === 'portal-auth') {
      var req = parseBody(init) || {};
      if (req.action === 'transcript-codes') {
        // Real records in public.transcripts (student ACNHS-9000001), so scanning the demo transcript's QR verifies
        return respond({ ok: true, demo: true, issueDate: DEMO_TRANSCRIPT.issueDate, codes: DEMO_TRANSCRIPT.codes, fingerprints: DEMO_TRANSCRIPT.fingerprints });
      }
      // The enrollment questionnaire (final-form.html) works with the demo application only; no session token is issued
      if (req.action === 'applicant-open' && req.form === 'questionnaire') {
        if (req.control !== application.control_number || req.dateOfBirth !== application.date_of_birth) {
          return respond({ ok: false, code: 'not_found', error: 'No application matches this control number and date of birth.' }, 404);
        }
        return respond({ ok: true, demo: true, application: { id: application.id, control_number: application.control_number, applicant_name: application.applicant_name } });
      }
    }
    if (name === 'create-payment-intent') return respond({ error: 'Payments are disabled in the demo account. No charge was made.' }, 403);
    return respond({ ok: false, error: DISABLED }, 403);
  }

  function handle(input, init) {
    var url = '';
    try { url = typeof input === 'string' ? input : (input && input.url) || String(input); } catch (_) { url = ''; }
    var method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
    var u;
    try { u = new URL(url); } catch (_) { return Promise.resolve(respond([], 200)); }
    var path = u.pathname;

    if (path.indexOf('/rest/v1/rpc/') === 0) {
      var fn = RPC[decodeURIComponent(path.slice('/rest/v1/rpc/'.length).split('/')[0])];
      var args = parseBody(init) || {};
      return Promise.resolve(respond(fn ? fn(args) : [], 200));
    }
    if (path.indexOf('/rest/v1/') === 0) {
      var table = decodeURIComponent(path.slice('/rest/v1/'.length).split('/')[0]);
      if (method === 'GET' || method === 'HEAD') return Promise.resolve(restQuery(table, u.search, method, init));
      // Writes are accepted but never stored
      var body = parseBody(init);
      var prefer = (init && init.headers && new Headers(init.headers).get('Prefer')) || '';
      if (/return=representation/.test(prefer)) {
        var echo = Array.isArray(body) ? body : (body ? [body] : []);
        var withIds = echo.map(function (r, i) { return Object.assign({ id: 'demo-' + Date.now() + '-' + i }, r); });
        return Promise.resolve(respond(withIds, method === 'POST' ? 201 : 200));
      }
      return Promise.resolve(new Response(null, { status: method === 'POST' ? 201 : 204 }));
    }
    if (path.indexOf('/functions/v1/') === 0) {
      return Promise.resolve(handleFunction(path.slice('/functions/v1/'.length).split('/')[0], init));
    }
    if (path.indexOf('/storage/v1/') === 0) {
      if (method === 'GET') return Promise.resolve(respond({ error: 'Not available in the demo account.' }, 404));
      return Promise.resolve(respond({ Key: 'demo', path: 'demo' }, 200));
    }
    if (path.indexOf('/auth/v1/') === 0) return Promise.resolve(respond({ user: null, session: null }, 200));
    return Promise.resolve(respond({ ok: false, error: DISABLED }, 403));
  }

  var SESSION_KEYS = ['adminToken', 'portalToken', 'isStudentViewer', 'viewerAccountEmail', 'viewerActiveStudentId', 'studentPortalStatus', 'userName', 'userRole'];

  // Signs the browser in as the demo student (no admin/portal token, not a viewer session)
  function startSession() {
    [sessionStorage, localStorage].forEach(function (st) {
      SESSION_KEYS.forEach(function (k) { st.removeItem(k); });
      st.setItem('isLoggedIn', 'true');
      st.setItem('isAdmin', 'false');
      st.setItem('primaryAdmin', 'false');
      st.setItem('isApplicationLogin', 'false');
      st.setItem('userEmail', DEMO.email);
      st.setItem('userId', DEMO.studentId);
      st.setItem('studentRecordId', DEMO.recordId);
      st.setItem('studentApplicationId', DEMO.applicationId);
      st.setItem('studentInstitutionalEmail', DEMO.email);
      st.setItem('studentPersonalEmail', DEMO.personalEmail);
      st.setItem('studentGroup', DEMO.group);
      st.setItem('studentPortalStatus', 'enrolled');
    });
    sessionStorage.setItem('demoStudent', 'true');
    localStorage.setItem('demoStudent', 'true');
  }

  root.ACNHS_DEMO = {
    active: active,
    application: { control: application.control_number, dateOfBirth: application.date_of_birth },
    startSession: startSession,
    handle: handle,
    rpc: RPC,
    helpers: { NOW: NOW, iso: iso, ts: ts, pad: pad, addDays: addDays, terms: { current: T0, previous: T1, start: T2 }, termLabel: termLabel, termStart: termStart,
      groupId: GROUP_UUID, courseTemplate: COURSE_TEMPLATE, currentCourses: grades.filter(function (g) { return g.grade === 'IP'; }) },
    account: { email: DEMO.email, name: DEMO.name, studentId: DEMO.studentId, recordId: DEMO.recordId, applicationId: DEMO.applicationId, group: DEMO.group, personalEmail: DEMO.personalEmail },
    tables: TABLES
  };
})(window);
