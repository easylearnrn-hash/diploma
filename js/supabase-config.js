// Supabase Configuration for ACNHS Transcript System
// This file contains the public configuration for client-side Supabase access

const SUPABASE_CONFIG = {
  // Your Supabase project URL
  url: 'https://eyhksbiceueoiamwnqpr.supabase.co',
  
  // Your Supabase anonymous (public) key - safe for client-side use
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV5aGtzYmljZXVlb2lhbXducXByIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg4NTIwOTAsImV4cCI6MjA4NDQyODA5MH0.1G3RZLKLJvIR8U9Cvmner3kUIxDtUfFYkHpzUUbnbq8',
  
  // Optional: Additional configuration
  options: {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      storageKey: 'acnhs-admin-auth',
      // Prevent Navigator LockManager timeout when multiple admin tabs are open.
      // Instead of blocking for 10s waiting to acquire an exclusive lock, we
      // use a non-exclusive relaxed lock that resolves immediately.
      lock: typeof navigator !== 'undefined' && navigator.locks
        ? async (name, acquireTimeout, fn) => {
            return navigator.locks.request(
              name,
              { mode: 'exclusive', ifAvailable: true },
              async (lock) => {
                // If lock isn't available (another tab holds it), run anyway
                return fn(lock);
              }
            );
          }
        : undefined
    }
  }
};

// Tables the public key can no longer read or write. Admin pages reach them through the admin-data Edge Function, which checks
// the signed admin session (adminToken) and replays the same request with the service role. Keep in sync with ADMIN_TABLES in
// supabase/functions/admin-data/handler.ts. The page code does not change: it still calls supabase.from('<table>')...
const PROXIED_TABLES = new Set([
  'documents',
  'email_history',
  'export_session_notes',
  'export_sessions',
  'email_configuration',
  'email_folder_rules',
  'email_folders',
  'email_forwarding_rules',
  'email_spam_blocked',
  'invoice_drafts',
  'invoice_templates',
  'monthly_expenses',
  'portal_alert_templates',
  'user_tasks'
]);

// Activity log: reads (admins) and new lines (anyone signed in) go through the gateway, which records who really wrote the line.
// Without a session the line is dropped quietly: the database no longer accepts log lines from the public key.
const PROXIED_READ_ONLY = new Set(['user_activity_log']);
const PROXIED_LOG_WRITES = new Set(['user_activity_log']);

// Grade and attendance data: every request goes through the gateway, which applies the role rules (admin: all; teacher: own courses and enrolled
// students; student: own grades). See GRADES-RBAC-SETUP.md. Keep in sync with GRADE_TABLES in supabase/functions/admin-data.
const PROXIED_GRADE_TABLES = new Set(['student_grades', 'student_grade_items', 'transfer_credits', 'grade_audit_log', 'attendance_records']);

// Who teaches what, who is enrolled, teacher accounts: read directly, changed by admins only (through the gateway).
// Without an admin session the change goes straight to the database, which refuses it (except a teacher's own last_login).
const PROXIED_ADMIN_WRITES = new Set(['courses', 'course_enrollments', 'student_groups', 'teachers', 'academic_semesters', 'course_offerings', 'teacher_group_assignments', 'certificates']);

// Applicant and student records (phases 2B/2C, DATA-LOCKDOWN-SETUP.md). With a session (admin, or a student/teacher/viewer/applicant portal
// token) every request goes through the gateway, which limits students and applicants to their own record and teachers to their rosters.
// The public key can no longer read these tables at all: sign-in lookups happen in portal-auth (PortalAuth.studentLogin), follow-up forms
// open an applicant session first (PortalAuth.openApplication). Only a new application (POST from the admission form) still goes straight
// to the database, so that a stale token in the browser cannot block the public form.
const PROXIED_IDENTITY_TABLES = new Set(['applications', 'application_light', 'application_documents', 'students']);
// Enrolment questionnaires and student forms: own records through the gateway (owned-access.ts). A student form can still be filed without a session.
const PROXIED_OWNED_TABLES = new Set(['enrollment_questionnaires', 'student_form_submissions']);

// Learning, finance, alert and video-call tables (phase 2D, app-access.ts in the gateway). Private ones are not readable with the public key:
// with a session every request goes through the gateway (own rows for students, staff views for teachers, everything for admins).
// A waiting-list sign-up (POST registrations) still goes straight to the database.
const PROXIED_APP_PRIVATE = new Set(['invoices', 'registrations', 'profile_update_requests', 'portal_alert_impressions', 'portal_alert_responses',
  'module_progress', 'published_notes', 'test_attempts', 'saved_test_sessions', 'test_grade_history', 'cold_call_sessions', 'cold_call_responses',
  'video_call_chat', 'video_call_activity_log', 'video_overlay_presets', 'video_camera_off_images']);
// Readable in public (reference data, live class links, call presence; live updates need that) but written only through the gateway.
// Admins also read them through the gateway, so they see inactive / unpublished rows.
const PROXIED_APP_PUBLIC_READ = new Set(['video_call_sessions', 'video_call_participants', 'video_call_lobby', 'teacher_sessions', 'test_questions',
  'video_library', 'test_subjects', 'test_topics', 'test_configs', 'group_course_schedule', 'portal_alerts', 'class_join_links']);

// ── Private documents (phase 2C) ──
// The buckets below are private: a stored public URL (…/storage/v1/object/public/<bucket>/<path>) no longer opens. Links, images and
// frames that point to one are swapped for a signed link (valid 1 hour) obtained through the gateway, which checks that the person may
// see that file (admins: all; students/applicants: files their own records point to). Storage "sign" and "remove" calls made with
// supabase-js are sent through the gateway as well.
const ACNHS_PRIVATE_BUCKETS = ['application-documents', 'student-documents', 'email-attachments'];
const ACNHS_PUBLIC_OBJECT = SUPABASE_CONFIG.url + '/storage/v1/object/public/';
const acnhsSignedCache = new Map();   // public URL -> { url, exp }

function acnhsPrivateRef(url) {
  if (typeof url !== 'string' || url.indexOf(ACNHS_PUBLIC_OBJECT) !== 0) return null;
  const rest = url.slice(ACNHS_PUBLIC_OBJECT.length);
  const cut = rest.search(/[?#]/);
  const pathPart = cut === -1 ? rest : rest.slice(0, cut);
  const slash = pathPart.indexOf('/');
  if (slash < 1) return null;
  const bucket = pathPart.slice(0, slash);
  if (ACNHS_PRIVATE_BUCKETS.indexOf(bucket) === -1) return null;
  let path = pathPart.slice(slash + 1);
  try { path = path.split('/').map(decodeURIComponent).join('/'); } catch (_) { /* keep as is */ }
  return { bucket, path, query: cut === -1 ? '' : rest.slice(cut) };
}

// Signed links for several public URLs at once: resolves Map(publicUrl -> signedUrl); URLs that cannot be signed are left out
async function acnhsSignUrls(urls) {
  const out = new Map();
  const now = Date.now();
  const byBucket = {};
  urls.forEach(function (u) {
    const hit = acnhsSignedCache.get(u);
    if (hit && hit.exp > now) { out.set(u, hit.url); return; }
    const ref = acnhsPrivateRef(u);
    if (!ref) return;
    (byBucket[ref.bucket] = byBucket[ref.bucket] || []).push({ u: u, ref: ref });
  });
  const token = acnhsAdminToken();
  const portal = acnhsPortalToken();
  if (!token && !portal) return out;
  await Promise.all(Object.keys(byBucket).map(async function (bucket) {
    const items = byBucket[bucket];
    const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_CONFIG.anonKey, Authorization: 'Bearer ' + SUPABASE_CONFIG.anonKey };
    if (token) headers['x-admin-token'] = token;
    if (portal) headers['x-portal-token'] = portal;
    // One request per URL when a batch is refused (one foreign file must not hide the others)
    const sign = async function (list) {
      try {
        const res = await acnhsNativeFetch(SUPABASE_CONFIG.url + '/functions/v1/admin-data/__storage/object/sign/' + encodeURIComponent(bucket), {
          method: 'POST', headers: headers, body: JSON.stringify({ paths: list.map(function (i) { return i.ref.path; }), expiresIn: 3600 })
        });
        if (!res.ok) return res.status === 403 && list.length > 1 ? 'split' : null;
        const data = await res.json();
        (Array.isArray(data) ? data : []).forEach(function (row, idx) {
          const item = list[idx];
          if (!item || !row || !row.signedURL || row.error) return;
          let signed = SUPABASE_CONFIG.url + '/storage/v1' + row.signedURL;
          if (/[?&]download/.test(item.ref.query)) signed += '&download=';
          acnhsSignedCache.set(item.u, { url: signed, exp: Date.now() + 50 * 60 * 1000 });
          out.set(item.u, signed);
        });
      } catch (_) { /* network: leave the link as it is */ }
      return null;
    };
    for (let i = 0; i < items.length; i += 100) {
      const chunk = items.slice(i, i + 100);
      if (await sign(chunk) === 'split') await Promise.all(chunk.map(function (it) { return sign([it]); }));
    }
  }));
  return out;
}

async function acnhsSignedUrl(url) {
  const m = await acnhsSignUrls([url]);
  return m.get(url) || url;
}
if (typeof window !== 'undefined') window.acnhsSignedUrl = acnhsSignedUrl;

const acnhsNativeFetch = (typeof window !== 'undefined' && typeof window.fetch === 'function') ? window.fetch.bind(window) : fetch;

// ── Demonstration student (test@acnhs.am) ──
// While the demo session is active every Supabase request is answered in the browser from fixture data (js/demo-student.js);
// nothing reaches the real database or Edge Functions. See js/demo-student.js.
const ACNHS_JS_BASE = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src)
  ? document.currentScript.src.replace(/[^/?#]*([?#].*)?$/, '') : 'js/';
let acnhsDemoLoading = null;

function acnhsDemoActive() {
  try {
    const flag = sessionStorage.getItem('demoStudent') === 'true' || localStorage.getItem('demoStudent') === 'true';
    return flag && String(sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail') || '').toLowerCase() === 'test@acnhs.am';
  } catch (_) { return false; }
}

function acnhsLoadDemo() {
  if (typeof window !== 'undefined' && window.ACNHS_DEMO) return Promise.resolve();
  if (!acnhsDemoLoading) {
    const load = function (file) {
      return new Promise(function (resolve) {
        const tag = document.createElement('script');
        tag.src = ACNHS_JS_BASE + file;
        tag.onload = resolve;
        tag.onerror = resolve;
        document.head.appendChild(tag);
      });
    };
    acnhsDemoLoading = (window.ACNHS_CURRICULUM ? Promise.resolve() : load('curriculum-data.js'))
      .then(function () { return load('demo-student.js'); })
      .then(function () { return load('demo-student-content.js'); });
  }
  return acnhsDemoLoading;
}

// Load the demo data while the page is still being parsed, so it is ready before the page's own scripts run
if (typeof document !== 'undefined' && document.readyState === 'loading' && !window.ACNHS_DEMO && acnhsDemoActive()) {
  document.write('<script src="' + ACNHS_JS_BASE + 'curriculum-data.js"><\/script><script src="' + ACNHS_JS_BASE + 'demo-student.js"><\/script><script src="' + ACNHS_JS_BASE + 'demo-student-content.js"><\/script>');
}

function acnhsPortalToken() {
  try { return sessionStorage.getItem('portalToken') || localStorage.getItem('portalToken') || ''; } catch (_) { return ''; }
}

// Used when the page has no AdminAuth library (student pages): drop the stale session and go to the login page
function acnhsSessionExpired(message) {
  try {
    ['isLoggedIn', 'isAdmin', 'primaryAdmin', 'userEmail', 'userName', 'userId', 'userRole', 'isStudentViewer', 'viewerAccountEmail',
      'studentRecordId', 'studentApplicationId', 'studentInstitutionalEmail', 'studentPersonalEmail', 'isApplicationLogin',
      'adminToken', 'portalToken', 'demoStudent'].forEach(function (k) { sessionStorage.removeItem(k); localStorage.removeItem(k); });
  } catch (_) { /* ignore */ }
  if (message) { try { alert(message); } catch (_) { /* ignore */ } }
  location.href = 'login.html';
}

// A tab signed in as a student, applicant or viewer never uses the admin session of another tab (localStorage is shared by all tabs)
function acnhsAdminToken() {
  try {
    if (sessionStorage.getItem('isLoggedIn') === 'true' && sessionStorage.getItem('isAdmin') === 'false') return '';
    return sessionStorage.getItem('adminToken') || localStorage.getItem('adminToken') || '';
  } catch (_) { return ''; }
}

// Storage calls made with supabase-js: signing a private file or removing files goes through the gateway; uploads go straight to Storage
async function acnhsStorageFetch(rest, input, init) {
  const method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
  const m = rest.match(/^object\/(sign\/)?([^/?]+)/);
  const bucket = m ? decodeURIComponent(m[2]) : '';
  const viaGateway = ACNHS_PRIVATE_BUCKETS.indexOf(bucket) !== -1 && ((m[1] && method === 'POST') || (!m[1] && method === 'DELETE' && !/^object\/[^/?]+\/./.test(rest)));
  const token = acnhsAdminToken();
  const portalToken = acnhsPortalToken();
  if (!viaGateway || (!token && !portalToken)) return fetch(input, init);
  const headers = new Headers((init && init.headers) || (typeof input !== 'string' && input && input.headers) || undefined);
  if (token) headers.set('x-admin-token', token);
  if (portalToken) headers.set('x-portal-token', portalToken);
  return fetch(SUPABASE_CONFIG.url + '/functions/v1/admin-data/__storage/' + rest, { method: method, headers: headers, body: init && 'body' in init ? init.body : undefined, signal: init && init.signal });
}

async function acnhsRestFetch(input, init) {
  let url = '';
  try { url = typeof input === 'string' ? input : (input && input.url) || String(input); } catch (_) { url = ''; }
  if (acnhsDemoActive() && url.startsWith(SUPABASE_CONFIG.url + '/')) {
    await acnhsLoadDemo();
    if (window.ACNHS_DEMO) return window.ACNHS_DEMO.handle(input, init);
  }
  const storagePrefix = SUPABASE_CONFIG.url + '/storage/v1/';
  if (url.startsWith(storagePrefix)) return acnhsStorageFetch(url.slice(storagePrefix.length), input, init);
  const prefix = SUPABASE_CONFIG.url + '/rest/v1/';
  if (!url.startsWith(prefix)) return fetch(input, init);

  const rest = url.slice(prefix.length);
  const table = rest.split('?')[0].split('/')[0];
  const method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const token = acnhsAdminToken();
  const portalToken = acnhsPortalToken();
  if (PROXIED_LOG_WRITES.has(table) && method === 'POST' && !token && !portalToken) {
    return new Response(null, { status: 204 });
  }
  const newApplication = table === 'applications' && method === 'POST' && !token;
  const viaGateway = PROXIED_TABLES.has(table) || PROXIED_GRADE_TABLES.has(table) || (PROXIED_READ_ONLY.has(table) && isRead) ||
    (PROXIED_LOG_WRITES.has(table) && method === 'POST') ||
    (PROXIED_ADMIN_WRITES.has(table) && !isRead && !!token) ||
    ((PROXIED_IDENTITY_TABLES.has(table) || PROXIED_OWNED_TABLES.has(table)) && (!!token || !!portalToken) && !newApplication) ||
    (PROXIED_APP_PRIVATE.has(table) && (!!token || !!portalToken) && !(table === 'registrations' && method === 'POST' && !token)) ||
    (PROXIED_APP_PUBLIC_READ.has(table) && (isRead ? !!token : (!!token || !!portalToken)));
  if (!viaGateway) return fetch(input, init);

  if (!token && !portalToken) {
    // A session opened before the security update has no token: sign in again
    const expiredMessage = 'Please sign in again to continue (security update).';
    if (typeof window !== 'undefined' && window.AdminAuth && typeof window.AdminAuth.sessionExpired === 'function') window.AdminAuth.sessionExpired(expiredMessage);
    else acnhsSessionExpired(expiredMessage);
    return new Response(JSON.stringify({ code: 'unauthorized', message: 'Session required', details: null, hint: null }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const target = SUPABASE_CONFIG.url + '/functions/v1/admin-data/' + rest;
  const headers = new Headers((init && init.headers) || (typeof input !== 'string' && input && input.headers) || undefined);
  if (token) headers.set('x-admin-token', token);
  if (portalToken) headers.set('x-portal-token', portalToken);
  const body = init && 'body' in init ? init.body : undefined;
  const res = await fetch(target, { method, headers, body, signal: init && init.signal });
  if (res.status === 401 && window.AdminAuth && typeof window.AdminAuth.sessionExpired === 'function') {
    try {
      const j = await res.clone().json();
      if (j && j.code === 'unauthorized') window.AdminAuth.sessionExpired('Your session has expired. Please sign in again.');
    } catch (_) { /* not JSON */ }
  }
  return res;
}

SUPABASE_CONFIG.options.global = Object.assign({}, SUPABASE_CONFIG.options.global, { fetch: acnhsRestFetch });

// The send-email function only sends for signed-in people. Attach the session tokens (admin, or student/teacher) to those requests,
// whichever way the page calls it (supabase.functions.invoke or a plain fetch).
(function () {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window.__acnhsFetchPatched) return;
  window.__acnhsFetchPatched = true;
  const nativeFetch = window.fetch.bind(window);
  const stored = (key) => { try { return sessionStorage.getItem(key) || localStorage.getItem(key) || ''; } catch (_) { return ''; } };
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (acnhsDemoActive() && url.indexOf(SUPABASE_CONFIG.url + '/') === 0) {
        return acnhsLoadDemo().then(function () {
          return window.ACNHS_DEMO ? window.ACNHS_DEMO.handle(input, init) : nativeFetch(input, init);
        });
      }
      if (acnhsPrivateRef(url)) {
        return acnhsSignedUrl(url).then(function (signed) { return nativeFetch(signed, init); });
      }
      // send-email and the video-call token function decide by who is asking: attach the session tokens
      if (url.indexOf('/functions/v1/send-email') !== -1 || url.indexOf('/functions/v1/generate-livekit-token') !== -1) {
        const headers = new Headers((init && init.headers) || (typeof input !== 'string' && input && input.headers) || undefined);
        const adminToken = acnhsAdminToken();
        const portalToken = stored('portalToken');
        if (adminToken && !headers.has('x-admin-token')) headers.set('x-admin-token', adminToken);
        if (portalToken && !headers.has('x-portal-token')) headers.set('x-portal-token', portalToken);
        init = Object.assign({}, init, { headers });
      }
    } catch (_) { /* never block a request because of this */ }
    return nativeFetch(input, init);
  };
})();

// Private documents on the page: links, images, frames and window.open() calls that point to a stored public URL are given a signed
// link (see "Private documents" above). Pages keep storing and rendering the public URL; nothing else needs to change.
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined' || window.__acnhsDocsPatched) return;
  window.__acnhsDocsPatched = true;
  const ATTRS = [['a', 'href'], ['img', 'src'], ['iframe', 'src'], ['embed', 'src'], ['object', 'data'], ['source', 'src'], ['video', 'src'], ['audio', 'src'], ['link', 'href']];
  const SELECTOR = ATTRS.map(function (p) { return p[0] + '[' + p[1] + '*="/storage/v1/object/public/"]'; }).join(',');
  const attrOf = function (el) { const t = el.tagName.toLowerCase(); const hit = ATTRS.find(function (p) { return p[0] === t; }); return hit ? hit[1] : null; };
  let pending = new Set();
  let timer = null;

  function flush() {
    timer = null;
    const els = Array.from(pending);
    pending = new Set();
    const urls = [];
    els.forEach(function (el) { const a = attrOf(el); const v = a && el.getAttribute(a); if (v && acnhsPrivateRef(v) && urls.indexOf(v) === -1) urls.push(v); });
    if (!urls.length) return;
    acnhsSignUrls(urls).then(function (map) {
      els.forEach(function (el) {
        const a = attrOf(el);
        const v = a && el.getAttribute(a);
        const signed = v && map.get(v);
        if (!signed) return;
        el.setAttribute('data-acnhs-doc', v);
        el.setAttribute(a, signed);
      });
    });
  }

  function queue(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(SELECTOR)) pending.add(root);
    if (root.querySelectorAll) root.querySelectorAll(SELECTOR).forEach(function (el) { pending.add(el); });
    if (pending.size && !timer) timer = setTimeout(flush, 20);
  }

  function start() {
    queue(document.documentElement);
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        if (r.type === 'attributes') queue(r.target);
        else r.addedNodes.forEach(queue);
      });
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'src', 'data'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  // A click that comes before the link was signed (or after the signed link expired) opens a fresh signed link
  document.addEventListener('click', function (e) {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const original = a.getAttribute('data-acnhs-doc') || a.getAttribute('href');
    if (!acnhsPrivateRef(original)) return;
    const cached = acnhsSignedCache.get(original);
    if (a.getAttribute('data-acnhs-doc') && cached && cached.exp > Date.now()) return;
    e.preventDefault();
    const newTab = a.target === '_blank' || e.metaKey || e.ctrlKey;
    const win = newTab ? window.open('about:blank', '_blank') : null;
    acnhsSignedUrl(original).then(function (signed) {
      a.setAttribute('data-acnhs-doc', original);
      a.setAttribute('href', signed);
      if (win) win.location.href = signed;
      else if (a.hasAttribute('download')) a.click();
      else window.location.href = signed;
    });
  }, true);

  const nativeOpen = window.open;
  window.open = function (url, target, features) {
    if (typeof url === 'string' && acnhsPrivateRef(url)) {
      const win = nativeOpen.call(window, 'about:blank', target || '_blank', features);
      acnhsSignedUrl(url).then(function (signed) { if (win) win.location.href = signed; });
      return win;
    }
    return nativeOpen.apply(window, arguments);
  };
})();

// Initialize Supabase client
let supabaseClient = null;

function setSupabaseOwnerHeader(ownerId, ownerRole) {
  if (!ownerId) return;
  SUPABASE_CONFIG.options.global = SUPABASE_CONFIG.options.global || {};
  SUPABASE_CONFIG.options.global.headers = SUPABASE_CONFIG.options.global.headers || {};

  const role = (ownerRole || 'student').toLowerCase().trim();

  // Prevent rebuilding the client if both headers are already correctly set
  if (
    SUPABASE_CONFIG.options.global.headers['x-owner-id']   === ownerId &&
    SUPABASE_CONFIG.options.global.headers['x-owner-role'] === role
  ) {
    return;
  }

  SUPABASE_CONFIG.options.global.headers['x-owner-id']   = ownerId;
  SUPABASE_CONFIG.options.global.headers['x-owner-role'] = role;

  // If a client already exists, rebuild so new headers apply immediately.
  if (supabaseClient && typeof window !== 'undefined' && window.supabase) {
    supabaseClient = window.supabase.createClient(
      SUPABASE_CONFIG.url,
      SUPABASE_CONFIG.anonKey,
      SUPABASE_CONFIG.options
    );
  }
}

function initSupabase() {
  if (typeof window.supabase === 'undefined' || !window.supabase) {
    console.error('Supabase library not loaded. Please include the Supabase CDN script.');
    return null;
  }
  
  if (!supabaseClient) {
    supabaseClient = window.supabase.createClient(
      SUPABASE_CONFIG.url,
      SUPABASE_CONFIG.anonKey,
      SUPABASE_CONFIG.options
    );
  }
  
  return supabaseClient;
}

// Export for use in other scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SUPABASE_CONFIG, initSupabase, setSupabaseOwnerHeader };
}
