/* The tuition invoice, drawn the same way everywhere:
 *   Student-page.html (Financial tab)  a native part of the portal
 *   invoice-view.html                  the invoice on its own page (admin pop-up, links in e-mails)
 *   invoice.html                       the finance office: the preview of the form and the window of one invoice
 *   print()                            the official A4 copy, on paper or as a PDF
 * read() turns a row of `invoices` into figures; the payment window of the portal uses the same figures. Styles: css/invoice-card.css
 */
(function () {
  'use strict';

  const MARK = '--- PARTIAL PAYMENT RECORDED ---';   // written by invoice.html and by supabase/functions/create-payment-intent
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const SEAL = 'assets/acnhs-seal.png';
  const COLLEGE = 'Armenian College of Nursing & Health Sciences';
  const PHONES = [['+17077174440', '+1 707 717 4440'], ['+37493798879', '+374 93 798879']];   // customer service: U.S., Armenia (also WhatsApp)
  const PROOF = 'Please upload your payment receipt as proof that the transfer was started.';
  const SETTLING = 'Bank transfers can take several business days to settle. Your payment stays pending until Stripe confirms it.';
  const TERMS = `
    <ul>
      <li>The enrollment (down) payment may be split and paid in multiple partial installments, provided the full enrollment amount is completed as agreed.</li>
      <li>Monthly tuition payments must be made on the first day of each month.</li>
      <li>Each monthly payment is considered due between the 1st and the 5th day of the month.</li>
    </ul>
    <h4>Late payment policy</h4>
    <ul><li>If a monthly payment is not received by the 5th day of the month, a late fee of <strong>1% per day</strong> will be applied starting on the 6th day and will continue to accrue daily until the balance is paid in full.</li></ul>
    <h4>Example</h4>
    <ul>
      <li>February tuition payment is due February 1–5.</li>
      <li>Beginning February 6, a 1% daily late fee will be added until payment is received.</li>
    </ul>
    <p>Failure to comply with the payment schedule may result in restricted access to academic materials, records, or services, in accordance with institutional policy.</p>`;
  const POLICY = `
    <p><strong>All tuition payments made to ARNOMA / ACNHS are final and non-refundable.</strong></p>
    <p>By submitting payment, the student acknowledges and agrees that <strong>no refunds, credits, or reversals will be issued under any circumstances</strong>, including but not limited to the following:</p>
    <ul>
      <li>Failure of exams, assessments, quizzes, simulations, or clinical requirements</li>
      <li>Academic probation, dismissal, suspension, or withdrawal</li>
      <li>Voluntary discontinuation or decision not to continue the program</li>
      <li>Absence from classes, simulations, or clinical sessions</li>
      <li>Personal, medical, family, financial, or immigration-related reasons</li>
      <li>Schedule changes, time conflicts, or inability to attend classes</li>
      <li>Transfer requests or non-completion of the program</li>
      <li>Delays in progress, repetition of coursework, or extended time to graduate</li>
      <li>Denial of licensure, certification, or examination eligibility by any authority</li>
    </ul>
    <p>All payments are applied toward educational services, instructional resources, faculty time, administrative costs, and program infrastructure, and are therefore <strong>non-refundable once processed</strong>.</p>
    <p>Submission of payment constitutes full acceptance of this policy. This policy applies regardless of payment method, date of payment, or amount paid.</p>`;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const round = n => Math.round(n * 100) / 100;
  const number = value => parseFloat(value) || 0;
  const money = n => '$' + number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // A date without a time is that day everywhere, also west of Greenwich
  const toDate = value => { const d = value ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T12:00:00' : value) : null; return d && !isNaN(d) ? d : null; };
  const showDate = value => { const d = toDate(value); return d ? d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : ''; };

  function readPayments(notes) {
    return String(notes || '').split(MARK).slice(1).map((text, index) => {
      const amount = text.match(/Amount:\s*\$?([\d,]+\.?\d*)/), item = text.match(/Applied To:\s*\*{0,3}(.+?)\*{0,3}(?=\n|$)/), date = text.match(/Date:\s*(.+?)(?=\n|$)/);
      return amount && item ? { index, amount: number(amount[1].replace(/,/g, '')), item: item[1].trim(), date: date ? date[1].trim() : '' } : null;
    }).filter(Boolean);
  }

  // The month an item is for ("January 2027 Tuition"). Without a year it is the first such month from two months before the invoice on.
  function monthOf(description, invoiceDate) {
    const text = String(description || '').toLowerCase(), month = MONTHS.findIndex(name => new RegExp(`\\b${name}\\b`).test(text));
    if (month < 0) return null;
    const year = text.match(/\b(20\d{2})\b/), issued = toDate(invoiceDate) || new Date();
    return { month, year: year ? Number(year[1]) : issued.getFullYear() + (month < issued.getMonth() - 2 ? 1 : 0) };
  }

  function read(invoice, today = new Date()) {
    const payments = readPayments(invoice.notes), isPaid = invoice.status === 'paid', isCancelled = invoice.status === 'cancelled';
    const items = (Array.isArray(invoice.items) ? invoice.items : []).map((item, id) => {
      const quantity = number(item.qty || item.quantity || 1), price = number(item.price), discount = number(item.discount);
      const description = item.description || 'Tuition', lower = description.toLowerCase(), when = monthOf(description, invoice.invoice_date);
      const isEnrollment = /enrollment|down payment|registration fee/.test(lower);
      const order = when && !isEnrollment ? when.year * 12 + when.month : null, now = today.getFullYear() * 12 + today.getMonth();
      return {
        id, description, quantity, price, discount, saved: round(quantity * price * discount / 100), total: round(quantity * price * (1 - discount / 100)), paid: 0, pending: 0, payments: [],
        type: isEnrollment ? 'enrollment' : when ? 'month' : 'other', order, due: order === null ? '' : order < now ? 'past' : order > now ? 'future' : 'current',
      };
    });
    // A payment belongs to the item with its exact name, else to one with nearly the same name, else to the enrollment fee
    const isNear = (a, b) => a.includes(b.slice(0, 14)) || b.includes(a.slice(0, 14));
    payments.forEach(payment => {
      const name = payment.item.toLowerCase();
      const target = items.find(item => item.description.toLowerCase().trim() === name) || items.find(item => isNear(item.description.toLowerCase(), name))
        || items.find(item => item.type === 'enrollment') || items[0];
      if (!target) return;
      target.payments.push(payment);
      target.paid = Math.min(target.total, round(target.paid + payment.amount));
    });
    items.forEach(item => {
      if (isPaid) item.paid = item.total;
      item.owed = Math.max(0, round(item.total - item.paid));
      item.state = isCancelled ? 'cancelled' : !item.owed ? 'paid' : item.due === 'past' ? 'overdue' : item.due === 'current' ? 'due' : item.paid ? 'partial' : item.due === 'future' ? 'upcoming' : 'open';
    });
    // Bank transfers that Stripe has not confirmed yet (invoices.stripe_payments): shown as pending, never counted as paid
    const transfers = Object.entries(invoice.stripe_payments || {}).map(([id, transfer]) => ({ id, ...transfer })).sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
    const pending = isPaid || isCancelled ? [] : transfers.filter(transfer => transfer.state === 'processing' || transfer.state === 'verify');
    pending.flatMap(transfer => transfer.items || []).forEach(part => {
      const name = String(part.label || '').toLowerCase().trim();
      const target = items.find(item => item.description.toLowerCase().trim() === name) || items.find(item => isNear(item.description.toLowerCase(), name)) || items.find(item => item.type === 'enrollment') || items[0];
      if (target) target.pending = round(target.pending + number(part.cents) / 100);
    });
    items.forEach(item => {
      item.pending = Math.min(item.owed, item.pending);
      item.open = round(item.owed - item.pending);
      if (item.pending && !item.open) item.state = 'pending';
    });
    const subtotal = number(invoice.subtotal) || round(items.reduce((sum, item) => sum + item.total, 0));
    const taxRate = number(invoice.tax_rate), tax = number(invoice.tax_amount) || round(subtotal * taxRate / 100), total = number(invoice.total) || round(subtotal + tax);
    const paid = isPaid ? total : Math.min(total, round(payments.reduce((sum, payment) => sum + payment.amount, 0)));
    const balance = isCancelled ? 0 : Math.max(0, round(total - paid));
    const status = isCancelled ? 'cancelled' : !balance ? 'paid' : pending.length ? 'pending' : invoice.status === 'overdue' ? 'overdue' : paid ? 'partial' : 'unpaid';
    const onTheWay = Math.min(balance, round(pending.reduce((sum, transfer) => sum + number(transfer.cents) / 100, 0)));
    return {
      pending, pendingTotal: onTheWay, open: round(balance - onTheWay), failed: balance && transfers[0]?.state === 'failed' ? transfers[0] : null,
      number: invoice.invoice_number || 'Invoice', name: invoice.student_name || '', studentId: invoice.student_id || '', program: invoice.program || '',
      issued: invoice.invoice_date, due: invoice.due_date, items, payments, subtotal, taxRate, tax, total, paid, balance, status, percent: total ? Math.floor(paid / total * 100) : 0,
    };
  }

  const STATUS = { paid: 'Paid in full', partial: 'Partially paid', unpaid: 'Unpaid', overdue: 'Overdue', pending: 'Payment pending', cancelled: 'Cancelled' };
  const STATE = { paid: 'Paid', overdue: 'Overdue', due: 'Due now', partial: 'Partly paid', upcoming: 'Upcoming', open: 'Unpaid', pending: 'Pending', cancelled: 'Cancelled' };
  const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const ICONS = {
    print: icon('<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/>'),
    upload: icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>'),
    open: icon('<path d="m6 9 6 6 6-6"/>'),
    paper: icon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/>'),
  };

  function dueText(view) {
    const due = toDate(view.due);
    if (view.status === 'cancelled') return 'This invoice has been cancelled. Nothing is due.';
    if (!view.balance) return 'Nothing is due. Thank you.';
    if (!due) return '';
    const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5, left = day(due) - day(new Date());
    return `Full balance ${left < 0 ? 'was due' : 'due'} ${showDate(view.due)}` + (left > 1 ? `, in ${left} days` : left === 1 ? ', tomorrow' : left === 0 ? ', today' : '');
  }
  const detail = item => [item.quantity !== 1 && `${item.quantity} × ${money(item.price)}`, item.discount && `${round(item.discount)}% discount, ${money(item.saved)} off`].filter(Boolean).join(' · ');
  const facts = list => list.filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('');
  const totals = view => [
    view.tax && ['Subtotal', money(view.subtotal)],
    view.tax && [`Tax (${view.taxRate}%)`, money(view.tax)],
    ['Invoice total', money(view.total)],
    view.paid && ['Payments received', '−' + money(view.paid)],
    ['Balance due', money(view.balance)],
  ].filter(Boolean).map(([label, value], i, all) => `<div${i === all.length - 1 ? ' class="is-final"' : ''}><dt>${label}</dt><dd>${value}</dd></div>`).join('');

  // What the student has to know or do about a bank transfer that is on its way, or that did not go through
  function notices(view, options) {
    const verify = view.pending.find(transfer => transfer.state === 'verify');
    const link = /^https:\/\//.test(verify?.verify_url || '') ? ` <a href="${esc(verify.verify_url)}" target="_blank" rel="noopener">Confirm your bank account</a>` : '';
    return (view.pending.length ? `<p class="inv-notice" role="status">${verify ? `Your bank transfer of <strong>${money(verify.cents / 100)}</strong> starts once you have confirmed your bank account. Stripe sends a small deposit within 1 to 2 business days and emails you how to confirm it.${link}` : `Your bank transfer of <strong>${money(view.pendingTotal)}</strong> has been started. It stays pending until Stripe confirms it, which can take several business days.`}${options.upload ? ' Please upload your payment receipt.' : ''}</p>` : '')
      + (view.failed ? `<p class="inv-notice is-failed" role="alert">Your bank transfer of <strong>${money(view.failed.cents / 100)}</strong> did not go through, so it was not counted.${options.pay ? ' Please pay again.' : ''}</p>` : '');
  }

  /* options: pay ('button', a link, or nothing), suggested ({ amount, label }), upload (true: "Upload receipt") */
  function html(invoice, options = {}) {
    const view = read(invoice), isOpen = view.balance > 0, next = options.suggested, canPay = view.open > 0;
    const pay = !canPay || !options.pay ? '' : options.pay === 'button' ? '<button type="button" class="inv-btn is-main" data-invoice="pay">Pay now</button>' : `<a class="inv-btn is-main" href="${esc(options.pay)}">Pay in the student portal</a>`;
    return `
    <section class="inv" aria-label="Invoice ${esc(view.number)}">
      <header class="inv-head">
        <img class="inv-seal" src="${SEAL}" alt="" width="48" height="48">
        <div class="inv-title"><p>Tuition invoice</p><h3>${esc(view.number)}</h3></div>
        <span class="inv-badge is-${view.status}">${STATUS[view.status]}</span>
        <div class="inv-tools">
          <button type="button" class="inv-btn" data-invoice="print">${ICONS.print}<span>Print or <span>save as </span>PDF</span></button>
        </div>
      </header>

      <div class="inv-balance">
        <div><p class="inv-label">Balance due</p><p class="inv-amount">${money(view.balance)}</p><p class="inv-hint">${dueText(view)}</p></div>
        ${pay && `<div class="inv-pay">${pay}${next ? `<p class="inv-hint">Suggested now: <strong>${money(next.amount)}</strong>${next.label ? `<br>${esc(next.label)}` : ''}</p>` : ''}</div>`}
        <div class="inv-progress">
          <div class="inv-bar" role="progressbar" aria-label="Share of the invoice that is paid" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${view.percent}"><span style="width:${view.percent}%"></span>${view.pendingTotal ? `<span class="is-pending" style="width:${view.pendingTotal / view.total * 100}%"></span>` : ''}</div>
          <p class="inv-hint"><span><strong>${money(view.paid)}</strong> paid of ${money(view.total)}${view.pendingTotal ? `, <strong>${money(view.pendingTotal)}</strong> pending` : ''}</span><span>${view.percent}%</span></p>
        </div>
        ${notices(view, options)}
      </div>

      <dl class="inv-facts">${facts([['Billed to', view.name], ['Student ID', view.studentId], ['Program', view.program], ['Issued', showDate(view.issued)], ['Due', showDate(view.due)]])}</dl>

      <div class="inv-part">
        <h4>Charges</h4>
        <table class="inv-items">
          <thead><tr><th scope="col">Description</th><th scope="col">Amount</th><th scope="col">Paid</th><th scope="col">Status</th></tr></thead>
          <tbody>${view.items.map(item => `<tr class="is-${item.state}"><th scope="row">${esc(item.description)}${detail(item) ? `<small>${detail(item)}</small>` : ''}</th><td data-label="Amount">${money(item.total)}</td><td data-label="Paid">${item.paid ? money(item.paid) : '<span aria-label="Nothing yet">–</span>'}${item.pending && item.open ? `<small>${money(item.pending)} pending</small>` : ''}</td><td><span class="inv-badge is-${item.state}">${STATE[item.state]}</span></td></tr>`).join('') || '<tr><td colspan="4">No charges are listed on this invoice.</td></tr>'}</tbody>
        </table>
        <dl class="inv-totals">${totals(view)}</dl>
      </div>

      <div class="inv-columns">
        <div class="inv-part">
          <h4>Payments</h4>
          ${view.pending.length || view.payments.length ? `<ol class="inv-payments">${view.pending.map(transfer => `<li class="is-pending"><span>${esc((transfer.items || []).map(part => part.label).join(', ') || 'Tuition payment')}<small>Bank transfer started ${showDate(transfer.started_at)}</small></span><strong>${money(transfer.cents / 100)}<small>Pending</small></strong></li>`).join('')}${view.payments.map(payment => `<li><span>${esc(payment.item)}<small>${esc(payment.date || 'Date not recorded')}</small></span><strong>${money(payment.amount)}</strong></li>`).join('')}</ol>` : `<p class="inv-note">${view.status === 'paid' ? 'This invoice is marked as paid in full.' : 'Your payments appear here.'}</p>`}
        </div>
        <div class="inv-part">
          ${isOpen ? `<h4>How to pay</h4>
          <p class="inv-note">Pay online with a credit or debit card, or by bank transfer from a U.S. bank account. Every payment is processed securely by Stripe.</p>
          <div class="inv-callout"><h5>Paying by bank transfer</h5><p>${PROOF} ${SETTLING}</p>${options.upload ? `<button type="button" class="inv-btn" data-invoice="upload">${ICONS.upload}Upload receipt</button>` : ''}</div>` : '<h4>Questions about this invoice?</h4>'}
          <p class="inv-note">${isOpen ? 'Questions? Write' : 'Write'} to <a href="mailto:financial@acnhs.am">financial@acnhs.am</a> or call customer service: ${PHONES.map(([dial, shown]) => `<a href="tel:${dial}">${shown}</a>`).join(' or ')}.</p>
        </div>
      </div>

      <div class="inv-policies">
        <details><summary><span>Non-refundable payment policy<small>All tuition payments are final and non-refundable under any circumstances.</small></span>${ICONS.open}</summary><div>${POLICY}</div></details>
        <details><summary><span>Payment terms and late fees<small>Monthly tuition is due from the 1st to the 5th day of each month.</small></span>${ICONS.open}</summary><div>${TERMS}</div></details>
      </div>
    </section>`;
  }

  // Draws the invoice into an element. actions: { pay, upload }
  function show(host, invoice, options = {}, actions = {}) {
    host.innerHTML = html(invoice, options);
    host.onclick = event => {
      const button = event.target.closest('[data-invoice]');
      if (!button) return;
      const name = button.dataset.invoice;
      if (name === 'print') print(invoice);
      else actions[name]?.();
    };
  }

  /* ── The official copy on paper ── */
  function paper(invoice) {
    const view = read(invoice);
    return `
      <header><img src="${SEAL}" alt=""><div><h1>${COLLEGE.replace(' & ', ' &amp; ').replace('Nursing ', 'Nursing<br>')}</h1><p>Yerevan, Armenia · +374 93 798879 · financial@acnhs.am</p></div><div><h2>Invoice</h2><p>${esc(view.number)}</p></div></header>
      <dl class="paper-facts">${facts([['Billed to', view.name], ['Student ID', view.studentId], ['Program', view.program], ['Issued', showDate(view.issued)], ['Due', showDate(view.due)]])}</dl>
      <table><thead><tr><th>Description</th><th>Qty</th><th>Unit price</th><th>Discount</th><th>Amount</th><th>Paid</th><th>Status</th></tr></thead>
        <tbody>${view.items.map(item => `<tr><td>${esc(item.description)}</td><td>${item.quantity}</td><td>${money(item.price)}</td><td>${item.discount ? `${round(item.discount)}% (${money(item.saved)})` : '–'}</td><td>${money(item.total)}</td><td>${item.paid ? money(item.paid) : '–'}</td><td>${STATE[item.state]}</td></tr>`).join('')}</tbody></table>
      <div class="paper-columns"><div>${view.payments.length || view.pending.length ? `<h3>Payments</h3><ul class="paper-payments">${view.pending.map(transfer => `<li><span>${esc((transfer.items || []).map(part => part.label).join(', '))}, bank transfer pending</span><b>${money(transfer.cents / 100)}</b></li>`).join('')}${view.payments.map(payment => `<li><span>${esc(payment.item)}${payment.date ? `, ${esc(payment.date)}` : ''}</span><b>${money(payment.amount)}</b></li>`).join('')}</ul>` : ''}</div><dl class="paper-totals">${totals(view)}</dl></div>
      <div class="paper-box"><h3>${view.balance ? 'How to pay' : 'Contact'}</h3>${view.balance ? `<p>Sign in to the student portal at www.acnhs.am and open the Financial tab. Pay with a credit or debit card, or by bank transfer from a U.S. bank account, processed by Stripe.</p><p><b>Bank transfer:</b> ${PROOF} ${SETTLING}</p>` : ''}<p>528 E San Jose Ave # 106, Burbank, CA 91501, USA · Customer service: ${PHONES.map(phone => phone[1]).join(' or ')} · financial@acnhs.am</p></div>
      <div class="paper-text"><h3>Payment terms and schedule</h3>${TERMS}</div>
      <div class="paper-text"><h3>Tuition and payment disclaimer</h3>${POLICY}</div>
      <footer>${esc(COLLEGE)} · Official invoice ${esc(view.number)} · All tuition payments are final and non-refundable under any circumstances.</footer>`;
  }

  // Printed from the page itself (no extra window or frame), which also works on phones and inside the admin pop-up
  async function print(invoice) {
    document.getElementById('invoicePaper')?.remove();
    const sheet = Object.assign(document.createElement('div'), { id: 'invoicePaper', innerHTML: paper(invoice) }), title = document.title, page = document.documentElement;
    document.body.append(sheet);
    await Promise.all([sheet.querySelector('img').decode().catch(() => {}), document.fonts?.ready]);
    page.classList.add('is-printing-invoice');
    document.title = `Invoice ${invoice.invoice_number || ''} - ACNHS`.replace(/\s+/g, ' ');   // the suggested file name of the PDF
    window.addEventListener('afterprint', () => setTimeout(() => { page.classList.remove('is-printing-invoice'); sheet.remove(); document.title = title; }, 300), { once: true });
    window.print();
  }

  window.ACNHS_INVOICE = { read, show, print, money, icons: ICONS };
})();
