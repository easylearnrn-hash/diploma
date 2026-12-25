/*
 * Acceptance letter data: the single mapping from an application (public.applications row, payload included) and, once the
 * applicant is enrolled, the student record (public.students row) to the fields acceptance-letter.html prints.
 * Used by Student-page.html, admin-student-page.html and application-status.html so every copy of a letter carries the same data.
 *
 * Every date comes from the record (the admission decision in status_history), never from "today", so a letter reads the same
 * each time it is opened.
 */
(function (root) {
  'use strict';

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DECIDED = ['APPROVED', 'CONFIRMED', 'ACCEPTED', 'ACCEPTANCE LETTER SENT', 'ENROLLED', 'ACTIVE'];
  var VOID_STATUSES = ['REJECTED', 'DENIED', 'WITHDRAWN', 'CANCELLED', 'REVOKED'];

  function text(v) { return v == null ? '' : String(v).trim(); }
  function first() {
    for (var i = 0; i < arguments.length; i++) {
      var v = text(arguments[i]);
      if (v && v !== '—' && v !== '-' && v.toUpperCase() !== 'N/A' && v.toUpperCase() !== 'TBD') return v;
    }
    return '';
  }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function list(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') { try { var p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch (_) { return []; } }
    return [];
  }

  // { iso: 'YYYY-MM-DD', display: '25 December 1986' } without time-zone shifts for plain dates
  function dateParts(value) {
    var s = text(value);
    if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    var y, mo, d;
    if (m && !/^[T ]\d{2}:\d{2}/.test(s.slice(10))) {
      y = +m[1]; mo = +m[2]; d = +m[3];
    } else {
      var t = new Date(s);
      if (isNaN(t.getTime())) return null;
      // Timestamps are shown as the date in Yerevan, where the decision was made
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Yerevan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t).split('-');
      y = +parts[0]; mo = +parts[1]; d = +parts[2];
    }
    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { iso: y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'), display: d + ' ' + MONTHS[mo - 1] + ' ' + y };
  }

  // "Spring Semester 2026 (Early – Mid January)" -> { label: 'Spring Semester 2026', season: 'Spring', year: 2026 }
  function termParts(value) {
    var label = text(value).replace(/\s*\(.*\)\s*$/, '').trim();
    var m = label.match(/\b(Spring|Summer|Fall|Autumn|Winter)\b\D*(\d{4})/i);
    if (!m) return { label: label, season: '', year: 0 };
    var season = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    if (season === 'Autumn') season = 'Fall';
    return { label: label, season: season, year: +m[2] };
  }

  function academicYearFor(term, fallbackIso) {
    var y = term.year;
    if (y) {
      return term.season === 'Fall' ? y + '–' + (y + 1) : (y - 1) + '–' + y;
    }
    var f = fallbackIso ? +fallbackIso.slice(0, 4) : new Date().getFullYear();
    var mo = fallbackIso ? +fallbackIso.slice(5, 7) : new Date().getMonth() + 1;
    return mo >= 8 ? f + '–' + (f + 1) : (f - 1) + '–' + f;
  }

  function commencementFor(term) {
    if (!term.year) return '';
    var month = { Spring: 'January', Summer: 'June', Fall: 'September', Winter: 'December' }[term.season];
    return month ? month + ' ' + term.year : '';
  }

  // The date the Admissions Committee approved the application
  function decisionDate(app, student) {
    var history = list(app.status_history).slice().sort(function (a, b) {
      return String(obj(a).changed_at || '').localeCompare(String(obj(b).changed_at || ''));
    });
    for (var i = 0; i < history.length; i++) {
      var h = obj(history[i]);
      if (DECIDED.indexOf(text(h.status).toUpperCase()) !== -1) {
        var p = dateParts(h.changed_at);
        if (p) return p;
      }
    }
    if (DECIDED.indexOf(text(app.status).toUpperCase()) !== -1) {
      var u = dateParts(app.status_updated_at);
      if (u) return u;
    }
    return dateParts(student.enrollment_date) || dateParts(first(app.submission_date, obj(app.payload).submissionDate, app.created_at));
  }

  function salutationFor(gender) {
    var g = text(gender).toLowerCase();
    if (g === 'female' || g === 'f' || g === 'woman') return 'Ms.';
    if (g === 'male' || g === 'm' || g === 'man') return 'Mr.';
    return '';
  }

  function isTransfer(p) {
    var v = p.isTransferStudent;
    return v === true || /^(yes|true|y|1)$/i.test(text(v));
  }

  function credentialFor(program) {
    if (/bachelor/i.test(program)) return "Bachelor's Degree";
    if (/associate/i.test(program)) return 'Associate Degree';
    if (/master/i.test(program)) return "Master's Degree";
    if (/certificate|diploma/i.test(program)) return 'Certificate';
    return "Bachelor's Degree";
  }

  function buildAcceptanceLetterData(application, studentRecord) {
    var app = obj(application);
    var student = obj(studentRecord);
    var p = obj(app.payload);
    var pm = obj(p.metadata);
    var sm = obj(student.metadata);

    var fullName = first(app.applicant_name, p.applicantName, p.full_name, [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' '), student.full_name, sm.full_name) || 'Applicant';
    var lastName = first(p.lastName, fullName.split(/\s+/).pop());
    var firstName = first(p.firstName, fullName.split(/\s+/)[0]);
    var dob = dateParts(first(app.date_of_birth, p.dobIso, p.dob, p.date_of_birth, p.dateOfBirth, pm.dob_iso, pm.date_of_birth, student.date_of_birth, sm.date_of_birth));
    var term = termParts(first(app.start_term, p.startTerm, p.startDate, student.start_term));
    var decided = decisionDate(app, student);
    var submitted = dateParts(first(app.submission_date, p.submissionDate, app.created_at));
    var program = first(student.program, app.program, p.programChoice, p.program) || 'Bachelor of Science in Nursing (BSN)';
    var address = first(p.addressLine, [p.address, p.address2, p.city, p.state, p.zipCode, p.country].filter(Boolean).join(', '));
    var studentId = first(student.student_id, /^ACNHS-\d+$/i.test(text(p.studentId)) ? p.studentId : '');
    var control = first(app.control_number, p.controlNumber);
    var reference = first(app.reference_number, p.referenceNumber);
    var transfer = isTransfer(p);
    var mode = first(student.study_mode, sm.study_mode).replace(/\s*\(.*$/, '') || 'Hybrid';
    var status = text(app.status).toUpperCase();

    return {
      documentType: 'Official Letter of Acceptance',
      documentId: first(app.document_id, p.documentId, control ? 'ACNHS-ACC-' + control.replace(/\D/g, '') : ''),
      referenceNumber: reference,
      applicationId: reference || text(app.id),
      controlNumber: control,
      studentId: studentId,
      issueDate: decided ? decided.display : '',
      issueDateIso: decided ? decided.iso : '',
      decisionDate: decided ? decided.display : '',
      submittedDate: submitted ? submitted.display : '',
      academicYear: academicYearFor(term, decided && decided.iso),
      fullName: fullName,
      firstName: firstName,
      lastName: lastName,
      salutation: salutationFor(first(p.gender, student.gender, sm.gender)),
      dob: dob ? dob.display : '',
      dobIso: dob ? dob.iso : '',
      nationality: first(p.nationality, student.nationality, sm.nationality),
      address: address,
      programName: program,
      credential: credentialFor(program),
      mode: mode,
      admissionType: transfer ? 'Transfer admission' : 'First-year admission',
      isTransfer: transfer,
      startDate: term.label,
      termLabel: term.label,
      commencement: commencementFor(term),
      authorizedOfficer: 'Hrachya Vardanyan',
      officerTitle: 'Chief Executive Officer',
      hash: first(app.verification_hash, p.verificationHash),
      qrCodeUrl: control
        ? 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=0&data=' + encodeURIComponent('https://www.acnhs.am/verify?ctrl=' + control)
        : '',
      isVoid: VOID_STATUSES.indexOf(status) !== -1
    };
  }

  // Only the columns the letter needs: application rows also hold the uploaded documents and screenshots (up to ~10 MB)
  var APP_COLUMNS = ['id', 'reference_number', 'control_number', 'document_id', 'verification_hash', 'applicant_name', 'program', 'start_term',
    'submission_date', 'status', 'status_updated_at', 'status_history', 'date_of_birth'].concat(
    ['applicantName', 'firstName', 'middleName', 'lastName', 'full_name', 'gender', 'nationality', 'addressLine', 'address', 'address2', 'city', 'state',
      'zipCode', 'country', 'isTransferStudent', 'startTerm', 'startDate', 'programChoice', 'program', 'dob', 'dobIso', 'date_of_birth', 'dateOfBirth',
      'studentId', 'documentId', 'controlNumber', 'referenceNumber', 'submissionDate', 'verificationHash']
      .map(function (k) { return 'p_' + k + ':payload->>' + k; })).join(',');

  // Folds the p_* columns of a row selected with ACCEPTANCE_LETTER_APP_COLUMNS back into row.payload
  function normalizeAcceptanceApplication(row) {
    if (!row) return null;
    var out = {}, payload = Object.assign({}, obj(row.payload));
    Object.keys(row).forEach(function (k) {
      if (k.indexOf('p_') === 0) { if (row[k] != null && row[k] !== '') payload[k.slice(2)] = row[k]; }
      else out[k] = row[k];
    });
    out.payload = payload;
    return out;
  }

  // The application without its uploaded documents and photo (view public.application_light, supabase/application-light-view.sql);
  // falls back to selecting the letter's fields from public.applications if the view is not there or not open to this visitor
  function fetchAcceptanceApplication(client, id) {
    if (!client || !id) return Promise.resolve(null);
    return client.from('application_light').select('*').eq('id', id).maybeSingle().then(function (res) {
      if (!res.error && res.data) return normalizeAcceptanceApplication(res.data);
      return client.from('applications').select(APP_COLUMNS).eq('id', id).maybeSingle().then(function (old) {
        if (old.error) throw old.error;
        return normalizeAcceptanceApplication(old.data);
      });
    });
  }

  root.ACCEPTANCE_LETTER_APP_COLUMNS = APP_COLUMNS;
  root.fetchAcceptanceApplication = fetchAcceptanceApplication;
  root.normalizeAcceptanceApplication = normalizeAcceptanceApplication;
  root.buildAcceptanceLetterData = buildAcceptanceLetterData;
  root.acceptanceLetterDecisionDate = function (application, studentRecord) {
    var d = decisionDate(obj(application), obj(studentRecord));
    return d ? d.iso : '';
  };
})(typeof window !== 'undefined' ? window : this);
