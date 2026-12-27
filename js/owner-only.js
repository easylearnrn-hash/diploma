/* Pages for the owner account only (Payments, Invoices). Put this first in <head>.
 *
 * The page stays hidden until the server has confirmed the account; without that answer it is never shown. This is for tidiness: what is on
 * the page is protected by the server, which checks the account id for every request (supabase/functions/admin-data/owner-access.ts).
 */
(function () {
  'use strict';
  const OWNER = 'hrachfilm@gmail.com', root = document.documentElement;
  const style = document.createElement('style');
  style.textContent = 'html.owner-check { background: #050d1e; } html.owner-check body > :not(#acnhsSessionNotice) { visibility: hidden !important; } html.owner-check body { visibility: visible !important; }';
  document.head.append(style);
  root.classList.add('owner-check');

  let store;
  try { store = sessionStorage.getItem('isLoggedIn') || sessionStorage.getItem('isAdmin') ? sessionStorage : localStorage; } catch (_) { return; }   // stays hidden
  if (store.getItem('isAdmin') !== 'true') {
    // Not signed in as an administrator: sign in, then come back here (login.html)
    try { sessionStorage.setItem('returnAfterLogin', JSON.stringify({ page: location.pathname.split('/').pop() + location.search + location.hash, email: OWNER })); } catch (_) { /* storage blocked */ }
    location.replace('login.html');
    return;
  }

  function notice(title, text, button, action) {
    document.getElementById('ownerNotice')?.remove();
    const box = document.createElement('div');
    box.id = 'ownerNotice';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:20px;background:#050d1e;font-family:Inter,system-ui,sans-serif;';
    box.innerHTML = '<div style="box-sizing:border-box;width:100%;max-width:430px;padding:34px 32px;border:1px solid rgba(201,168,76,.35);border-radius:18px;background:#0d1a33;text-align:center"><h1 style="margin:0 0 10px;font:700 25px/1.3 \'Playfair Display\',Georgia,serif;color:#fff"></h1><p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#b9c4d8"></p><button type="button" style="min-height:46px;padding:10px 26px;border:0;border-radius:11px;background:#c9a84c;color:#0a1529;font:700 15px Inter,sans-serif;cursor:pointer"></button></div>';
    box.querySelector('h1').textContent = title;
    box.querySelector('p').textContent = text;
    box.querySelector('button').textContent = button;
    box.querySelector('button').onclick = action;
    root.append(box);   // beside <body>: the menu script moves everything inside it
    box.querySelector('button').focus();
  }
  function refuse() {
    document.body.replaceChildren();
    notice('This page is not available', 'Your account does not have access to payments and invoices.', 'Go to the dashboard', () => location.replace('admin-home.html'));
  }
  async function check() {
    if ((store.getItem('userEmail') || '').trim().toLowerCase() !== OWNER) { refuse(); return; }
    let status = 0;
    try { ({ status } = await initSupabase().from('invoice_drafts').select('id', { head: true }).limit(1)); } catch (_) { /* no answer: stays hidden */ }
    if (status >= 200 && status < 300) { document.getElementById('ownerNotice')?.remove(); root.classList.remove('owner-check'); }
    else if (status === 403) refuse();
    else if (status !== 401) notice('Access could not be checked', 'Please check your connection and try again.', 'Try again', () => location.reload());
    // 401: supabase-config.js shows "Please sign in again"
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
})();
