// Google Analytics 4, loaded only after the visitor has accepted analytics cookies (js/cookie-consent.js). Before that, and after a
// refusal, nothing is sent to Google: gtag() calls on the pages do nothing.
(function () {
  var ID = 'G-0DJ1793XW8', loaded = false;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { if (loaded && !window['ga-disable-' + ID]) window.dataLayer.push(arguments); };

  function accepted() {
    try { return (JSON.parse(localStorage.getItem('acnhs_cookie_consent')) || {}).analytics === true; } catch (_) { return false; }
  }
  function apply() {
    var yes = accepted();
    window['ga-disable-' + ID] = !yes;
    if (!yes) {
      document.cookie.split('; ').forEach(function (c) {
        var name = c.split('=')[0];
        if (/^_ga/.test(name)) ['', '; domain=.acnhs.am'].forEach(function (d) { document.cookie = name + '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT' + d; });
      });
      return;
    }
    if (loaded) return;
    loaded = true;
    gtag('js', new Date());
    gtag('config', ID, { anonymize_ip: true, cookie_flags: 'SameSite=None;Secure' });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(s);
  }
  apply();
  window.addEventListener('cookieConsentUpdated', apply);
})();
