/* The Student Hub (notes, practice tests, live classes) closes for a student who has graduated: this script sends them to their
 * student page. The server applies the same rule (HUB_TABLES in supabase/functions/admin-data/app-access.ts); this only spares
 * them an empty page. Load it right after js/supabase-config.js on every page that belongs to the Hub.
 *   ACNHS_HUB.isGraduate(row)   is this students row a graduate's?
 *   ACNHS_HUB.check()           looks the signed-in student up and closes the page if needed; resolves true when it was closed
 */
(function () {
  'use strict';

  var KEY = 'hubClosed';   // remembered for this browser, so the Hub never appears for a moment before it closes
  var store = function (key) { try { return sessionStorage.getItem(key) || localStorage.getItem(key) || ''; } catch (_) { return ''; } };
  var isGraduate = function (row) { return String((row && row.status) || '').trim().toLowerCase() === 'graduated'; };

  function remember(closed) {
    try { if (closed) localStorage.setItem(KEY, 'true'); else localStorage.removeItem(KEY); } catch (_) { /* storage blocked */ }
  }

  function isStudentSession() {
    return Boolean(store('portalToken')) && store('isLoggedIn') === 'true' && store('isAdmin') !== 'true' && store('isStudentViewer') !== 'true' &&
      store('demoStudent') !== 'true' && !/teacher|instructor/i.test(store('userRole'));
  }

  async function check() {
    if (!isStudentSession() || typeof initSupabase !== 'function') return false;
    var client = initSupabase();
    if (!client) return false;
    // The gateway limits this to the signed-in student's own record
    var result = await client.from('students').select('status').limit(1).maybeSingle();
    if (result.error) return false;
    var closed = isGraduate(result.data);
    remember(closed);
    if (closed) location.replace(new URL('Student-page.html', ROOT).href);
    return closed;
  }

  var script = document.currentScript;
  var ROOT = script ? new URL('..', script.src).href : location.href;
  window.ACNHS_HUB = { isGraduate: isGraduate, remember: remember, check: check };

  var page = document.documentElement;
  if (isStudentSession() && store(KEY) === 'true') page.style.visibility = 'hidden';
  check().catch(function () { return false; }).then(function (closed) { if (!closed) page.style.visibility = ''; });
})();
