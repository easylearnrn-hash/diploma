(function () {
  function buildPaymentForPhrase(tags) {
    if (tags.size === 0) return null;

    const months = ['January','February','March','April','May','June',
                    'July','August','September','October','November','December'];

    const parts = [];
    if (tags.has('Enrollment Fee')) parts.push('the Enrollment Fee');
    if (tags.has('This Month')) parts.push("this month's tuition");
    if (tags.has('Next Month')) parts.push("next month's tuition");

    const selectedMonths = months.filter(m => tags.has(m));
    if (selectedMonths.length === 1) {
      parts.push(`the month of ${selectedMonths[0]}`);
    } else if (selectedMonths.length === 2) {
      parts.push(`the months of ${selectedMonths[0]} and ${selectedMonths[1]}`);
    } else if (selectedMonths.length >= 3) {
      const last = selectedMonths[selectedMonths.length - 1];
      const rest = selectedMonths.slice(0, -1);
      parts.push(`the months of ${rest.join(', ')}, and ${last}`);
    }

    if (parts.length === 1) return parts[0];
    const last = parts[parts.length - 1];
    const rest = parts.slice(0, -1);
    return `${rest.join(', ')} and ${last}`;
  }

  // [label, status, color] of every selected item
  function buildPaymentItems(tags, student) {
    const months = ['January','February','March','April','May','June',
                    'July','August','September','October','November','December'];
    const items = [];
    if (tags.has('Enrollment Fee')) items.push(['Enrollment Fee', 'Enrollment Fee']);
    if (tags.has('This Month')) items.push(["Current Month's Tuition"]);
    if (tags.has('Next Month')) items.push(["Upcoming Month's Tuition"]);
    months.filter(m => tags.has(m)).forEach(m => items.push([`${m} Tuition`, m]));
    return items.map(([label, key]) => {
      if (!key) return [label, 'Outstanding', '#856817'];
      const status = student?.monthStatuses?.[key] || 'unpaid';
      if (status === 'paid') return [label, 'Paid', '#1b6e3c'];
      if (status !== 'partial') return [label, 'Unpaid', '#a32626'];
      const { paid, total } = student.monthAmounts?.[key] || {};
      return [label, total > 0 ? `Partially Paid (${Math.round(((total - paid) / total) * 100)}% remaining)` : 'Partially Paid', '#8a5a00'];
    });
  }

  function buildPaymentReminderEmail(student, tags, customMsg) {
    const { p, link, details, notice, esc } = window.ACNHS_EMAIL;
    const phrase = buildPaymentForPhrase(tags);

    // Classify what's selected: all paid, all unpaid/partial, or mixed
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const selectedKeys = [];
    if (tags.has('Enrollment Fee')) selectedKeys.push('Enrollment Fee');
    months.filter(m => tags.has(m)).forEach(m => selectedKeys.push(m));
    const statuses = selectedKeys.map(k => (student && student.monthStatuses && student.monthStatuses[k]) || 'unpaid');
    // This Month / Next Month always count as outstanding (we don't know their status)
    const hasGenericMonth = tags.has('This Month') || tags.has('Next Month');
    const allPaid    = statuses.length > 0 && !hasGenericMonth && statuses.every(s => s === 'paid');
    const anyUnpaid  = hasGenericMonth || statuses.some(s => s === 'unpaid' || s === 'partial');
    const mixedPaid  = statuses.some(s => s === 'paid') && anyUnpaid;

    const multiItems = tags.size > 1;

    // Subject line
    let subject;
    if (allPaid) {
      subject = phrase
        ? `Payment Confirmation — ${phrase.replace(/^the\s/i,'').replace(/^the months? of\s/i,'')} — Thank You`
        : 'Payment Confirmation — Thank You';
    } else {
      subject = phrase
        ? `Payment Reminder — ${multiItems ? 'Outstanding Balances' : phrase.replace(/^the\s/i,'').replace(/^the months? of\s/i,'') + ' Payment'} — Action Required`
        : 'Payment Reminder — Action Required';
    }

    // Opening sentence
    let openingSentence;
    if (!phrase) {
      openingSentence = 'This is a formal reminder that your student account currently reflects an outstanding balance. Please remit payment at your earliest convenience.';
    } else if (allPaid) {
      openingSentence = 'We are pleased to confirm that we have received your payment for the following item(s). Your account has been updated accordingly:';
    } else if (mixedPaid) {
      openingSentence = 'This is a summary of your recent payment activity. Please review the status of each item below:';
    } else {
      openingSentence = 'This is a formal reminder that your student account currently reflects outstanding balances for the following items:';
    }

    const body = p(openingSentence)
      + details([['Student ID', student.studentId], ...buildPaymentItems(tags, student)], 'Account Summary')
      + (!phrase ? '' : anyUnpaid
        ? p('Please ensure that full payment is submitted promptly to avoid any disruption to your enrollment or access to academic resources.')
        : p('Thank you for keeping your account in good standing.'))
      + (customMsg ? notice('Note from the Billing Office', esc(customMsg).replace(/\n/g, '<br>')) : '')
      + (anyUnpaid ? notice('Important notice', 'If payment is not received within <strong>24 hours</strong>, you may be subject to academic consequences, including <strong>failure of the course</strong> and/or <strong>temporary suspension of access to the online portal</strong>.') : '')
      + p('To upload a payment receipt, please sign in to the Student Portal and open the <strong>Financial</strong> section.')
      + p(`For questions regarding your account, please contact the Billing Office at ${link('mailto:billing@acnhs.am', 'billing@acnhs.am')}.`);

    return window.ACNHS_EMAIL.message({
      subject,
      title: allPaid ? 'Payment Confirmation' : 'Payment Reminder',
      preheader: allPaid ? 'Your payment has been received.' : 'Your student account requires attention.',
      name: student.name, from: 'billing@acnhs.am', body
    });
  }

  function initPaymentReminder(config) {
    const toast = (msg, type) => {
      if (config.showToast) return config.showToast(msg, type);
      if (typeof window.showToast === 'function') return window.showToast(msg, type);
      if (typeof window.showNotification === 'function') return window.showNotification(msg, type);
      alert(msg);
    };
    const tags = new Set();
    let student = null;
    let emailHtml = '';
    let emailSubject = '';
    let emailText = '';

    const get = (id) => document.getElementById(id);
    const qsa = (sel) => Array.from(document.querySelectorAll(sel));

    function renderTags() {
      const row = get(config.tagsRowId);
      if (!row) return;
      if (tags.size === 0) {
        row.style.display = 'none';
        row.innerHTML = '';
        return;
      }
      row.style.display = 'flex';
      row.innerHTML = [...tags].map(t =>
        `<span style="background:rgba(201,168,76,0.18);border:1px solid rgba(201,168,76,0.35);color:#c9a84c;
          font-size:10.5px;font-weight:700;padding:3px 10px;border-radius:999px;">${t}</span>`
      ).join('');
    }

    function applyGlowToBtn(btn) {
      const val = btn.getAttribute('data-val');
      btn.classList.remove('unpaid-glow', 'partial-glow', 'paid-glow');
      if (student && student.monthStatuses && student.monthStatuses[val]) {
        const st = student.monthStatuses[val];
        if (st === 'unpaid') btn.classList.add('unpaid-glow');
        else if (st === 'partial') btn.classList.add('partial-glow');
        else if (st === 'paid') btn.classList.add('paid-glow');
      } else if (student && student.unpaidMonths && student.unpaidMonths.includes(val)) {
        btn.classList.add('unpaid-glow');
      }
    }

    function toggleTag(btn) {
      const val = btn.getAttribute('data-val');

      if (val === 'This Month' && tags.has('Next Month')) {
        tags.delete('Next Month');
        const nmBtn = document.querySelector(`${config.tagButtonSelector}[data-val="Next Month"]`);
        if (nmBtn) { nmBtn.classList.remove('active'); applyGlowToBtn(nmBtn); }
      }
      if (val === 'Next Month' && tags.has('This Month')) {
        tags.delete('This Month');
        const tmBtn = document.querySelector(`${config.tagButtonSelector}[data-val="This Month"]`);
        if (tmBtn) { tmBtn.classList.remove('active'); applyGlowToBtn(tmBtn); }
      }

      if (tags.has(val)) {
        tags.delete(val);
        btn.classList.remove('active');
      } else {
        tags.add(val);
        btn.classList.add('active');
      }

      // Always restore the glow after any toggle
      applyGlowToBtn(btn);

      renderTags();
      updatePreview();
    }

    function updatePreview() {
      if (!student) return;
      const customMsg = get(config.customMessageId)?.value.trim() || '';
      const built = buildPaymentReminderEmail(student, tags, customMsg);
      emailHtml = built.html;
      emailSubject = built.subject;
      emailText = built.text;

      const wrap = get(config.previewWrapId);
      let shadow = wrap.shadowRoot;
      if (!shadow) shadow = wrap.attachShadow({ mode: 'open' });
      shadow.innerHTML = emailHtml;
    }

    async function open(context) {
      student = await config.resolveStudent(context);
      if (!student || !student.email) {
        toast('No email on file for this student.', 'error');
        return;
      }

      tags.clear();
      qsa(config.tagButtonSelector).forEach(b => {
        b.classList.remove('active', 'unpaid-glow', 'partial-glow', 'paid-glow');
        const val = b.getAttribute('data-val');
        
        if (student.monthStatuses && student.monthStatuses[val]) {
          const st = student.monthStatuses[val];
          if (st === 'unpaid') b.classList.add('unpaid-glow');
          else if (st === 'partial') b.classList.add('partial-glow');
          else if (st === 'paid') b.classList.add('paid-glow');
        } else if (student.unpaidMonths && student.unpaidMonths.includes(val)) {
          b.classList.add('unpaid-glow');
        }
      });
      renderTags();
      if (get(config.customMessageId)) get(config.customMessageId).value = '';

      const subtitle = `${student.name} · ${student.email}`;
      const subtitleEl = get(config.subtitleId);
      if (subtitleEl) subtitleEl.textContent = subtitle;

      updatePreview();
      get(config.overlayId).classList.add('open');
      document.body.style.overflow = 'hidden';
    }

    function close() {
      get(config.overlayId).classList.remove('open');
      document.body.style.overflow = '';
    }

    function confirmSend() {
      if (!student) return;
      const initials = (student.name || '?').split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
      get(config.confirmAvatarId).textContent = initials;
      get(config.confirmNameId).textContent = student.name || '—';
      get(config.confirmEmailId).textContent = student.email || '—';
      get(config.confirmOverlayId).classList.add('open');
    }

    function closeConfirm() {
      get(config.confirmOverlayId).classList.remove('open');
    }

    async function executeSend() {
      if (!student) return;
      const okBtn = get(config.confirmOkId);
      const cancelBtn = get(config.confirmCancelId);
      const sendBtn = get(config.sendBtnId);

      okBtn.disabled = cancelBtn.disabled = true;
      okBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="animation:${config.spinnerKeyframes} 0.8s linear infinite;">
          <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
        </svg>
        Sending…`;

      if (sendBtn) sendBtn.disabled = true;

      try {
        const db = config.getSupabase();
        if (!db) throw new Error('Supabase not initialised');

        const { error: sendError } = await db.functions.invoke('send-email', {
          body: {
            to: student.email,
            subject: emailSubject,
            html: emailHtml,
            text: emailText,
            from: 'billing@acnhs.am',
            fromName: 'ACNHS Billing Department'
          }
        });
        if (sendError) throw new Error(sendError.message || 'Failed to send email');

        await db.from('email_history').insert({
          recipient: student.email,
          sender: 'billing@acnhs.am',
          subject: emailSubject,
          body: emailText,
          html_body: emailHtml,
          status: 'sent',
          sent_at: new Date().toISOString()
        });

        closeConfirm();
        toast(`Reminder sent to ${student.email}`, 'success');
        close();
      } catch (err) {
        console.error('Failed to send reminder:', err);
        closeConfirm();
        toast('Failed to send reminder — ' + (err.message || 'check console'), 'error');
      } finally {
        okBtn.disabled = cancelBtn.disabled = false;
        okBtn.innerHTML = config.confirmOkLabelHtml;
        if (sendBtn) sendBtn.disabled = false;
      }
    }

    // backdrop close
    const overlay = get(config.overlayId);
    if (overlay) {
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    }
    const confirmOverlay = get(config.confirmOverlayId);
    if (confirmOverlay) {
      confirmOverlay.addEventListener('click', (e) => { if (e.target === confirmOverlay) closeConfirm(); });
    }

    return { open, close, confirmSend, closeConfirm, executeSend, toggleTag, updatePreview, renderTags };
  }

  window.PaymentReminder = { init: initPaymentReminder };
})();
