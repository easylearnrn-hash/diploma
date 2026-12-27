/**
 * ACNHS e-mail design: every e-mail the college sends to applicants and students is built here.
 *
 *   ACNHS_EMAIL.build({ subject, title, department, name, body, from, ... })  the complete HTML of one e-mail
 *   ACNHS_EMAIL.details / panel / button / choices / notice / heading / list / p   the parts used inside `body`
 *   ACNHS_EMAIL.messages.*   the ready-made messages; each returns { subject, html, text }
 *   ACNHS_EMAIL.toText(html) the plain-text version sent along with the HTML
 *   EMAIL_HTML_TEMPLATE      the same design with {{PLACEHOLDERS}} (email.html and old history entries)
 *
 * Rules for e-mail clients: tables and inline styles only, no SVG, no data: images (Gmail shows neither). The seal is a hosted
 * PNG, so assets/email/acnhs-seal.png must stay online for e-mails that were already sent.
 * Text given to details/panel/button/heading and name/title/subject is escaped here; `body`, p(), notice() and list() take HTML.
 * Bump ?v= on the script tags when this file changes.
 */
(function () {
  'use strict';

  const SITE = 'https://www.acnhs.am';
  const SEAL = `${SITE}/assets/email/acnhs-seal.png`;
  const PHONE = '+374 93 798879';
  const PHONE_US = '+1 (707) 717-4440';
  const SERIF = "'Playfair Display',Georgia,'Times New Roman',serif";
  const SANS = "Inter,'Helvetica Neue',Helvetica,Arial,sans-serif";
  const NAVY = '#071627', INK = '#0b1b30', TEXT = '#3b4658', MUTED = '#667085', GOLD = '#c9a84c', GOLD_TEXT = '#856817', LINE = '#e8e1d0', CREAM = '#fbf9f4';

  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const escLines = value => esc(value).replace(/\r?\n/g, '<br>');
  const longDate = (date = new Date()) => date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  // ----- parts of a message -----
  const p = (html, margin = '0 0 18px') => `<p style="margin:${margin};font-family:${SANS};font-size:16px;line-height:1.7;color:${TEXT};">${html}</p>`;
  const link = (url, text = url) => `<a href="${esc(url)}" style="color:${GOLD_TEXT};font-weight:600;text-decoration:underline;word-break:break-word;">${esc(text)}</a>`;
  const strong = text => `<strong style="color:${INK};font-weight:600;">${esc(text)}</strong>`;
  const heading = text => `<h2 style="margin:32px 0 10px;font-family:${SERIF};font-size:20px;line-height:1.35;font-weight:700;color:${INK};">${esc(text)}</h2>`;
  const subheading = text => `<p style="margin:16px 0 6px;font-family:${SANS};font-size:16px;line-height:1.5;font-weight:600;color:${INK};">${esc(text)}</p>`;
  const list = (items, ordered = false) => `<${ordered ? 'ol' : 'ul'} style="margin:0 0 18px;padding:0 0 0 22px;font-family:${SANS};font-size:16px;line-height:1.65;color:${TEXT};">${items.map(item => `<li style="margin:0 0 7px;padding:0 0 0 4px;">${item}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
  const table = (style, rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`;

  // Rows of label and value: [['Reference Number', 'ACNHS-ADM-…'], …]; empty values are left out
  function details(rows, title = '') { // a third value true = shown in a code font (usernames, passwords), or a color for the value
    const shown = rows.filter(([, value]) => value !== undefined && value !== null && value !== '');
    if (!shown.length) return '';
    return table(`margin:24px 0;background:${CREAM};border:1px solid ${LINE};border-radius:10px;`, `
      <tr><td style="padding:${title ? '18px' : '8px'} 24px 8px;">
        ${title ? `<p style="margin:0 0 6px;font-family:${SANS};font-size:15px;font-weight:600;color:${GOLD_TEXT};">${esc(title)}</p>` : ''}
        ${table('', shown.map(([label, value, isCode], index) => {
          const line = index || title ? `border-top:1px solid ${LINE};` : '';
          return `<tr>
            <td width="40%" valign="top" style="${line}padding:12px 14px 12px 0;font-family:${SANS};font-size:14.5px;line-height:1.5;color:${MUTED};">${esc(label)}</td>
            <td valign="top" style="${line}padding:12px 0;font-family:${isCode === true ? "Consolas,Menlo,'Courier New',monospace" : SANS};font-size:${isCode === true ? 17 : 15.5}px;line-height:1.5;font-weight:600;color:${typeof isCode === 'string' ? isCode : INK};word-break:break-word;">${esc(value)}</td>
          </tr>`;
        }).join(''))}
      </td></tr>`);
  }

  // The one fact the message is about: a status, a result, an examination date
  const panel = (label, value, note = '') => table(`margin:26px 0;background:${NAVY};border-radius:10px;`, `
      <tr><td align="center" bgcolor="${NAVY}" style="padding:26px 24px;border-radius:10px;">
        <p style="margin:0 0 8px;font-family:${SANS};font-size:14.5px;line-height:1.5;color:#a9b8d1;">${esc(label)}</p>
        <p style="margin:0;font-family:${SERIF};font-size:25px;line-height:1.3;font-weight:700;color:#f0dfae;">${esc(value)}</p>
        ${note ? `<div style="margin:10px 0 0;font-family:${SANS};font-size:15px;line-height:1.6;color:#d5deec;">${note}</div>` : ''}
      </td></tr>`);

  const buttonCell = (url, text, isMain = true) => `<td align="center" bgcolor="${isMain ? GOLD : '#ffffff'}" style="background:${isMain ? GOLD : '#ffffff'};border:1px solid ${isMain ? GOLD : '#aab3c0'};border-radius:8px;"><a href="${esc(url)}" style="display:block;padding:15px 30px;font-family:${SANS};font-size:16px;line-height:1.3;font-weight:600;color:${INK};text-decoration:none;">${esc(text)}</a></td>`;
  const button = (url, text) => `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:30px auto;border-collapse:separate;"><tr>${buttonCell(url, text)}</tr></table>`;
  // Two answers of a question; the first one is the recommended answer
  const choices = answers => `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 20px;border-collapse:separate;">${answers.map(([url, text], index) => `${index ? '<tr><td height="12" style="font-size:0;line-height:12px;">&nbsp;</td></tr>' : ''}<tr>${buttonCell(url, text, !index)}</tr>`).join('')}</table>`;
  const fallbackLink = url => `<p style="margin:0 0 22px;font-family:${SANS};font-size:14px;line-height:1.6;color:${MUTED};">If the button does not work, copy this address into your browser:<br>${link(url)}</p>`;
  const notice = (title, html) => table(`margin:24px 0;background:#faf4e2;border:1px solid #e9d9a8;border-radius:10px;`, `
      <tr><td style="padding:18px 22px;">
        <p style="margin:0 0 5px;font-family:${SANS};font-size:15.5px;line-height:1.5;font-weight:600;color:${INK};">${esc(title)}</p>
        <div style="font-family:${SANS};font-size:15px;line-height:1.65;color:${TEXT};">${html}</div>
      </td></tr>`);

  // ----- who signs -----
  const OFFICES = {
    admissions: ['Admissions Officer', 'Admissions Department'],
    info: ['Administrative Officer', 'Information Office'],
    documents: ['Records and Documentation Officer', 'Records and Documentation'],
    international: ['International Relations Officer', 'International Relations'],
    registrar: ['Registrar', "Registrar's Office"],
    finance: ['Finance Officer', 'Finance Department'],
    billing: ['Billing Officer', 'Office of Billing and Finance'],
    dean: ['Dean', "Dean's Office"],
    academic: ['Academic Affairs Officer', 'Academic Affairs'],
    'student-services': ['Student Services Officer', 'Student Services'],
    hub: ['Student Hub Team', 'Student Hub'],
    legal: ['Legal Affairs Officer', 'Legal Affairs'],
    hr: ['Human Resources Officer', 'Human Resources'],
    it: ['Information Technology Officer', 'Information Technology Department'],
    library: ['Library and Academic Resources Officer', 'Library and Academic Resources'],
    alumni: ['Alumni Relations Officer', 'Alumni Relations'],
    research: ['Research Affairs Officer', 'Research Department'],
    'do-not-reply': ['Automated Notification System', ''],
    ceo: ['Hrachya Vardanyan', 'Chief Executive Officer', 'Office of the Chief Executive Officer']
  };
  const officeOf = from => OFFICES[String(from || 'admissions').toLowerCase().split('@')[0]] || ['Officer', ''];

  function signature(from = 'admissions@acnhs.am') {
    const [signer, office] = officeOf(from);
    const line = html => `<p style="margin:0;font-family:${SANS};font-size:15px;line-height:1.6;color:${MUTED};">${html}</p>`;
    const isCeo = /^ceo@/i.test(from);
    return `<p style="margin:0 0 14px;font-family:${SANS};font-size:16px;line-height:1.6;color:${TEXT};">Respectfully,</p>
      <p style="margin:0 0 2px;font-family:${SERIF};font-size:18px;line-height:1.4;font-weight:700;color:${INK};">${esc(signer)}</p>
      ${office ? line(esc(office)) : ''}${line('Armenian College of Nursing &amp; Health Sciences')}
      ${line(isCeo ? `${link(`mailto:${from}`, from)}<br>${link('mailto:h.vardanyan@acnhs.am', 'h.vardanyan@acnhs.am')}<br>${PHONE_US} ext. 109`
        : /^do-not-reply@/i.test(from) ? '' : link(`mailto:${from}`, from))}
      <p style="margin:12px 0 0;font-family:${SANS};font-size:14px;line-height:1.6;color:${GOLD_TEXT};">Graduates Receive Lifetime ANA-US, Inc. Membership</p>`;
  }

  // ----- the complete e-mail; every value here is HTML -----
  const layout = ({ subject, preheader = '', department = '', title, date, greeting, body, signatureHtml, year }) => `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${subject}</title>
  <!--[if !mso]><!--><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=Playfair+Display:wght@700&amp;display=swap" rel="stylesheet"><!--<![endif]-->
  <style>
    body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
    table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
    img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
    @media (max-width:620px){
      .em-outer{padding:0!important}
      .em-card{width:100%!important;border-radius:0!important;border-left:0!important;border-right:0!important}
      .em-pad{padding-left:24px!important;padding-right:24px!important}
      .em-title{font-size:26px!important}
      .em-sep{display:none!important}
      .em-contact{display:block!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f1ede4;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1ede4;">${preheader}${'&nbsp;&zwnj;'.repeat(preheader ? 60 : 0)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1ede4" style="background:#f1ede4;">
    <tr><td class="em-outer" align="center" style="padding:36px 12px 44px;">
      <table role="presentation" class="em-card" width="620" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:620px;max-width:100%;border-collapse:separate;background:#ffffff;border:1px solid #e2dac7;border-radius:14px;overflow:hidden;">
        <tr><td class="em-pad" align="center" bgcolor="${NAVY}" style="padding:34px 48px 30px;background:${NAVY};border-bottom:3px solid ${GOLD};">
          <img src="${SEAL}" width="96" height="96" alt="ACNHS" style="display:block;width:96px;height:96px;margin:0 auto 16px;font-family:${SERIF};font-size:20px;color:#f0dfae;">
          <p style="margin:0;font-family:${SERIF};font-size:21px;line-height:1.35;font-weight:700;color:#f0dfae;">Armenian College of Nursing<br>&amp; Health Sciences</p>
          <p style="margin:8px 0 0;font-family:${SANS};font-size:14px;line-height:1.5;color:#a9b8d1;">Yerevan, Republic of Armenia</p>
        </td></tr>
        <tr><td class="em-pad" style="padding:40px 48px 0;">
          ${department ? `<p style="margin:0 0 8px;font-family:${SANS};font-size:15px;line-height:1.5;font-weight:600;color:${GOLD_TEXT};">${department}</p>` : ''}
          <h1 class="em-title" style="margin:0;font-family:${SERIF};font-size:31px;line-height:1.25;font-weight:700;color:${INK};">${title}</h1>
          <p style="margin:10px 0 0;font-family:${SANS};font-size:14.5px;line-height:1.5;color:${MUTED};">${date}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:26px 0 0;border-bottom:1px solid ${LINE};font-size:0;line-height:0;">&nbsp;</td></tr></table>
        </td></tr>
        <tr><td class="em-pad" style="padding:28px 48px 6px;font-family:${SANS};font-size:16px;line-height:1.7;color:${TEXT};">
          ${greeting}
          ${body}
        </td></tr>
        <tr><td class="em-pad" style="padding:8px 48px 40px;"><div style="margin-top:12px;">${signatureHtml}</div></td></tr>
        <tr><td class="em-pad" align="center" bgcolor="${NAVY}" style="padding:26px 48px 28px;background:${NAVY};">
          <p style="margin:0 0 12px;font-family:${SANS};font-size:14px;line-height:1.7;color:#d5deec;"><span class="em-contact">${PHONE}</span><span class="em-sep"> &nbsp;|&nbsp; </span><span class="em-contact">${PHONE_US}</span><span class="em-sep"> &nbsp;|&nbsp; </span><a class="em-contact" href="${SITE}" style="color:#f0dfae;text-decoration:none;">www.acnhs.am</a></p>
          <p style="margin:0;font-family:${SANS};font-size:13px;line-height:1.65;color:#93a4bf;">&copy; ${year} Armenian College of Nursing &amp; Health Sciences. All rights reserved.<br>This message is intended solely for the named recipient. If you received it in error, please notify our office and disregard its contents.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const greetingFor = nameHtml => `<p style="margin:0 0 18px;font-family:${SANS};font-size:17px;line-height:1.6;font-weight:600;color:${INK};">Dear ${nameHtml},</p>`;

  // record: optional [label, value] rows (reference numbers) shown under the message
  function build({ subject, title = subject, preheader = '', department, name = 'Student', body, from = 'admissions@acnhs.am', record = [], date = new Date() }) {
    return layout({
      subject: esc(subject), title: esc(title), preheader: esc(preheader), department: esc(department ?? officeOf(from)[2] ?? officeOf(from)[1]), date: longDate(date),
      greeting: greetingFor(esc(name)), body: body + details(record), signatureHtml: signature(from), year: date.getFullYear()
    });
  }

  // Readable plain text: links keep their address, blocks get their own line
  function toText(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('style,title,script,img,div[style*="display:none"]').forEach(node => node.remove());
    doc.querySelector('h1')?.closest('tr').previousElementSibling?.remove(); // the letterhead: the text starts with the subject matter
    doc.querySelectorAll('a[href]').forEach(a => { if (/^https?:/.test(a.getAttribute('href')) && !a.textContent.includes('acnhs.am')) a.append(` (${a.getAttribute('href')})`); });
    doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    doc.querySelectorAll('li').forEach(li => li.prepend('- '));
    doc.querySelectorAll('p,li,h1,h2,div,tr').forEach(block => block.append('\n'));
    doc.querySelectorAll('td + td').forEach(cell => cell.prepend(' '));
    return doc.body.textContent.replace(/[\u00a0\u200c]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Text typed by staff: blank lines separate paragraphs; lines that start with a bullet, dash or number become lists
  function fromText(text) {
    const out = [];
    let lines = [], items = [], ordered = false;
    const flushLines = () => { if (lines.length) out.push(p(lines.map(esc).join('<br>'))); lines = []; };
    const flushItems = () => { if (items.length) out.push(list(items.map(esc), ordered)); items = []; };
    String(text || '').replace(/\r/g, '').split('\n').forEach(raw => {
      const line = raw.trim();
      const item = /^(?:[•✓*-]|(\d{1,2})[.)])\s+(.+)$/.exec(line);
      if (item) {
        flushLines();
        if (items.length && ordered !== Boolean(item[1])) flushItems();
        ordered = Boolean(item[1]);
        items.push(item[2]);
      } else if (!line) { flushLines(); flushItems(); } else { flushItems(); lines.push(line); }
    });
    flushLines(); flushItems();
    return out.join('');
  }

  const message = options => { const html = build(options); return { subject: options.subject, html, text: toText(html) }; };
  const contactLine = from => p(`For assistance, please contact ${link(`mailto:${from}`, from)} or call <span style="white-space:nowrap;">${PHONE}</span>.`);

  // ----- the ready-made messages -----
  const messages = {
    applicationReceived: ({ name, username, password, reference }) => message({
      subject: `Application Received - ${reference}`, title: 'Application Received', name,
      preheader: 'Your application has been received and is under review.',
      body: p('Thank you for submitting your application to the Armenian College of Nursing &amp; Health Sciences. We are pleased to confirm that it has been received and is now under review by the Admissions Department.')
        + panel('Application Status', 'Received and Under Review')
        + p('You will be notified of any change by email. You may also follow the progress of your application online with the credentials below.')
        + details([['Reference Number', reference], ['Username', username, true], ['Password', password, true]], 'Your Application Access')
        + button(`${SITE}/application-status.html`, 'View Application Status')
        + notice('Keep your credentials confidential', 'Please store your username and password in a secure place and do not share them with anyone. They are required throughout the admissions process.')
    }),

    loginDetails: ({ name, username, password, isEnrolled, isResend }) => message({
      subject: isResend ? 'Your New Login Details - ACNHS Student Portal' : 'Password Reset - ACNHS Student Portal',
      title: isResend ? 'Your New Login Details' : 'Password Reset', name, from: 'it@acnhs.am',
      preheader: 'Your new login details for the ACNHS Student Portal.',
      body: p(isResend ? 'Your new login details for the ACNHS Student Portal are provided below. Your previous password is no longer valid.' : 'The password of your ACNHS Student Portal account has been reset. Please use the credentials below to sign in.')
        + details([['Username', username, true], ['New Password', password, true]], 'Login Credentials')
        + button(`${SITE}/${isEnrolled ? 'login.html' : 'application-status.html'}`, 'Sign In')
        + notice('Security notice', `Please change this password after signing in for the first time, and do not share it with anyone. If you did not expect this email, contact the Information Technology Department immediately at ${link('mailto:it@acnhs.am', 'it@acnhs.am')}.`)
    }),

    portalCredentials: ({ name, username, campusEmail, password }) => message({
      subject: 'Your ACNHS Student Portal Credentials', title: 'Student Portal Credentials', name,
      preheader: 'Your login details for the ACNHS Student Portal.',
      body: p('Your login credentials for the ACNHS Student Portal are provided below. The portal gives you access to your application status, course information, and institutional email.')
        + details([['Username', username, true], ['Institutional Email', campusEmail], ['Password', password, true]], 'Login Credentials')
        + button(`${SITE}/login.html`, 'Sign In to the Student Portal')
        + notice('Security notice', 'Please keep your credentials secure and do not share them with anyone. If you suspect unauthorized access, contact the Information Technology Department immediately.')
        + contactLine('admissions@acnhs.am')
    }),

    enrolled: ({ name, campusEmail, studentId, reference }) => message({
      subject: 'Welcome to ACNHS: Your Enrollment Is Complete', title: 'Enrollment Confirmed', name,
      preheader: 'Your enrollment is complete. Your campus email and portal access are ready.',
      body: p('Congratulations. It is our privilege to welcome you to the Armenian College of Nursing &amp; Health Sciences. Your enrollment is complete, and you are now officially a student of the College.')
        + panel('Enrollment Status', 'Enrolled')
        + p('An official campus email address has been created for you. Please use it for all College communications and to sign in to the Student Portal.')
        + details([['Student ID', studentId], ['Campus Email and Username', campusEmail], ['Application Reference', reference]], 'Your Student Record')
        + p('Your password is the one you created when you submitted your application. If you have forgotten it, select "Reset Password" on the login page.')
        + button(`${SITE}/login.html`, 'Access the Student Portal')
        + heading('Next Steps')
        + list(['Sign in to the Student Portal with your campus email', 'Review your orientation schedule and onboarding checklist', 'Review your billing timeline and payment options', 'Complete any remaining enrollment requirements', 'Contact your academic advisor'])
        + p(`For assistance with enrollment, portal access, or your campus email, reply to this message or contact ${link('mailto:admissions@acnhs.am', 'admissions@acnhs.am')}.`)
    }),

    activeStudent: ({ name, semester, responseUrl, reference }) => message({
      subject: `Your Application Status – Active Student for ${semester}`, title: 'Active Student Confirmation', name,
      preheader: `Your response is required to reserve your place for ${semester}.`,
      body: p(`We are pleased to inform you that your application has progressed to ${strong('Active Student')} status for the ${strong(semester)} intake.`)
        + panel('Application Status', 'Active Student', esc(semester))
        + heading('Response Required')
        + p(`To confirm your intent to enroll and reserve your place, please indicate whether you wish to keep your application active for ${strong(semester)}. Your response is recorded securely and can be submitted only once.`)
        + choices([[`${responseUrl}&answer=YES`, 'Yes, Keep My Application Active'], [`${responseUrl}&answer=NO`, 'No, Cancel My Application']])
        + fallbackLink(responseUrl)
        + notice('Important notice', 'Maintaining an active application without a genuine intention to enroll may result in permanent disqualification from the Armenian College of Nursing &amp; Health Sciences. Enrollment capacity is strictly limited, and reserving a place without intent to proceed may deny other qualified applicants an opportunity to enroll.')
        + details([['Application Reference', reference]])
        + contactLine('admissions@acnhs.am')
    }),

    statusUpdate: ({ name, status, note, documents = [], reference, isEnrolled }) => message({
      subject: `Application Status Update - ${reference}`, title: 'Application Status Update', name,
      preheader: `Your application status is now: ${status}.`,
      body: p('The status of your application to the Armenian College of Nursing &amp; Health Sciences has been updated.')
        + panel('Application Status', status)
        + (note ? p(escLines(note)) : '')
        + (documents.length ? heading('Documents Requested') + list(documents.map(esc)) : '')
        + p('To view the full details of your application or upload requested documents, please sign in with the username and password provided when you submitted your application.')
        + button(`${SITE}/${isEnrolled ? 'login.html' : 'application-status.html'}`, 'View Application')
        + details([['Reference Number', reference]])
        + p('If you require assistance recovering your login details, please reply to this email.')
    }),

    questionnaire: ({ name, control }) => {
      const url = `${SITE}/final-form.html?control=${encodeURIComponent(control)}`;
      return message({
        subject: 'Enrollment Questionnaire Required', title: 'Enrollment Questionnaire', name,
        preheader: 'Please complete your enrollment questionnaire.',
        body: p('As part of the enrollment process, you are required to complete the Enrollment Questionnaire. Please provide complete and accurate information, and have your passport and travel records available, as exact dates are required.')
          + p('Please submit the questionnaire as soon as possible to avoid any delay in your enrollment.')
          + details([['Control Number', control]])
          + button(url, 'Complete the Questionnaire') + fallbackLink(url)
          + contactLine('student-services@acnhs.am')
      });
    },

    waitingListCheck: ({ name, responseUrl }) => message({
      subject: 'Waiting List: Please Confirm Your Interest in ACNHS', title: 'Confirmation of Interest', name,
      preheader: 'Please confirm whether you remain interested in applying.',
      body: p('You are currently registered on the waiting list for admission to the Armenian College of Nursing &amp; Health Sciences. Please confirm whether you remain interested in applying. Your response is recorded securely.')
        + choices([[`${responseUrl}&answer=YES`, 'Yes, I Remain Interested'], [`${responseUrl}&answer=NO`, 'No, Remove Me from the List']])
        + fallbackLink(responseUrl) + contactLine('admissions@acnhs.am')
    }),

    applyInvitation: ({ name, semester }) => message({
      subject: `Invitation to Apply to ACNHS: ${semester}`, title: 'Invitation to Apply', name,
      preheader: `You are invited to apply for ${semester}.`,
      body: p(`We are pleased to invite you to submit a formal application to the Armenian College of Nursing &amp; Health Sciences for ${strong(semester)}.`)
        + panel('Intake', semester)
        + p('Our nursing programs are designed to equip graduates with the clinical skills and knowledge to excel in healthcare. Enrollment is limited, and early application is encouraged.')
        + button(`${SITE}/admission-form.html`, 'Begin Your Application') + contactLine('admissions@acnhs.am')
    }),

    classLink: ({ name, url }) => message({
      subject: 'Live Class Link Available', title: 'Your Live Class Is Ready', name, from: 'hub@acnhs.am',
      preheader: 'Your instructor has posted the link to your live class.',
      body: p('Your instructor has posted the link to your live class. Please use the button below to join.')
        + button(url, 'Join the Class') + fallbackLink(url)
    }),

    invoiceReady: ({ name, invoiceNumber, invoiceUrl }) => message({
      subject: 'Your ACNHS Invoice Is Ready', title: 'Your Invoice Is Ready', name, from: 'billing@acnhs.am',
      preheader: 'Your tuition invoice is available for review.',
      body: p('Your tuition invoice from the Armenian College of Nursing &amp; Health Sciences is available for review. Please sign in to the Student Portal to view the invoice, verify the payment details, and submit your payment receipt.')
        + details([['Invoice Number', invoiceNumber], ['Status', 'Ready for Payment']])
        + button(`${SITE}/Student-page.html`, 'View Invoice in the Student Portal')
        + p(`After signing in, open the ${strong('Financial')} tab. The invoice may also be viewed directly at the address below; you will be asked to sign in.<br>${link(invoiceUrl)}`)
        + notice('Payment policy', 'If a student withdraws, tuition for teaching not yet provided is refunded. The full rules are in the Student Handbook under Tuition, Payments and Refunds. Please review the invoice before submitting payment.')
    }),

    certificate: ({ name, certificateNumber, exam, issued }) => message({
      subject: `Your ACNHS Certificate of Achievement — ${certificateNumber}`, title: 'Certificate of Achievement', name, from: 'registrar@acnhs.am',
      preheader: 'Your official certificate is attached.',
      body: p(`Congratulations. Your official ${strong(exam)} certificate, issued by the Armenian College of Nursing &amp; Health Sciences, is attached to this email.`)
        + details([['Certificate Number', certificateNumber], ['Certificate', exam], ['Date Issued', issued]])
        + p('Please retain this document for your records. For any questions, contact the Registrar&rsquo;s Office.')
    }),

    // times: [['Armenia', '7:00 PM'], ['Los Angeles', '8:00 AM']]
    finalExam: ({ name, studentId, program, date, times = [] }) => message({
      subject: 'Final Examination – Requirements & Exam Date | ACNHS', title: 'Final Examination', name, from: 'student-services@acnhs.am',
      preheader: `Your Final Examination is scheduled for ${date}.`,
      body: p(`We are writing to officially inform you that your ${strong('Final Examination')} has been scheduled. Please review all requirements below carefully. Compliance is mandatory.`)
        + panel('Date of Final Examination', date, times.map(([place, time]) => `${esc(place)}: <strong style="color:#ffffff;font-weight:600;">${esc(time)}</strong>`).join('<br>'))
        + details([['Student ID', studentId], ['Program', program]])
        + heading('1. Purpose of the Final Examination')
        + p('The Final Examination is the official comprehensive assessment required to complete the program and receive your diploma. It confirms that you have achieved the required academic knowledge, clinical judgment, professional communication skills, and readiness.')
        + p(strong('Passing is mandatory. No diploma will be issued to any student who does not successfully complete all required components.'))
        + heading('2. Examination Format')
        + p('The examination is conducted online under strict academic, professional, and disciplinary standards. It consists of two required parts.')
        + subheading('Part I: Written Testing Component')
        + p('Comprehensive test questions covering all previously taught course content, including:', '0 0 8px')
        + list(['Multiple-choice and select-all-that-apply questions', 'Priority, delegation, and clinical judgment questions', 'Case-based nursing scenarios', 'Medication and safety-related questions', 'Questions from all major nursing subjects previously covered in class'])
        + subheading('Part II: Oral Instructor Questioning Component')
        + p('Each instructor will ask two questions from their own class material. This evaluates:', '0 0 8px')
        + list(['Understanding of taught material and clinical reasoning', 'Professional communication and confidence', 'Ability to answer without notes or outside support'])
        + heading('3. Passing Requirements')
        + p('To successfully pass, you must meet all of the following:', '0 0 8px')
        + list([`Achieve a minimum score of ${strong('75%')} on the written testing component`, 'Receive a satisfactory evaluation on the oral questioning component', 'Attend on time and remain present for the full duration', 'Follow all examination rules and academic integrity requirements', 'Demonstrate professional behavior throughout'])
        + heading('4. Online Examination Rules')
        + subheading('Camera and Microphone')
        + list(['The camera must remain on, with your face clearly visible at all times', 'The microphone must be available and on when requested', 'Turning off the camera without permission may result in disqualification'])
        + subheading('Environment Requirements')
        + list(['You must be alone in a quiet room, with no other person present', 'The area must be free of books, notes, phones, tablets, smartwatches, or any unauthorized materials', 'You may be asked to show your room and desk before or during the examination'])
        + subheading('Academic Integrity: Strictly Prohibited')
        + list(['Using books, notes, websites, AI tools, phones, or any outside materials', 'Receiving help from or communicating with another person', 'Copying, recording, photographing, or sharing exam questions', 'Opening other browser tabs, applications, or devices', 'Wearing headphones unless specifically approved'])
        + p('Any cheating, dishonesty, or suspicious behavior may result in immediate removal, a grade of zero, failure of the examination, and referral to academic administration for disciplinary review.')
        + heading('5. Attendance and Punctuality')
        + list([`Join at the ${strong('scheduled time')}. Late arrival may result in loss of time or denial of entry`, 'Absence without prior written approval is recorded as absent, and the student is ineligible for the diploma until the examination is completed', 'Emergency rescheduling is possible only with valid documentation and administrative approval'])
        + heading('6. Professional Conduct')
        + p('Students are expected to behave with professionalism throughout. Disrespect toward instructors, inappropriate language, or disruptive conduct may result in failure or disciplinary action. This is a formal academic requirement and must be treated with the highest level of seriousness.')
        + heading('7. Grading and Final Decision')
        + list([`${strong('Written Component:')} minimum passing score of 75%`, `${strong('Oral Component:')} must be evaluated as satisfactory by instructors and academic administration`])
        + p('A passing written score alone does not automatically guarantee diploma approval if the student fails to demonstrate acceptable professional knowledge or conduct during the oral portion.')
        + heading('8. Retake Policy')
        + p('Students who fail may be allowed one retake subject to administrative approval. Remediation or additional preparation may be required. A student who fails to appear for the retake, violates exam rules, or fails the retake may be denied diploma issuance pending further academic review.')
        + heading('9. Diploma Eligibility')
        + p('A student will be eligible to receive the diploma only after:', '0 0 8px')
        + list(['Completing all required coursework and clinical obligations', 'Passing the Final Examination', 'Meeting all financial, administrative, and documentation requirements', 'Receiving final academic clearance from the institution'])
        + p(strong('No diploma will be released before all requirements are fully satisfied.'))
        + heading('10. Student Acknowledgment')
        + p('By participating in the Final Examination, the student confirms they understand and agree to follow all examination rules, academic integrity standards, passing requirements, and institutional policies. Failure to comply may result in failure of the examination and delay or denial of diploma issuance.')
    }),

    examResult: ({ name, studentId, isPass }) => message({
      subject: isPass ? 'Congratulations on Passing Your Final Examination' : 'Final Examination Result – ACNHS', title: 'Final Examination Result', name, from: 'student-services@acnhs.am',
      preheader: 'Your official Final Examination result.',
      body: (isPass
        ? p(`Congratulations. We are pleased to inform you that you have successfully ${strong('passed your Final Examination')}. This important academic achievement reflects your dedication, effort, and commitment throughout the program.`)
          + panel('Official Examination Result', 'Passed')
          + p('Your successful completion of the examination brings you one step closer to receiving your diploma and completing the academic requirements of the program.')
          + p('Please continue to monitor your Student Hub and official email for updates regarding diploma processing, final documentation, and next steps. We are proud of your work and wish you continued success in your professional journey.')
        : p(`We regret to inform you that you ${strong('did not pass the Final Examination')} at this time.`)
          + panel('Official Examination Result', 'Not Passed')
          + p('This decision is based on your performance in the examination and the passing standards of the program. We understand that this may be disappointing, but you may still have an opportunity to complete the required academic expectations.')
          + p('Please monitor your Student Hub and official email for further instructions, including any available remediation, review process, or re-examination options, if applicable. We encourage you to review your areas of weakness and to continue preparing with focus and determination.'))
        + details([['Student ID', studentId]])
    })
  };

  window.ACNHS_EMAIL = { build, toText, signature, messages, esc, p, link, strong, heading, subheading, list, details, panel, button, choices, fallbackLink, notice, fromText, message };
  window.EMAIL_HTML_TEMPLATE = layout({
    subject: '{{SUBJECT}}', title: '{{EMAIL_TITLE}}', date: '{{DATE}}', greeting: greetingFor('{{APPLICANT_NAME}}'), body: '{{BODY_CONTENT}}{{STUDENT_INFO}}',
    signatureHtml: '{{SIGNATURE}}', year: '{{YEAR}}'
  });
})();
