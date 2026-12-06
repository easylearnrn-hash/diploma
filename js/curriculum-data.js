/*
 * ACNHS curriculum — single authoritative data source.
 *
 * Every credit, hour, subtotal and total shown on index.html, academic-catalog.html and the
 * program picker is calculated from the course records below. To change the curriculum, edit
 * the course records here; nothing else needs to be updated.
 *
 * Rules for this file:
 *  - Only values that appear in the approved published curriculum may be entered. Never estimate.
 *  - A category that the published curriculum does not itemize is left out of the course record
 *    and is shown as "Not separately itemized" (see PENDING_CATEGORIES).
 *  - officialCreditRequirement stays null until the Office of Academic Affairs confirms the full
 *    program credit requirement. While null, pages show the credits calculated from the listed courses.
 */
(function (root) {
  'use strict';

  var DELIVERY = { theory: 'Online', inPerson: 'In person' };

  // Categories the published curriculum does not itemize (no hours may be shown for them)
  var PENDING_CATEGORIES = ['simulation', 'directCare', 'observation', 'osce'];

  var SPECIALTY_LABELS = {
    medsurg: 'Medical-Surgical Nursing',
    maternal: 'Maternal & Newborn Nursing',
    pediatric: 'Pediatric Nursing',
    psychiatric: 'Psychiatric & Mental Health Nursing',
    geriatric: 'Geriatric Nursing',
    community: 'Community & Public Health Nursing',
    fundamentals: 'Other: Fundamentals of Nursing',
    capstone: 'Other: Capstone clinical course'
  };
  var SPECIALTY_ORDER = ['medsurg', 'maternal', 'pediatric', 'psychiatric', 'geriatric', 'community', 'fundamentals', 'capstone'];

  // c(code, title, credits, {theory, sciLab, skillsLab, clinical}, options)
  function c(code, title, credits, h, o) {
    o = o || {};
    h = h || {};
    return {
      code: code, title: title, credits: credits,
      theory: h.theory || 0, sciLab: h.sciLab || 0, skillsLab: h.skillsLab || 0, clinical: h.clinical || 0,
      hoursPublished: o.hoursPublished !== false,
      specialty: o.specialty || null,
      integratedInto: o.integratedInto || null
    };
  }

  var PROGRAMS = {
    bsn: {
      id: 'bsn', short: 'BSN', name: 'Bachelor of Science in Nursing', years: 4,
      officialCreditRequirement: null,
      plan: [
        { title: 'Foundational Sciences', semesters: [
          { n: 1, courses: [
            c('BIO 101', 'Human Anatomy with Lab', 4, { theory: 45, sciLab: 45 }),
            c('ENG 101', 'English Composition', 3, null, { hoursPublished: false }),
            c('PSY 101', 'Introduction to Psychology', 3, null, { hoursPublished: false }),
            c('HCS 100', 'Introduction to Healthcare Systems', 3, null, { hoursPublished: false }),
            c('GEN ED', 'General Education Elective', 3, null, { hoursPublished: false })
          ] },
          { n: 2, courses: [
            c('BIO 102', 'Human Physiology with Lab', 4, { theory: 45, sciLab: 45 }),
            c('BIO 201', 'Microbiology with Lab', 4, { theory: 45, sciLab: 45 }),
            c('SOC 101', 'Sociology / Cultural Diversity', 3, null, { hoursPublished: false }),
            c('COM 101', 'Oral Communication', 3, null, { hoursPublished: false }),
            c('NURS 100', 'Introduction to Nursing Concepts', 2, null, { hoursPublished: false })
          ] }
        ] },
        { title: 'Foundations of Professional Nursing', semesters: [
          { n: 3, courses: [
            c('NURS 201', 'Fundamentals of Nursing', 6, { theory: 60, clinical: 135 }, { specialty: 'fundamentals' }),
            c('NURS 202', 'Health Assessment', 3, { theory: 30, skillsLab: 45 }),
            c('NURS 203', 'Pharmacology I', 3, { theory: 45 })
          ] },
          { n: 4, courses: [
            c('NURS 210', 'Medical-Surgical Nursing I', 6, { theory: 60, clinical: 135 }, { specialty: 'medsurg' }),
            c('NURS 211', 'Geriatric Nursing', null, null, { specialty: 'geriatric', integratedInto: 'NURS 210' }),
            c('NURS 212', 'Pharmacology II', 3, { theory: 45 })
          ] }
        ] },
        { title: 'Specialty Nursing', semesters: [
          { n: 5, courses: [
            c('NURS 301', 'Maternal & Newborn Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'maternal' })
          ] },
          { n: 6, courses: [
            c('NURS 302', 'Pediatric Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'pediatric' }),
            c('NURS 303', 'Nursing Research', 3, { theory: 45 })
          ] }
        ] },
        { title: 'Advanced & Professional Practice', semesters: [
          { n: 7, courses: [
            c('NURS 401', 'Psychiatric/Mental Health Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'psychiatric' }),
            c('NURS 402', 'Community & Public Health Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'community' })
          ] },
          { n: 8, courses: [
            c('NURS 410', 'Advanced Medical-Surgical Nursing', 6, { theory: 60, clinical: 135 }, { specialty: 'medsurg' }),
            c('NURS 411', 'Leadership & Nursing Management', 3, { theory: 45 }),
            c('NURS 420', 'Capstone Preceptorship', 5, { clinical: 180 }, { specialty: 'capstone' })
          ] }
        ] }
      ]
    },

    asn: {
      id: 'asn', short: 'ASN', name: 'Associate of Science in Nursing', years: 3,
      officialCreditRequirement: null,
      plan: [
        { title: 'Prerequisites', semesters: [
          { n: 1, courses: [
            c('BIO 101', 'Human Anatomy with Lab', 4, { theory: 45, sciLab: 45 }),
            c('ENG 101', 'English Composition', 3, null, { hoursPublished: false }),
            c('PSY 101', 'Introduction to Psychology', 3, null, { hoursPublished: false }),
            c('GEN ED', 'General Education Elective', 3, null, { hoursPublished: false })
          ] },
          { n: 2, courses: [
            c('BIO 102', 'Human Physiology with Lab', 4, { theory: 45, sciLab: 45 }),
            c('BIO 201', 'Microbiology with Lab', 4, { theory: 45, sciLab: 45 }),
            c('SOC 101', 'Sociology / Cultural Diversity', 3, null, { hoursPublished: false }),
            c('COM 101', 'Oral Communication', 3, null, { hoursPublished: false })
          ] }
        ] },
        { title: 'Core Nursing Begins', semesters: [
          { n: 3, courses: [
            c('NURS 201', 'Fundamentals of Nursing', 6, { theory: 60, clinical: 120 }, { specialty: 'fundamentals' }),
            c('NURS 202', 'Health Assessment', 3, { theory: 30, skillsLab: 45 }),
            c('NURS 203', 'Pharmacology I', 3, { theory: 45 })
          ] },
          { n: 4, courses: [
            c('NURS 210', 'Medical-Surgical Nursing I', 6, { theory: 60, clinical: 135 }, { specialty: 'medsurg' }),
            c('NURS 211', 'Geriatric Nursing', null, null, { specialty: 'geriatric', integratedInto: 'NURS 210' }),
            c('NURS 212', 'Pharmacology II', 3, { theory: 45 })
          ] }
        ] },
        { title: 'Specialty & Advanced Practice', semesters: [
          { n: 5, courses: [
            c('NURS 301', 'Maternal & Newborn Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'maternal' }),
            c('NURS 302', 'Pediatric Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'pediatric' })
          ] },
          { n: 6, courses: [
            c('NURS 401', 'Psychiatric/Mental Health Nursing', 5, { theory: 45, clinical: 90 }, { specialty: 'psychiatric' }),
            c('NURS 410', 'Advanced Medical-Surgical Nursing', 6, { theory: 60, clinical: 135 }, { specialty: 'medsurg' }),
            c('NURS 420', 'Capstone Clinical Integration', 4, { clinical: 150 }, { specialty: 'capstone' })
          ] }
        ] }
      ]
    }
  };
  PROGRAMS.adn = PROGRAMS.asn; // the homepage calls the associate program "ADN"

  // ── Calculations ─────────────────────────────────────────────
  function sum(list, fn) { var t = 0; for (var i = 0; i < list.length; i++) t += fn(list[i]) || 0; return t; }
  function semesterCourses(y) { var l = []; y.semesters.forEach(function (s) { l = l.concat(s.courses); }); return l; }
  function allCourses(p) { var l = []; p.plan.forEach(function (y) { l = l.concat(semesterCourses(y)); }); return l; }
  function credits(courses) { return sum(courses, function (x) { return x.credits; }); }
  function contact(x) { return x.theory + x.sciLab + x.skillsLab + x.clinical; }

  function totals(p) {
    var l = allCourses(p);
    return {
      credits: credits(l),
      theory: sum(l, function (x) { return x.theory; }),
      sciLab: sum(l, function (x) { return x.sciLab; }),
      skillsLab: sum(l, function (x) { return x.skillsLab; }),
      clinical: sum(l, function (x) { return x.clinical; }),
      contact: sum(l, contact)
    };
  }

  function clinicalBySpecialty(p) {
    return SPECIALTY_ORDER.map(function (key) {
      var list = allCourses(p).filter(function (x) { return x.specialty === key; });
      return {
        key: key, label: SPECIALTY_LABELS[key], courses: list,
        hours: sum(list, function (x) { return x.clinical; }),
        integratedOnly: list.length > 0 && list.every(function (x) { return !!x.integratedInto; })
      };
    });
  }

  function unpublishedHourCourses(p) {
    return allCourses(p).filter(function (x) { return !x.hoursPublished && x.credits; });
  }

  function termOf(p, code) {
    var found = null;
    p.plan.forEach(function (y, yi) { y.semesters.forEach(function (s) {
      s.courses.forEach(function (x) { if (x.code === code && !found) found = { year: yi + 1, semester: s.n }; });
    }); });
    return found;
  }

  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function hoursLabel(x) {
    if (x.integratedInto) return 'Integrated';
    if (!x.hoursPublished) return '—';
    var parts = [];
    if (x.theory) parts.push(x.theory + ' theory');
    if (x.sciLab) parts.push(x.sciLab + ' science lab');
    if (x.skillsLab) parts.push(x.skillsLab + ' skills lab');
    if (x.clinical) parts.push(x.clinical + ' clinical');
    return parts.join(' · ');
  }

  function creditRequirementLabel(p) {
    var t = totals(p).credits;
    return p.officialCreditRequirement ? p.officialCreditRequirement + ' Credits' : t + ' Credits (listed courses)';
  }

  // ── Rendering ────────────────────────────────────────────────
  var STYLE_ID = 'acnhs-curriculum-styles';
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.cur-table{width:100%;border-collapse:collapse;margin:14px 0 8px;font-size:13px;}' +
      '.cur-table thead th{text-align:left;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.7px;color:var(--gold-400);padding:8px 12px;border-bottom:1px solid rgba(201,168,76,.25);}' +
      '.cur-table td{padding:9px 12px;color:var(--text-secondary);border-bottom:1px solid rgba(255,255,255,.05);vertical-align:top;}' +
      '.cur-table td.num,.cur-table th.num{text-align:right;white-space:nowrap;}' +
      '.cur-table td.num{font-weight:700;color:var(--gold-300);}' +
      '.cur-table td.na{color:var(--text-muted);font-style:italic;font-weight:400;}' +
      '.cur-table tr.sub td:first-child{padding-left:30px;}' +
      '.cur-table tr.total td{border-top:2px solid rgba(201,168,76,.3);font-weight:700;color:var(--gold-200);}' +
      '.cur-table-wrap{overflow-x:auto;}' +
      '.cur-note{font-size:12px;line-height:1.7;color:var(--text-muted);margin:8px 0 0;}' +
      '.cur-heading{font-family:"Playfair Display",Georgia,serif;font-size:15px;font-weight:700;color:var(--gold-300);margin:26px 0 4px;}' +
      '.cur-tag{display:inline-block;font-size:9px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;padding:2px 6px;border-radius:4px;border:1px solid rgba(201,168,76,.3);color:var(--gold-400);white-space:nowrap;margin-left:6px;}' +
      '.cur-badge{display:inline-block;font-size:9px;font-weight:700;background:rgba(34,197,94,.12);color:#86efac;border:1px solid rgba(34,197,94,.25);padding:2px 6px;border-radius:4px;letter-spacing:.5px;text-transform:uppercase;margin-left:6px;vertical-align:middle;}';
    document.head.appendChild(st);
  }

  function hourRow(label, value, delivery, cls) {
    var isNum = typeof value === 'number';
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + label + '</td>' +
      '<td class="' + (isNum ? 'num' : 'na') + '">' + (isNum ? fmt(value) : value) + '</td>' +
      '<td>' + (delivery || '') + '</td></tr>';
  }

  // Instructional-hour classification for a whole program
  function renderHourSummary(id, el) {
    var p = PROGRAMS[id]; if (!p || !el) return;
    ensureStyles();
    var t = totals(p), NI = 'Not separately itemized';
    var unpublished = unpublishedHourCourses(p).map(function (x) { return x.code; });
    el.innerHTML =
      '<div class="cur-table-wrap"><table class="cur-table"><thead><tr><th>Instructional category</th><th class="num">Hours</th><th>Delivery</th></tr></thead><tbody>' +
      hourRow('Theoretical instruction', t.theory, DELIVERY.theory) +
      hourRow('Science laboratory', t.sciLab, DELIVERY.inPerson) +
      hourRow('Nursing skills laboratory', t.skillsLab, DELIVERY.inPerson) +
      hourRow('Simulation', NI, DELIVERY.inPerson) +
      hourRow('Clinical-course hours (listed by course; setting not itemized)', t.clinical, DELIVERY.inPerson) +
      hourRow('Supervised direct patient care', NI, DELIVERY.inPerson, 'sub') +
      hourRow('Clinical observation', NI, DELIVERY.inPerson, 'sub') +
      hourRow('Clinical competency assessment &amp; OSCE', NI, DELIVERY.inPerson) +
      hourRow('Total documented contact hours', t.contact, '', 'total') +
      hourRow('Academic credits (listed courses)', t.credits, '', 'total') +
      '</tbody></table></div>' +
      '<p class="cur-note">Hours are the published course hours. &ldquo;Clinical-course hours&rdquo; are the hours the curriculum lists as clinical for each course; ' +
      'the published curriculum does not state how they divide between skills laboratory, simulation, hospital-based supervised direct patient care, ' +
      'clinical observation, and competency assessment, so no direct-patient-care figure is stated. ' +
      'Laboratory instruction, simulation, clinical observation, and competency assessments are not counted as supervised direct patient care. ' +
      (unpublished.length ? 'Contact hours are not published for ' + unpublished.join(', ') + ' and are excluded from the contact-hour total.' : '') + '</p>';
  }

  // Clinical-course hours by specialty (each course is counted once)
  function renderSpecialtyHours(id, el) {
    var p = PROGRAMS[id]; if (!p || !el) return;
    ensureStyles();
    var rows = clinicalBySpecialty(p).map(function (r) {
      var codes = r.courses.map(function (x) { return x.code; }).join(', ');
      if (!r.courses.length) {
        return '<tr><td>' + r.label + '</td><td class="na">—</td><td class="na">Not listed in the published curriculum</td></tr>';
      }
      if (r.integratedOnly) {
        return '<tr><td>' + r.label + '</td><td>' + codes + '</td><td class="na">Integrated within NURS 210 clinical &mdash; no separate hours listed</td></tr>';
      }
      return '<tr><td>' + r.label + '</td><td>' + codes + '</td><td class="num">' + fmt(r.hours) + '</td></tr>';
    }).join('');
    el.innerHTML =
      '<div class="cur-table-wrap"><table class="cur-table"><thead><tr><th>Specialty area</th><th>Course(s)</th><th class="num">Clinical-course hours</th></tr></thead><tbody>' + rows +
      '<tr class="total"><td colspan="2">Total clinical-course hours</td><td class="num">' + fmt(totals(p).clinical) + '</td></tr></tbody></table></div>' +
      '<p class="cur-note">Supervised direct patient care takes place within these clinical-course hours. The portion of each specialty that is direct patient care is not separately itemized in the published curriculum, so no figure is stated pending confirmation by the Office of Academic Affairs.</p>';
  }

  // Relationship between theory and clinical components, course by course
  function renderDeliveryTable(id, el) {
    var p = PROGRAMS[id]; if (!p || !el) return;
    ensureStyles();
    var rows = '';
    allCourses(p).filter(function (x) { return x.specialty; }).forEach(function (x) {
      var term = termOf(p, x.code);
      var rel;
      if (x.integratedInto) rel = 'Integrated within ' + x.integratedInto + '; no separate hours listed';
      else if (x.theory && x.clinical) rel = 'Integrated course: theory and clinical components in the same term';
      else rel = 'Clinical-only course; no theory component';
      rows += '<tr><td>' + esc(x.code) + ' ' + esc(x.title) + '</td><td>' + SPECIALTY_LABELS[x.specialty].replace('Other: ', '') + '</td>' +
        '<td>Sem. ' + term.semester + '</td>' +
        '<td class="num">' + (x.integratedInto ? '—' : (x.theory ? x.theory : '—')) + '</td>' +
        '<td class="num">' + (x.integratedInto ? '—' : (x.clinical ? x.clinical : '—')) + '</td>' +
        '<td>' + rel + '</td></tr>';
    });
    el.innerHTML =
      '<div class="cur-table-wrap"><table class="cur-table"><thead><tr><th>Course</th><th>Specialty area</th><th>Term</th>' +
      '<th class="num">Theory hrs<span class="cur-tag">Online</span></th><th class="num">Clinical hrs<span class="cur-tag">In person</span></th><th>Theory&ndash;clinical relationship</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  // Year / semester course plan with calculated subtotals (academic catalog)
  function renderPlan(id, el) {
    var p = PROGRAMS[id]; if (!p || !el) return;
    ensureStyles();
    var html = '';
    p.plan.forEach(function (y, yi) {
      var yc = credits(semesterCourses(y));
      html += (yi ? '<div class="section-divider"></div>' : '') +
        '<div class="year-block"><div class="year-header"><span class="year-badge">Year ' + (yi + 1) + '</span>' +
        '<span class="year-title">' + esc(y.title) + '</span><span class="year-credits">' + yc + ' Credits</span></div>';
      y.semesters.forEach(function (s) {
        html += '<div class="semester-label">Semester ' + s.n + '</div><table class="course-table"><thead><tr><th>Code</th><th>Course</th><th>Hours</th>' +
          '<th style="text-align:center;">Credits</th></tr></thead><tbody>';
        s.courses.forEach(function (x) {
          var badge = (x.theory && x.clinical) ? '<span class="concurrent" title="Theory and clinical components are listed within the same course and term">Theory + Clinical</span>' : '';
          var name = esc(x.title);
          if (x.integratedInto) name += ' <span style="font-size:10px;color:var(--text-muted);">(integrated within ' + x.integratedInto + ' clinical)</span>';
          html += '<tr><td class="course-code">' + esc(x.code) + '</td><td class="course-name">' + name + ' ' + badge + '</td>' +
            '<td class="hours">' + hoursLabel(x) + '</td><td class="credits">' + (x.credits == null ? '—' : x.credits) + '</td></tr>';
        });
        html += '</tbody><tfoot><tr><td colspan="3" class="course-credits-total">Semester Total</td><td class="credits" style="font-size:13px;font-weight:800;color:var(--gold-400);border-top:1px solid rgba(201,168,76,.15);text-align:center;">' +
          credits(s.courses) + '</td></tr></tfoot></table>';
      });
      html += '</div>';
    });
    var t = totals(p);
    html += '<div class="callout"><p>Program total, calculated from the courses listed above: <strong>' + t.credits + ' semester credits</strong>. ' +
      (p.officialCreditRequirement ? '' : 'The complete program credit requirement is pending confirmation by the Office of Academic Affairs; no credits have been added to the courses listed.') + '</p></div>';
    el.innerHTML = html;
  }

  // Course-by-course clinical-course hours (academic catalog §6)
  function renderClinicalTable(id, el) {
    var p = PROGRAMS[id]; if (!p || !el) return;
    ensureStyles();
    var rows = allCourses(p).filter(function (x) { return x.clinical > 0; }).map(function (x) {
      return '<tr><td>' + esc(x.title) + '</td><td>' + esc(x.code) + '</td><td>' + x.clinical + '</td></tr>';
    }).join('');
    el.innerHTML = '<table class="clin-table"><thead><tr><th>Course</th><th>Course Code</th><th style="text-align:right;">Clinical-Course Hours</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><td colspan="2"><strong>Total Clinical-Course Hours</strong></td><td>' + fmt(totals(p).clinical) + ' hours</td></tr></tfoot></table>';
  }

  // Fill any element with data-cur="<program>.<metric>"
  function fillMetrics(scope) {
    var nodes = (scope || document).querySelectorAll('[data-cur]');
    for (var i = 0; i < nodes.length; i++) {
      var parts = nodes[i].getAttribute('data-cur').split('.');
      var p = PROGRAMS[parts[0]]; if (!p) continue;
      var t = totals(p), m = parts[1], v = '';
      if (m === 'credits') v = String(t.credits);
      else if (m === 'creditsLabel') v = creditRequirementLabel(p);
      else if (m === 'clinical') v = fmt(t.clinical);
      else if (m === 'contact') v = fmt(t.contact);
      else if (m === 'years') v = String(p.years);
      nodes[i].textContent = v;
    }
  }

  root.ACNHS_CURRICULUM = {
    programs: PROGRAMS, specialtyLabels: SPECIALTY_LABELS, pendingCategories: PENDING_CATEGORIES,
    totals: function (id) { return totals(PROGRAMS[id]); },
    clinicalBySpecialty: function (id) { return clinicalBySpecialty(PROGRAMS[id]); },
    renderPlan: renderPlan, renderHourSummary: renderHourSummary, renderSpecialtyHours: renderSpecialtyHours,
    renderDeliveryTable: renderDeliveryTable, renderClinicalTable: renderClinicalTable, fillMetrics: fillMetrics,
    creditRequirementLabel: function (id) { return creditRequirementLabel(PROGRAMS[id]); }
  };
})(window);
