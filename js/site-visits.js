// The college's own visit counter (report: admin-analytics.html, server: supabase/functions/site-analytics).
// Sends the page, the site the visitor came from and the device's time zone. No cookies, nothing stored on the device, no names.
// Not counted: admins and the demo student, automated browsers, copies of the site (localhost, files) and pages shown inside another page.
(function () {
  if (!/^(www\.)?acnhs\.am$/.test(location.hostname) || navigator.webdriver || window.top !== window) return;
  function flag(key) { try { return sessionStorage.getItem(key) === 'true' || localStorage.getItem(key) === 'true'; } catch (_) { return false; } }
  if (flag('isAdmin') || flag('demoStudent')) return;

  function send(data) {
    data.page = location.pathname;
    try { data.zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { /* unknown */ }
    fetch('https://eyhksbiceueoiamwnqpr.supabase.co/functions/v1/site-analytics', { method: 'POST', body: JSON.stringify(data), keepalive: true, credentials: 'omit' }).catch(function () { /* never disturb the visitor */ });
  }

  function countView() {
    var from = 'direct';
    try { if (document.referrer) from = new URL(document.referrer).hostname; } catch (_) { /* keep "direct" */ }
    send({ from: from });
  }
  if (document.prerendering) document.addEventListener('prerenderingchange', countView, { once: true }); else countView();

  document.addEventListener('click', function (event) {
    var el = event.target.closest && event.target.closest('a[href], [onclick*="tel:"]');
    if (!el) return;
    var target = (el.getAttribute('href') || '') + ' ' + (el.getAttribute('onclick') || '');
    if (/tel:/.test(target)) send({ contact: 'call' });
    else if (/wa\.me|whatsapp\.com/.test(target)) send({ contact: 'whatsapp' });
    else if (/mailto:/.test(target)) send({ contact: 'email' });
  }, true);
  document.addEventListener('submit', function (event) { if (event.target.id === 'inquiryForm') send({ contact: 'form' }); }, true);
})();
