/*
 * ACNHS Student Handbook — academic-year editions.
 *
 * The academic year rolls over automatically on September 1 (2026–2027 starts
 * 1 Sep 2026, 2027–2028 starts 1 Sep 2027, ...). The live page help-handbook.html
 * always shows the current academic year; earlier editions stay available as
 * frozen copies for students from those cohorts.
 *
 * BEFORE each September 1 rollover, archive the outgoing edition:
 *   1. Copy help-handbook.html to help-handbook-YYYY-YYYY.html (the outgoing year),
 *      then follow the "archived edition" markers in help-handbook-2025-2026.html
 *      (static year text, noindex, data-handbook-edition on <body>).
 *   2. Add { startYear: YYYY, file: 'help-handbook-YYYY-YYYY.html' } to ARCHIVED below.
 *   3. Update the live help-handbook.html policy text for the new year, if it changed.
 */
(function () {
  var ARCHIVED = [
    { startYear: 2025, file: 'help-handbook-2025-2026.html' }
  ];

  var LIVE_PAGE = 'help-handbook.html';
  var DASH = '\u2013';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  function academicYearStart(date) {
    var d = date || new Date();
    return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
  }

  function label(startYear) {
    return startYear + DASH + (startYear + 1);
  }

  // Cohort lookup: "Fall Semester 2026" / "fall2026" -> 2026, "Spring Semester 2027" -> 2026
  function startYearForTerm(term) {
    var m = /(spring|fall)\D*(\d{4})/i.exec(term || '');
    if (!m) return null;
    var year = parseInt(m[2], 10);
    return m[1].toLowerCase() === 'spring' ? year - 1 : year;
  }

  function fileForStartYear(startYear) {
    var current = academicYearStart();
    if (startYear >= current) return LIVE_PAGE;
    for (var i = 0; i < ARCHIVED.length; i++) {
      if (ARCHIVED[i].startYear === startYear) return ARCHIVED[i].file;
    }
    return null;
  }

  function editions() {
    var current = academicYearStart();
    var list = [{ startYear: current, file: LIVE_PAGE, current: true }];
    ARCHIVED.slice()
      .filter(function (e) { return e.startYear < current; })
      .sort(function (a, b) { return b.startYear - a.startYear; })
      .forEach(function (e) { list.push({ startYear: e.startYear, file: e.file, current: false }); });
    return list;
  }

  function renderSelector(container, selectedStartYear) {
    if (!container) return;
    var list = editions();
    var wrap = document.createElement('label');
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:10px;font-size:11px;font-weight:700;' +
      'letter-spacing:1.5px;text-transform:uppercase;color:var(--text-muted);';
    wrap.appendChild(document.createTextNode('Handbook Edition'));

    var select = document.createElement('select');
    select.setAttribute('aria-label', 'Select handbook edition by academic year');
    select.style.cssText = 'background:var(--navy-700);color:var(--gold-300);border:1px solid var(--border-gold);' +
      'border-radius:var(--radius-sm);padding:8px 12px;font:600 13px Inter,sans-serif;cursor:pointer;';
    list.forEach(function (e) {
      var opt = document.createElement('option');
      opt.value = e.file;
      opt.textContent = label(e.startYear) + (e.current ? ' (Current)' : ' (Archived)');
      if (e.startYear === selectedStartYear) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener('change', function () { window.location.href = select.value; });
    wrap.appendChild(select);
    container.appendChild(wrap);

    var note = document.createElement('div');
    note.style.cssText = 'margin-top:8px;font-size:12px;color:var(--text-muted);';
    note.textContent = 'Students follow the handbook for the academic year in which they first enrolled.';
    container.appendChild(note);
  }

  // Live page: fill every [data-hb] placeholder and the document/social titles
  function applyCurrentEdition() {
    var start = academicYearStart();
    var yr = label(start);
    var values = {
      year: yr,
      effective: MONTHS[8] + ' 1, ' + start,
      version: yr + ' v1.0',
      copyright: yr
    };
    var nodes = document.querySelectorAll('[data-hb]');
    for (var i = 0; i < nodes.length; i++) {
      var v = values[nodes[i].getAttribute('data-hb')];
      if (v) nodes[i].textContent = v;
    }
    var title = 'ACNHS Student Handbook ' + yr + ' \u2014 Nursing Policies';
    document.title = title;
    ['meta[property="og:title"]', 'meta[name="twitter:title"]'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (el) el.setAttribute('content', title);
    });
    return start;
  }

  window.ACNHS_HANDBOOK = {
    academicYearStart: academicYearStart,
    label: label,
    startYearForTerm: startYearForTerm,
    fileForStartYear: fileForStartYear,
    editions: editions,
    renderSelector: renderSelector,
    applyCurrentEdition: applyCurrentEdition
  };
})();
