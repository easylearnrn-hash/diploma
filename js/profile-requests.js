// Admin hub: "Profile update requests" block and review window (table profile_update_requests, filled by Student-page.html).
// Deciding a request records status, note and reviewer only; the student record itself is changed on admin-student-page.html.
(function () {
  const COLUMNS = 'id,student_id,student_email,update_type,urgency,reason,description,form_data,status,submitted_at,created_at,reviewed_at,reviewed_by,admin_notes';
  const TYPES = {
    name_change: 'Legal name change', name_correction: 'Name spelling', contact_info: 'Contact details', emergency_contact: 'Emergency contact',
    address: 'Mailing address', citizenship: 'Citizenship or passport', date_of_birth: 'Date of birth', other: 'Something else'
  };
  const FIELDS = {
    current_name: 'Current name', new_name: 'New name', current_dob: 'Current date of birth', new_dob: 'New date of birth', new_phone: 'New phone',
    new_email: 'New email', new_address: 'New address', new_city: 'City', new_country: 'Country'
  };
  const DOCUMENTS = {
    marriage_cert: 'Marriage certificate', court_order: 'Court order', id_card: 'ID card', birth_cert: 'Birth certificate', baptism_cert: 'Baptism certificate',
    contact_id: 'Emergency contact ID', lease_agreement: 'Lease agreement', residence_cert: 'Certificate of residence', citizenship_cert: 'Citizenship certificate',
    naturalization_cert: 'Naturalization certificate', relevant_document: 'Supporting document', official_letter: 'Official letter'
  };
  const DONE = { approved: 'Approved', completed: 'Completed', rejected: 'Declined' };
  const RANK = { critical: 0, urgent: 1 };
  const NOT_DATA = ['supporting_documents', 'uploaded_files_count', 'uploaded_files_names'];
  // Files come from students: anything else is never opened, because it would run with the rights of this page
  const SAFE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

  const el = id => document.getElementById(id);
  const words = value => String(value || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  const isOpen = r => !DONE[r.status];
  const sentAt = r => r.submitted_at || r.created_at;
  const day = value => value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const state = { rows: [], students: {}, view: 'open', selected: null, files: {}, blobs: [], loadedAt: 0, loaded: false, loading: null, answers: 0 };

  function ago(value) {
    const hours = Math.floor((Date.now() - new Date(value)) / 3600000);
    if (!(hours >= 1)) return 'just now';
    if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
    const days = Math.floor(hours / 24);
    return days < 30 ? days + (days === 1 ? ' day ago' : ' days ago') : day(value);
  }
  const typeName = r => TYPES[r.update_type] || words(r.update_type) || 'Profile update';
  const studentName = r => state.students[r.student_id]?.full_name || r.student_email || r.student_id || 'Unknown student';
  const urgencyTag = r => r.urgency in RANK ? `<em class="prq-tag ${r.urgency}">${words(r.urgency)}</em>` : '';
  const openRows = () => state.rows.filter(isOpen).sort((a, b) => (RANK[a.urgency] ?? 2) - (RANK[b.urgency] ?? 2) || new Date(sentAt(a)) - new Date(sentAt(b)));

  // Callers that arrive while a request is running share it
  function load() {
    return state.loading ||= fetchRequests().finally(() => { state.loading = null; });
  }

  async function fetchRequests() {
    state.loadedAt = Date.now();
    const answers = state.answers;
    try {
      const { data, error } = await db.from('profile_update_requests').select(COLUMNS).order('submitted_at', { ascending: false }).limit(300);
      if (error) throw error;
      const rows = data || [];
      const missing = [...new Set(rows.map(r => r.student_id).filter(id => id && !state.students[id]))];
      if (missing.length) {
        const { data: students } = await db.from('students').select('id,student_id,full_name').in('student_id', missing);
        (students || []).forEach(s => { state.students[s.student_id] = s; });
      }
      // An answer given in the meantime is newer than this list
      if (answers === state.answers) state.rows = rows;
      state.loaded = true;
      renderBlock();
    } catch (error) {
      console.error('Profile requests could not be loaded:', error);
      el('profileRequestsBlock').classList.remove('waiting');
      el('profileRequestsCount').textContent = '–';
      el('profileRequestsNext').textContent = 'The requests could not be loaded. Click to try again.';
      return false;
    }
    return true;
  }

  function renderBlock() {
    const waiting = openRows();
    el('profileRequestsBlock').classList.toggle('waiting', waiting.length > 0);
    el('profileRequestsCount').textContent = waiting.length;
    el('profileRequestsNext').innerHTML = waiting.length
      ? `Next: <b>${escapeHtml(studentName(waiting[0]))}</b>, ${escapeHtml(typeName(waiting[0]).toLowerCase())}, sent ${ago(sentAt(waiting[0]))} ${urgencyTag(waiting[0])}`
      : 'No student is waiting for an answer.';
    el('profileRequestsAction').textContent = waiting.length ? 'Review' : 'View all';
  }

  function renderList() {
    const waiting = openRows();
    const done = state.rows.filter(r => !isOpen(r));
    const rows = state.view === 'open' ? waiting : done;
    if (!rows.some(r => r.id === state.selected)) state.selected = null;
    document.querySelectorAll('#profileRequestsDialog [data-view]').forEach(tab => {
      tab.setAttribute('aria-pressed', tab.dataset.view === state.view);
      tab.querySelector('b').textContent = tab.dataset.view === 'open' ? waiting.length : done.length;
    });
    el('profileRequestsList').innerHTML = rows.map(r => `
      <article class="prq-item">
        <button type="button" class="prq-row" data-request="${escapeHtml(r.id)}" aria-expanded="${r.id === state.selected}">
          <span class="prq-who"><strong>${escapeHtml(studentName(r))}</strong><small>${escapeHtml(typeName(r))}</small></span>
          ${isOpen(r) ? urgencyTag(r) : `<em class="prq-tag ${r.status === 'rejected' ? 'declined' : 'approved'}">${DONE[r.status]}</em>`}
          <time>${ago(isOpen(r) ? sentAt(r) : r.reviewed_at || sentAt(r))}</time>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        ${r.id === state.selected ? details(r) : ''}
      </article>`).join('') || `<p class="prq-empty">${state.view === 'open' ? 'All caught up. No student is waiting for an answer.' : 'No request has been answered yet.'}</p>`;
    if (state.selected) renderFiles(state.selected);
  }

  function details(r) {
    const form = r.form_data && typeof r.form_data === 'object' ? r.form_data : {};
    const facts = Object.entries(form).filter(([key, value]) => value && typeof value !== 'object' && !NOT_DATA.includes(key))
      .map(([key, value]) => [FIELDS[key] || words(key), key.endsWith('_dob') ? day(value + 'T12:00') : value, key.startsWith('new_')]);
    const promised = Array.isArray(form.supporting_documents) ? form.supporting_documents.map(d => DOCUMENTS[d] || words(d)).join(', ') : '';
    const student = state.students[r.student_id];
    return `
      <div class="prq-details">
        <dl>
          ${facts.map(([label, value, isNew]) => `<div${isNew ? ' class="new"' : ''}><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}
          <div class="wide"><dt>Reason</dt><dd>${escapeHtml(r.reason || r.description || 'Not given')}</dd></div>
          ${promised ? `<div class="wide"><dt>Documents the student can provide</dt><dd>${escapeHtml(promised)}</dd></div>` : ''}
          <div class="wide"><dt>Uploaded files</dt><dd id="profileRequestFiles">Loading…</dd></div>
          <div><dt>Student</dt><dd>${escapeHtml([r.student_id, r.student_email].filter(Boolean).join(' · '))}</dd></div>
          <div><dt>Sent</dt><dd>${day(sentAt(r))}</dd></div>
          ${isOpen(r) ? '' : `<div class="wide"><dt>${DONE[r.status]}</dt><dd>${escapeHtml([day(r.reviewed_at), r.reviewed_by].filter(Boolean).join(' by '))}${r.admin_notes ? '<br>' + escapeHtml(r.admin_notes) : ''}</dd></div>`}
        </dl>
        ${isOpen(r) ? `
        <label for="profileRequestNote">Office note (optional)</label>
        <textarea id="profileRequestNote" rows="2" placeholder="For example: passport checked, or why it was declined">${escapeHtml(r.admin_notes || '')}</textarea>
        <p class="prq-hint">Approving does not change the student’s record. Make the change in the record first, then approve.</p>` : ''}
        <p class="prq-error" id="profileRequestError" role="alert"></p>
        <div class="prq-actions">
          ${student ? `<button type="button" class="btn ghost" data-record="${escapeHtml(student.id)}">Open student record</button>` : ''}
          ${isOpen(r)
            ? '<button type="button" class="btn prq-decline" data-decide="rejected">Decline</button><button type="button" class="btn prq-approve" data-decide="approved">Approve</button>'
            : '<button type="button" class="btn ghost" data-decide="pending">Reopen request</button>'}
        </div>
      </div>`;
  }

  function toBlobUrl(dataUrl) {
    const [, type, body] = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl) || [];
    if (!SAFE_TYPES.includes(type)) return null;
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(body), c => c.charCodeAt(0))], { type }));
    state.blobs.push(url);
    return { url, image: type !== 'application/pdf' };
  }

  // One stored file is an object, the same object as JSON text, a data URL or a link, depending on when it was sent
  async function readFile(entry, index) {
    let file = entry;
    if (typeof entry === 'string') {
      try { file = JSON.parse(entry); } catch (_) { file = { data: entry }; }
    }
    const source = String(file?.data || file?.url || file?.public_url || '');
    const name = file?.name || 'File ' + (index + 1);
    try {
      if (source.startsWith('data:')) return { name, ...toBlobUrl(source) };
      if (source.startsWith('https://')) return { name, url: await acnhsSignedUrl(source) };
    } catch (error) { console.error('Uploaded file could not be read:', name, error); }
    return { name };
  }

  // Files are large, so they are only fetched for the request that is opened
  async function renderFiles(id) {
    if (!state.files[id]) {
      const { data, error } = await db.from('profile_update_requests').select('supporting_documents_files').eq('id', id).maybeSingle();
      if (!error) state.files[id] = await Promise.all((data?.supporting_documents_files || []).map(readFile));
    }
    const box = el('profileRequestFiles');
    if (!box || state.selected !== id) return;
    const files = state.files[id];
    if (!files) { box.textContent = 'The files could not be loaded. Close this request and open it again.'; return; }
    box.innerHTML = files.map(f => f.url
      ? `<a class="prq-file" href="${escapeHtml(f.url)}" target="_blank" rel="noopener">${f.image ? `<img src="${escapeHtml(f.url)}" alt="">` : `<i aria-hidden="true">${f.image === false ? 'PDF' : 'FILE'}</i>`}<span>${escapeHtml(f.name)}</span></a>`
      : `<span class="prq-file"><i aria-hidden="true">?</i><span>${escapeHtml(f.name)} (cannot be opened)</span></span>`).join('') || 'None';
  }

  async function decide(status, buttons) {
    const request = state.rows.find(r => r.id === state.selected);
    const reopen = status === 'pending';
    const change = {
      status,
      reviewed_at: reopen ? null : new Date().toISOString(),
      reviewed_by: reopen ? null : sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail') || 'admin'
    };
    if (!reopen) change.admin_notes = el('profileRequestNote').value.trim() || null;
    buttons.forEach(b => { b.disabled = true; });
    try {
      // Only when nobody else has answered it in the meantime
      const query = db.from('profile_update_requests').update(change).eq('id', request.id);
      const { data, error } = await (request.status == null ? query.is('status', null) : query.eq('status', request.status)).select('id');
      if (error) throw error;
      const changed = !!data?.length;
      state.answers++;
      // Looked up again: a refresh may have replaced the list while this was being saved
      if (changed) Object.assign(state.rows.find(r => r.id === request.id) || request, change); else { await state.loading; await load(); }
      renderBlock();
      state.selected = null;
      renderList();
      el('profileRequestsStatus').textContent = !changed ? 'This request was already changed by someone else. The list is up to date now.'
        : `${studentName(request)}: ${reopen ? 'request reopened.' : `request ${DONE[status].toLowerCase()}.`}`;
      el('profileRequestsList').querySelector('.prq-row')?.focus();
    } catch (error) {
      console.error('Profile request could not be saved:', error);
      buttons.forEach(b => { b.disabled = false; });
      el('profileRequestError').textContent = 'This could not be saved. Please try again.';
    }
  }

  window.openProfileRequests = async function () {
    const dialog = el('profileRequestsDialog');
    state.view = 'open';
    state.selected = null;
    el('profileRequestsStatus').textContent = '';
    if (state.loaded) renderList();
    else el('profileRequestsList').innerHTML = '<p class="prq-empty">Loading…</p>';
    dialog.showModal();
    // The known list is shown at once and refreshed behind; an opened request is left alone, so a note being typed is not lost
    const shown = state.loaded && JSON.stringify(state.rows);
    if (await load()) {
      if (!state.selected && JSON.stringify(state.rows) !== shown) renderList();
    } else if (shown) el('profileRequestsStatus').textContent = 'The list could not be refreshed and may be out of date.';
    else el('profileRequestsList').innerHTML = '<p class="prq-empty">The requests could not be loaded. Close this window and try again.</p>';
  };

  document.addEventListener('DOMContentLoaded', () => {
    const block = el('profileRequestsBlock');
    const role = sessionStorage.getItem('userRole') || localStorage.getItem('userRole') || '';
    if (role.toLowerCase() === 'teacher') return;
    block.hidden = false;
    load();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !el('profileRequestsDialog').open && Date.now() - state.loadedAt > 60000) load();
    });

    const dialog = el('profileRequestsDialog');
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('.prq-close')) { dialog.close(); return; }
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.view) { state.view = button.dataset.view; state.selected = null; el('profileRequestsStatus').textContent = ''; renderList(); }
      else if (button.dataset.request) {
        const id = button.dataset.request;
        state.selected = state.selected === id ? null : id;
        el('profileRequestsStatus').textContent = '';
        renderList();
        dialog.querySelector(`[data-request="${CSS.escape(id)}"]`).focus();
      }
      else if (button.dataset.record) window.open('admin-student-page.html?id=' + encodeURIComponent(button.dataset.record), '_blank');
      else if (button.dataset.decide) decide(button.dataset.decide, dialog.querySelectorAll('[data-decide]'));
    });
    dialog.addEventListener('close', () => {
      state.blobs.forEach(url => URL.revokeObjectURL(url));
      state.blobs = [];
      state.files = {};
    });
  });
})();
