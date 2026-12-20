// Classroom stage for the call pages (Videocall.html, videocall-student.html):
//  • active speaker for everyone, the meeting creator included: LiveKit's voice-activity detection (server-side, not
//    "is the mic on") with light hysteresis — a new voice takes the stage after ~0.3 s, but only once the current speaker
//    has paused, so short interjections and background noise do not make the layout jump
//  • layout: every tile is positioned absolutely and only its position/size changes, briefly animated (tiles are never
//    moved in the DOM, so videos keep playing — iOS Safari pauses a moved video). Speaker view: the speaker large with
//    five tiles beside it and everyone else in a scrolling grid below; Gallery view: everyone, sized to fit, scrolling
//    when there are many. Nobody is ever hidden; tiles scrolled out of sight stop receiving video (bandwidth / CPU)
//  • who is large (same rule on every screen): 1) the participant the host pinned for everyone, 2) whoever is speaking,
//    3) the class's instructor (the session host) — the stage returns to them ~1.5 s after the last speaker stops
//  • badges: crossed-out mic, pinned, raised hand
//  • camera off: the person's camera-off picture (admins / instructors: their saved picture or the ACNHS logo; students: their ID
//    photo), shown whole inside the tile; initials only when there is no picture. Pictures come from cfg.fetchCameraOff (the token
//    function checks who may see them); a 'camoff' message from someone makes everyone fetch that person's picture again
//  • media upkeep: remote video stays muted (always allowed to autoplay on iOS / Android), sound plays through
//    separate audio elements (with a "Tap to turn on sound" button when the browser blocks it), paused videos are
//    restarted, failed subscriptions retried, the received quality follows the tile size
// Host commands (pin, mute, warn, remove) travel over LiveKit (topic TOPIC) and are obeyed only when LiveKit says the
// session host sent them; raising a hand, and an instructor / admin lowering one, are accepted from anyone (LiveKit tells who).
(function () {
  const TOPIC = 'acnhs-classroom';
  const MIN_TALK = 300;   // must talk this long (ms) before taking the stage
  const GRACE = 450;      // pauses between words shorter than this keep a turn going
  const QUIET = 800;      // the current speaker keeps the stage until silent this long
  const DWELL = 900;      // at least this long between two switches
  const RETURN = 1500;    // silence (nobody talking) this long hands the stage back to the instructor

  let cfg = null;
  let pinned = null;
  let speaker = null;
  let lastSwitch = 0;
  let currentDominant = null;
  let speakerOn = true;
  let viewMode = 'speaker';
  try { viewMode = localStorage.getItem('acnhsViewMode') === 'grid' ? 'grid' : 'speaker'; } catch (_) { /* storage blocked */ }
  const talk = new Map();   // uid -> { since, last }
  const hands = new Map();  // uid -> raised at
  const framed = new Set(); // uids whose picture has an overlay drawn into it (the host's banner / logo): shown whole, never cropped
  const camOff = new Map(); // uid -> { kind: 'staff' | 'photo' | 'none', src, at }: what to show while their camera is off
  const lostSince = new Map(); // uid -> when LiveKit started reporting their connection as lost (phone out of signal, laptop closed)
  const LOST_GONE = 8000;      // lost this long = treated as gone until they are back (the server itself waits ~30 s)
  let goneKey = '';
  const camOffTried = new Map();
  let camOffBusy = false;

  const MIC_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
  const PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 3.24H7z"/><path d="M8 2h8"/></svg>';

  const CSS = `
    .video-grid.stage-abs { position: relative !important; display: block !important; min-height: 180px; }
    .video-grid.stage-abs > .video-tile { position: absolute !important; margin: 0 !important; aspect-ratio: auto !important; transform: none !important;
      max-width: none !important; min-width: 0 !important; min-height: 0 !important; box-sizing: border-box;
      transition: left .14s ease-out, top .14s ease-out, width .14s ease-out, height .14s ease-out, box-shadow .15s ease, border-color .15s ease !important; }
    .video-grid.stage-abs > .video-tile.stage-new { transition: none !important; }
    .video-grid.stage-abs > .video-tile.stage-off { visibility: hidden !important; pointer-events: none; }
    .video-grid.stage-abs > .video-tile > video { transition: opacity .15s ease; }
    .video-grid.stage-abs > .video-tile.stage-framed > video { object-fit: contain !important; background: #050b16; }
    .video-grid.stage-abs { overflow-y: auto !important; overflow-x: hidden !important; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(201,168,76,0.35) transparent; }
    .stage-spacer { position: absolute; left: 0; width: 1px; height: 1px; pointer-events: none; visibility: hidden; }
    .stage-hint { position: absolute; z-index: 30; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; min-height: 36px;
      border-radius: 999px; border: 1px solid rgba(201,168,76,0.5); background: rgba(6,18,34,0.94); color: #f1e3bc; font: 600 12.5px Inter, system-ui, sans-serif;
      box-shadow: 0 8px 24px rgba(0,0,0,0.5); cursor: pointer; white-space: nowrap; }
    .stage-hint:hover { background: rgba(201,168,76,0.22); }
    .stage-hint[hidden] { display: none; }
    .video-tile.stage-small .tile-role { display: none; }
    .video-tile.stage-small .tile-name { font-size: 11px; }
    .video-tile.stage-small .video-avatar { font-size: 18px; }
    .video-tile.stage-small .tile-status { display: none; }
    @media (prefers-reduced-motion: reduce) { .video-grid.stage-abs > .video-tile { transition: none !important; } }
    .tile-mic { position: absolute; right: 8px; bottom: 8px; z-index: 6; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      background: rgba(220, 38, 38, 0.92); color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: none; }
    .tile-mic svg { width: 14px; height: 14px; }
    .tile-mic[hidden], .tile-pin[hidden], .tile-hand[hidden] { display: none !important; }
    .tile-camoff { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; box-sizing: border-box;
      padding: 11%; pointer-events: none; border-radius: inherit; overflow: hidden;
      background: radial-gradient(120% 95% at 50% 32%, #14335f 0%, #0a1d38 48%, #050f1f 100%); }
    .tile-camoff[hidden] { display: none !important; }
    .tile-camoff img { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; user-select: none; }
    .tile-camoff.is-photo img { border-radius: 8px; border: 2px solid rgba(201,168,76,0.62); background: #0b1a30;
      box-shadow: 0 12px 30px rgba(0,0,0,0.55), 0 0 0 5px rgba(201,168,76,0.08); }
    .tile-camoff.is-custom img { border-radius: 10px; box-shadow: 0 12px 30px rgba(0,0,0,0.5); }
    .tile-camoff.is-logo { padding: 13%; }
    .tile-camoff.is-logo img { filter: drop-shadow(0 0 22px rgba(201,168,76,0.28)); }
    .video-tile.stage-small .tile-camoff { padding: 9%; }
    .video-tile.stage-small .tile-camoff.is-logo { padding: 11%; }
    .video-tile.stage-small .tile-camoff.is-photo img { border-width: 1.5px; border-radius: 6px; box-shadow: 0 6px 16px rgba(0,0,0,0.5); }
    .ptt-pill { position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 1200; display: inline-flex; align-items: center; gap: 8px;
      padding: 8px 16px; border-radius: 999px; background: rgba(22,163,74,0.95); color: #fff; font: 600 13px Inter, system-ui, sans-serif;
      box-shadow: 0 8px 24px rgba(0,0,0,0.45); pointer-events: none; }
    .ptt-pill[hidden] { display: none; }
    .ptt-pill svg { width: 15px; height: 15px; }
    .ptt-pill kbd { font: 600 11px ui-monospace, Menlo, monospace; padding: 1px 6px; border-radius: 5px; background: rgba(255,255,255,0.22); }
    .video-tile.stage-small .tile-mic { width: 22px; height: 22px; right: 6px; bottom: 6px; }
    .video-tile.stage-small .tile-mic svg { width: 12px; height: 12px; }
    .tile-pin { position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px 3px 8px;
      border-radius: 999px; background: rgba(4,14,28,0.85); border: 1px solid rgba(201,168,76,0.55); color: #f1e3bc; font: 600 11px Inter, system-ui, sans-serif; pointer-events: none; white-space: nowrap; }
    .tile-pin svg { width: 12px; height: 12px; }
    .video-tile.stage-small .tile-pin { display: none !important; }
    .tile-hand { position: absolute; left: 8px; bottom: 42px; z-index: 6; display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px;
      background: #f59e0b; color: #241500; font: 700 11.5px Inter, system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,0.45); pointer-events: none; animation: tileHandIn .25s ease-out; }
    .video-tile.stage-small .tile-hand { bottom: 30px; padding: 3px 7px; }
    .video-tile.stage-small .tile-hand span { display: none; }
    .video-tile.hand-up { border-color: #f59e0b !important; }
    @keyframes tileHandIn { from { transform: translateY(6px); opacity: 0; } to { transform: none; opacity: 1; } }
    .stage-sound { position: fixed; left: 50%; top: max(14px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 1500; display: inline-flex; align-items: center; gap: 8px;
      padding: 11px 18px; border-radius: 999px; border: 1px solid rgba(201,168,76,0.6); background: #0b1d36; color: #f1e3bc; font: 700 14px Inter, system-ui, sans-serif;
      box-shadow: 0 12px 30px rgba(0,0,0,0.55); cursor: pointer; min-height: 44px; }
    .stage-sound[hidden] { display: none; }
  `;

  const has = (tiles, uid) => !!uid && tiles.some((t) => t.dataset.uid === uid);
  function room() { return cfg && cfg.getRoom ? cfg.getRoom() : null; }
  function localUid() { return String((cfg && cfg.localUid && cfg.localUid()) || ''); }
  const LK = () => window.LivekitClient;

  // true = on, false = muted, null = not in the call (no badge)
  function micState(uid) {
    const r = room();
    if (!r) return null;
    if (uid === localUid()) return cfg.localMicOn ? !!cfg.localMicOn() : null;
    const p = r.remoteParticipants && r.remoteParticipants.get(uid);
    if (!p) return null;
    const pub = p.getTrackPublication(LK().Track.Source.Microphone);
    return !!(pub && !pub.isMuted);
  }

  function people(r) {
    const list = [...(r.remoteParticipants ? r.remoteParticipants.values() : [])];
    if (r.localParticipant) list.push(r.localParticipant);
    return list;
  }

  function track() {
    const r = room();
    const now = performance.now();
    if (!r) { talk.clear(); speaker = null; return; }
    const all = people(r);
    for (const p of all) {
      const uid = String(p.identity);
      const t = talk.get(uid) || { since: 0, last: 0 };
      if (p.isSpeaking && micState(uid) !== false) { if (!t.since) t.since = now; t.last = now; }
      else if (t.since && now - t.last > GRACE) t.since = 0;
      talk.set(uid, t);
    }
    // Everyone can take the stage, the person on this screen included (like Google Meet's speaker view)
    let best = null, level = -1;
    for (const p of all) {
      const t = talk.get(String(p.identity));
      if (t && t.since && now - t.since >= MIN_TALK && (p.audioLevel || 0) > level) { best = String(p.identity); level = p.audioLevel || 0; }
    }
    if (best && best !== speaker) {
      const cur = speaker && talk.get(speaker);
      const quiet = !cur || !cur.last || now - cur.last > QUIET;
      if (!speaker || (quiet && now - lastSwitch > DWELL)) { speaker = best; lastSwitch = now; }
    }
    // the speaker has stopped and nobody else is talking: back to the instructor (the default)
    if (speaker && !best) {
      const cur = talk.get(speaker);
      const someoneTalking = all.some((p) => (talk.get(String(p.identity)) || {}).since);
      if (!someoneTalking && (!cur || !cur.last || now - cur.last > RETURN)) { speaker = null; lastSwitch = now; }
    }
  }

  function badge(tile, cls, html, show, label) {
    let el = tile.querySelector(`:scope > .${cls}`);
    if (show && !el) {
      el = document.createElement('div');
      el.className = cls;
      el.innerHTML = html;
      if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); el.title = label; }
      tile.appendChild(el);
    }
    if (el) el.hidden = !show;
  }

  // ── Geometry ──
  // Speaker view: the dominant video on the left with as many tiles beside it as fit (below it on narrow / portrait screens), then
  // everyone else in a grid underneath that scrolls. Gallery view: everyone the same size, as large as fits; when that
  // would be too small the gallery keeps a readable size and scrolls. No participant is ever left out.
  const FEATURED = 5;
  let featured = [];   // uids in the strip next to the speaker (kept stable; a newly active person replaces the quietest)
  const fit = (aw, ah, ar = 16 / 9) => { let w = Math.max(0, aw), h = w / ar; if (h > ah) { h = Math.max(0, ah); w = h * ar; } return { w, h }; };
  // the shape of the picture a tile is showing (16:9 until frames arrive / while the camera is off)
  function pictureAspect(tile) {
    const v = tile && tile.querySelector(':scope > video');
    if (!v || !v.videoWidth || !v.videoHeight || v.style.display === 'none') return 16 / 9;
    return Math.min(2.4, Math.max(0.5, v.videoWidth / v.videoHeight));
  }
  const activity = (uid) => Math.max((talk.get(uid) || {}).last || 0, hands.get(uid) || 0);
  function pickFeatured(others, max) {
    const now = performance.now();
    const uids = others.map((t) => t.dataset.uid);
    featured = featured.filter((u) => uids.includes(u));
    const rest = uids.filter((u) => !featured.includes(u)).sort((a, b) => activity(b) - activity(a));
    if (featured.length > max) featured = featured.slice(0, max);
    while (featured.length < max && rest.length) featured.push(rest.shift());
    for (const u of rest) {
      const a = activity(u);
      if (!a || now - a > 3000) break;
      let wi = -1, wa = Infinity;
      featured.forEach((f, i) => { const x = activity(f); if (x < wa) { wa = x; wi = i; } });
      if (wi < 0 || a <= wa + 1500) break;
      featured[wi] = u;
    }
    return featured.map((u) => others.find((t) => t.dataset.uid === u)).filter(Boolean);
  }
  function gridBelow(out, list, W, y, gap) {
    if (!list.length) return y;
    const target = W < 520 ? (W - gap) / 2 : W < 900 ? 170 : 210;
    const c = Math.max(2, Math.floor((W + gap) / (target + gap)));
    const w = (W - gap * (c - 1)) / c, h = w * 9 / 16;
    const rows = Math.ceil(list.length / c);
    list.forEach((t, i) => {
      const row = Math.floor(i / c), col = i % c;
      const inRow = row === rows - 1 ? list.length - c * (rows - 1) : c;
      const x0 = (W - (inRow * w + (inRow - 1) * gap)) / 2;
      out.set(t, { x: x0 + col * (w + gap), y: y + row * (h + gap), w, h });
    });
    return y + rows * (h + gap) - gap;
  }
  function speakerLayout(tiles, dom, W, H, gap) {
    const out = new Map();
    const others = tiles.filter((t) => t !== dom);
    const narrow = W < 700 || W < H * 1.15;
    let feat, rest, below;
    if (!narrow) {
      // the speaker on the left, as large as the height allows (at most ~68 % of the width); the space on the right holds as
      // many others as fit (one to four columns of readable tiles); anyone left over goes in the grid below, which peeks in
      const ar = Math.max(0.75, pictureAspect(dom));
      const layoutFor = (top) => {
        const mw = others.length ? Math.min(top * ar, W * 0.68) : Math.min(top * ar, W);
        const R = W - mw - gap;
        let best = null;
        for (let c = 1; c <= 4 && others.length; c++) {
          const tw = (R - gap * (c - 1)) / c;
          if (tw < 124 && c > 1) break;
          const th0 = tw * 9 / 16;
          const cap = c * Math.max(1, Math.floor((top + gap) / (th0 + gap)));
          const show = Math.min(others.length, cap);
          const rows = Math.ceil(show / c);
          const h = Math.min(th0, (top - gap * (rows - 1)) / rows);
          if (!best || show > best.show || (show === best.show && h > best.h)) best = { c, rows, show, h, w: h * 16 / 9 };
        }
        return { mw, best };
      };
      let top = H;
      let L = layoutFor(top);
      if (L.best && L.best.show < others.length) { top = Math.max(220, Math.round(H * 0.8)); L = layoutFor(top); }
      feat = pickFeatured(others, L.best ? L.best.show : 0);
      rest = others.filter((t) => !feat.includes(t));
      const m = fit(L.mw, top, ar);
      const g = feat.length ? L.best : null;
      const blockW = g ? g.c * g.w + (g.c - 1) * gap : 0, blockH = g ? g.rows * g.h + (g.rows - 1) * gap : 0;
      // the row is as tall as its taller side, so no empty band is left above the grid below
      const rowH = rest.length ? Math.max(m.h, blockH) : top;
      out.set(dom, { x: feat.length ? 0 : (W - m.w) / 2, y: (rowH - m.h) / 2, w: m.w, h: m.h });
      if (g) {
        const x0 = m.w + gap + Math.max(0, (W - m.w - gap - blockW) / 2), y0 = (rowH - blockH) / 2;
        feat.forEach((t, i) => out.set(t, { x: x0 + (i % g.c) * (g.w + gap), y: y0 + Math.floor(i / g.c) * (g.h + gap), w: g.w, h: g.h }));
      }
      below = rowH + gap * 2;
    } else {
      // phones / portrait: the speaker across the width, everyone else in two or three columns below
      feat = pickFeatured(others, FEATURED);
      rest = others.filter((t) => !feat.includes(t));
      let mw, mh;
      // the speaker's tile takes the picture's own shape: a landscape camera (laptop, the instructor's banner) is shown whole at
      // 16:9; a portrait phone camera gets a taller tile, within limits so the others stay in view
      const ar = pictureAspect(dom);
      if (H > W) {
        mw = W;
        mh = W / ar;
        if (!framed.has(dom.dataset.uid)) mh = Math.max(W * 0.5, mh);
        mh = Math.min(mh, W * 1.25, H * 0.62);
      } else { const m = fit(W, H * 0.72, ar); mw = m.w; mh = m.h; }
      out.set(dom, { x: (W - mw) / 2, y: 0, w: mw, h: mh });
      below = mh + gap;
      rest = feat.concat(rest);
    }
    const end = gridBelow(out, rest, W, below, gap);
    return { out, contentH: rest.length ? end : (narrow ? below - gap : H), restStart: rest.length && !narrow ? below : null, restCount: !narrow ? rest.length : 0 };
  }
  function galleryLayout(tiles, W, H, gap) {
    const out = new Map(), n = tiles.length;
    let best = null;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const s = fit((W - gap * (c - 1)) / c, (H - gap * (r - 1)) / r);
      if (!best || s.w > best.w + 0.5) best = { c, r, w: s.w, h: s.h };
    }
    // everyone fits on screen while tiles stay readable (~120 px; three columns on phones); beyond that it scrolls
    const minW = W < 520 ? (W - gap * 2) / 3 : 120;
    if (n > 1 && best.w < minW) {
      const c = Math.max(1, Math.floor((W + gap) / (minW + gap)));
      const w = (W - gap * (c - 1)) / c, h = w * 9 / 16, r = Math.ceil(n / c);
      best = { c, r, w, h };
    }
    const blockH = best.r * best.h + (best.r - 1) * gap;
    const y0 = Math.max(0, (H - blockH) / 2);
    tiles.forEach((t, i) => {
      const row = Math.floor(i / best.c), col = i % best.c;
      const inRow = row === best.r - 1 ? n - best.c * (best.r - 1) : best.c;
      const rowW = inRow * best.w + (inRow - 1) * gap;
      out.set(t, { x: (W - rowW) / 2 + col * (best.w + gap), y: y0 + row * (best.h + gap), w: best.w, h: best.h });
    });
    return { out, contentH: y0 + blockH, restStart: null, restCount: 0 };
  }

  function setBox(t, r, padL, padT) {
    const v = [Math.round(r.x + padL), Math.round(r.y + padT), Math.round(r.w), Math.round(r.h)];
    const prev = t._stageBox;
    if (prev && prev[0] === v[0] && prev[1] === v[1] && prev[2] === v[2] && prev[3] === v[3]) return;
    if (!prev) t.classList.add('stage-new');
    t._stageBox = v;
    t.style.setProperty('left', v[0] + 'px', 'important');
    t.style.setProperty('top', v[1] + 'px', 'important');
    t.style.setProperty('width', v[2] + 'px', 'important');
    t.style.setProperty('height', v[3] + 'px', 'important');
    if (!prev) requestAnimationFrame(() => requestAnimationFrame(() => t.classList.remove('stage-new')));
  }

  // Received video: off for tiles scrolled out of sight (no download, no decoding), quality by tile size for the rest
  function videoFeed(pub, w, visible) {
    if (!pub || pub.kind !== 'video') return;
    if (typeof pub.setEnabled === 'function' && pub._acnhsOn !== visible) {
      pub._acnhsOn = visible;
      try { pub.setEnabled(visible); } catch (_) { /* not subscribed yet */ }
    }
    const VQ = LK() && LK().VideoQuality;
    if (!visible || !VQ || typeof pub.setVideoQuality !== 'function') return;
    const q = w >= 520 ? VQ.HIGH : w >= 250 ? VQ.MEDIUM : VQ.LOW;
    if (pub._acnhsQ === q) return;
    pub._acnhsQ = q;
    try { pub.setVideoQuality(q); } catch (_) { /* not subscribed yet */ }
  }

  let lastRest = { start: null, count: 0 };
  function scrollHint(grid, show, count) {
    const host = grid.parentElement;
    if (!host) return;
    let hint = host.querySelector(':scope > .stage-hint');
    if (!show) { if (hint) hint.hidden = true; return; }
    if (!hint) {
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      hint = document.createElement('button');
      hint.type = 'button';
      hint.className = 'stage-hint';
      hint.addEventListener('click', () => { if (lastRest.start != null) grid.scrollTo({ top: lastRest.start, behavior: 'smooth' }); });
      host.appendChild(hint);
    }
    hint.hidden = false;
    hint.textContent = `↓  ${count} more ${count === 1 ? 'participant' : 'participants'}`;
    hint.style.left = `${grid.offsetLeft + grid.offsetWidth / 2}px`;
    hint.style.top = `${grid.offsetTop + grid.clientHeight - 44}px`;
  }

  function apply() {
    if (!cfg || !cfg.grid) return;
    const grid = cfg.grid;
    grid.classList.add('stage-abs');
    const tiles = [...grid.querySelectorAll(':scope > .video-tile')];
    const people = tiles.filter((t) => t.dataset.uid && !t.dataset.empty);
    const me = localUid();
    let dom = has(people, pinned) ? pinned : null;
    if (!dom && viewMode === 'speaker') {
      const fallback = cfg.defaultDominant ? String(cfg.defaultDominant() || '') : '';
      dom = (has(people, speaker) ? speaker : null)
        || (fallback && has(people, fallback) ? fallback : null)
        || (people.find((t) => t.dataset.uid !== me) || {}).dataset?.uid || null;
    }
    if (people.length < 2) dom = null;
    currentDominant = dom;
    const domTile = dom ? people.find((t) => t.dataset.uid === dom) : null;

    const cs = getComputedStyle(grid);
    const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0;
    const W = grid.clientWidth - padL - (parseFloat(cs.paddingRight) || 0);
    const H = grid.clientHeight - padT - (parseFloat(cs.paddingBottom) || 0);
    const gap = W < 600 ? 6 : 8;
    const shown = tiles.filter((t) => t.style.display !== 'none');
    // the pinned / speaking person leads the gallery too, so they are never off screen
    const galleryOrder = domTile && viewMode !== 'speaker' ? [domTile].concat(shown.filter((t) => t !== domTile)) : shown;
    const L = W > 40 && H > 40 && shown.length
      ? (domTile && viewMode === 'speaker' ? speakerLayout(shown, domTile, W, H, gap) : galleryLayout(galleryOrder, W, H, gap))
      : { out: new Map(), contentH: 0, restStart: null, restCount: 0 };
    lastRest = { start: L.restStart, count: L.restCount };
    // the scroll height follows the content (absolute tiles alone do not always extend it)
    let spacer = grid.querySelector(':scope > .stage-spacer');
    if (!spacer) { spacer = document.createElement('div'); spacer.className = 'stage-spacer'; spacer.setAttribute('aria-hidden', 'true'); grid.appendChild(spacer); }
    spacer.style.top = `${Math.round(padT + Math.max(L.contentH, 0))}px`;
    if (L.contentH <= H + 1 && grid.scrollTop) grid.scrollTop = 0;
    const scrollTop = grid.scrollTop;
    scrollHint(grid, L.restCount > 0 && L.restStart != null && scrollTop < 40 && L.contentH > H + 20, L.restCount);

    const r = room();
    const now = performance.now();
    for (const t of tiles) {
      const box = L.out.get(t);
      t.classList.toggle('stage-off', !box);
      if (box) { setBox(t, box, padL, padT); t.classList.toggle('stage-small', box.w < 250); }
      const uid = t.dataset.uid;
      if (!uid || t.dataset.empty) continue;
      t.classList.toggle('is-dominant', t === domTile);
      t.classList.toggle('is-pinned', uid === pinned);
      t.classList.toggle('stage-framed', framed.has(uid));
      const mic = micState(uid);
      badge(t, 'tile-mic', MIC_OFF, mic === false, 'Microphone muted');
      badge(t, 'tile-pin', `${PIN}<span>Pinned for everyone</span>`, uid === pinned, '');
      badge(t, 'tile-hand', '✋<span>Hand raised</span>', hands.has(uid), 'Hand raised');
      t.classList.toggle('hand-up', hands.has(uid));
      const tk = talk.get(uid);
      t.classList.toggle('speaking', !!(tk && tk.last && now - tk.last < 350 && mic !== false));
      // Initials only while no picture arrives (camera off, or the stream is not there yet)
      const v = t.querySelector(':scope > video');
      const vt = v && v.srcObject && v.srcObject.getVideoTracks ? v.srcObject.getVideoTracks()[0] : null;
      const live = !!(v && vt && vt.readyState === 'live' && v.readyState >= 2 && v.videoWidth > 0 && v.style.display !== 'none');
      const pictured = camOffLayer(t, uid, live);
      const av = t.querySelector(':scope > .video-avatar');
      if (av) { const d = live || pictured ? 'none' : ''; if (av.style.display !== d) av.style.display = d; }
      if (v) { const o = live ? '1' : '0'; if (v.style.opacity !== o) v.style.opacity = o; }
      const p = r && uid !== me && r.remoteParticipants && r.remoteParticipants.get(uid);
      if (p) {
        const visible = !!box && box.y + box.h > scrollTop - 150 && box.y < scrollTop + H + 150;
        for (const pub of p.trackPublications.values()) videoFeed(pub, box ? box.w : 0, visible);
      }
    }
    document.querySelectorAll('[data-mic-uid]').forEach((el) => {
      const m = micState(el.dataset.micUid);
      const v = m === null ? 'away' : m ? 'on' : 'off';
      if (el.dataset.mic !== v) el.dataset.mic = v;
    });
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  }

  // ── Media upkeep ──
  function audioBox() {
    let b = document.getElementById('lkAudio');
    if (!b) { b = document.createElement('div'); b.id = 'lkAudio'; b.hidden = true; document.body.appendChild(b); }
    return b;
  }
  // Play a participant's sound through its own <audio> element (LiveKit attach handles autoplay and the audio unlock)
  function syncAudio(participant) {
    for (const pub of participant.trackPublications.values()) {
      const t = pub.track;
      if (!t || pub.kind !== 'audio' || t._acnhsEl) continue;
      try {
        const el = t.attach();
        el.dataset.uid = String(participant.identity);
        el.muted = !speakerOn;
        audioBox().appendChild(el);
        t._acnhsEl = el;
      } catch (_) { /* not ready yet; next round */ }
    }
  }
  function dropAudio(track) {
    if (!track || track.kind !== 'audio') return;
    try { track.detach().forEach((el) => el.remove()); } catch (_) { /* gone */ }
    track._acnhsEl = null;
  }
  function setSpeaker(on) {
    speakerOn = !!on;
    document.querySelectorAll('#lkAudio audio').forEach((a) => { a.muted = !speakerOn; });
    if (speakerOn) { const r = room(); if (r && !r.canPlaybackAudio) r.startAudio().catch(() => {}); }
  }
  let soundBtn = null;
  function soundButton() {
    if (soundBtn) return soundBtn;
    soundBtn = document.createElement('button');
    soundBtn.type = 'button';
    soundBtn.className = 'stage-sound';
    soundBtn.hidden = true;
    soundBtn.innerHTML = '🔊 <span>Tap to turn on sound</span>';
    soundBtn.addEventListener('click', () => {
      const r = room();
      if (r) r.startAudio().then(() => { soundBtn.hidden = !!(room() && !room().canPlaybackAudio); }).catch(() => {});
      audioCtx();
    });
    document.body.appendChild(soundBtn);
    return soundBtn;
  }
  let lastUpkeep = 0;
  function upkeep() {
    const r = room();
    // a browser can pause a muted video (app switch, power saving): start it again
    document.querySelectorAll('.video-tile video').forEach((v) => { if (v.srcObject && v.paused && !v.ended) v.play().catch(() => {}); });
    if (!r) { if (soundBtn) soundBtn.hidden = true; return; }
    soundButton().hidden = r.canPlaybackAudio !== false || !speakerOn || !(r.remoteParticipants && r.remoteParticipants.size);
    const now = Date.now();
    for (const p of (r.remoteParticipants ? r.remoteParticipants.values() : [])) {
      // a subscription that failed or dropped: ask again (at most every 5 s per track)
      for (const pub of p.trackPublications.values()) {
        if (!pub.isSubscribed && typeof pub.setSubscribed === 'function' && pub.isDesired !== false && (!pub._acnhsRetry || now - pub._acnhsRetry > 5000)) {
          pub._acnhsRetry = now;
          try { pub.setSubscribed(true); } catch (_) { /* not possible right now */ }
        }
      }
      syncAudio(p);
      if (cfg.reconcile) { try { cfg.reconcile(p); } catch (_) { /* page busy */ } }
    }
    fetchCameraOff();
    // connections reported lost for a while count as gone (the page hides them; they come back with the connection)
    const gone = [];
    for (const p of (r.remoteParticipants ? r.remoteParticipants.values() : [])) {
      const uid = String(p.identity);
      if (p.connectionQuality === 'lost') { if (!lostSince.has(uid)) lostSince.set(uid, now); } else lostSince.delete(uid);
      if (lostSince.has(uid) && now - lostSince.get(uid) > LOST_GONE) gone.push(uid);
    }
    for (const uid of [...lostSince.keys()]) if (!(r.remoteParticipants && r.remoteParticipants.has(uid))) lostSince.delete(uid);
    const key = gone.sort().join(',');
    if (key !== goneKey) { goneKey = key; if (cfg.presenceChanged) { try { cfg.presenceChanged(); } catch (_) { /* page busy */ } } }
    // hands of people who have left
    for (const uid of [...hands.keys()]) if (uid !== localUid() && !(r.remoteParticipants && r.remoteParticipants.has(uid))) setHand(uid, false);
  }

  // ── Camera-off pictures ──
  function camOffLayer(t, uid, live) {
    const co = camOff.get(uid);
    const src = co ? (co.src || (co.kind === 'staff' ? (window.ACNHS_LOGO_DATA_URL || '') : '')) : '';
    let layer = t.querySelector(':scope > .tile-camoff');
    if (live || !src) { if (layer && !layer.hidden) layer.hidden = true; return false; }
    if (!layer) {
      layer = document.createElement('div');
      layer.setAttribute('aria-hidden', 'true');
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      // a picture that does not load (expired or removed file): initials instead
      img.addEventListener('error', () => { layer.dataset.failed = img.getAttribute('src') || ''; layer.hidden = true; schedule(); });
      layer.appendChild(img);
      const v = t.querySelector(':scope > video');
      t.insertBefore(layer, v ? v.nextSibling : t.firstChild);
    }
    const img = layer.firstChild;
    if (img.getAttribute('src') !== src) { delete layer.dataset.failed; img.src = src; }
    const cls = `tile-camoff ${co.src ? (co.kind === 'photo' ? 'is-photo' : 'is-custom') : 'is-logo'}`;
    if (layer.className !== cls) layer.className = cls;
    if (layer.dataset.failed === src) { layer.hidden = true; return false; }
    if (layer.hidden) layer.hidden = false;
    return true;
  }
  // ask the page for the pictures of everyone on screen not known yet (a person without one is asked again after a minute)
  function fetchCameraOff(force) {
    if (!cfg || !cfg.fetchCameraOff || camOffBusy) return;
    const now = Date.now();
    const want = [...new Set([...cfg.grid.querySelectorAll(':scope > .video-tile[data-uid]')].filter((t) => !t.dataset.empty).map((t) => t.dataset.uid))]
      .filter((u) => {
        const co = camOff.get(u);
        if (co && !(co.kind === 'none' && now - co.at > 60000)) return false;
        return force || !(now - (camOffTried.get(u) || 0) < 15000);
      }).slice(0, 100);
    if (!want.length) return;
    camOffBusy = true;
    want.forEach((u) => camOffTried.set(u, now));
    Promise.resolve().then(() => cfg.fetchCameraOff(want)).then((images) => {
      if (!images) return;
      const at = Date.now();
      for (const u of want) {
        const e = images[u];
        camOff.set(u, e && (e.kind === 'staff' || e.kind === 'photo') ? { kind: e.kind, src: typeof e.src === 'string' && e.src ? e.src : null, at } : { kind: 'none', src: null, at });
      }
      schedule();
    }, () => {}).finally(() => { camOffBusy = false; });
  }
  function setCameraOff(uid, entry) {
    uid = String(uid || '');
    if (!uid) return;
    if (entry) camOff.set(uid, { kind: entry.kind, src: entry.src || null, at: Date.now() }); else camOff.delete(uid);
    schedule();
  }
  function refreshCameraOff(uid) {
    uid = String(uid || '');
    camOff.delete(uid);
    camOffTried.delete(uid);
    setTimeout(() => fetchCameraOff(true), 300);
  }

  // ── Keep notification sounds out of the class ──
  // A sound played on this screen (lobby knock, raised hand, warning) would be picked up by this person's microphone and heard by
  // everyone: echo cancellation removes other people's voices, not the page's own sounds. While one plays, the microphone sends
  // silence (it stays unmuted; nobody sees a change) and comes back on by itself — unless the person muted it meanwhile.
  let duckTimer = null, ducked = null;
  function duckMic(ms) {
    const r = room(), L = LK();
    if (!r || !L || !r.localParticipant) return;
    const pub = r.localParticipant.getTrackPublication(L.Track.Source.Microphone);
    const t = pub && pub.track && pub.track.mediaStreamTrack;
    if (!t || t.readyState === 'ended' || pub.isMuted || (!t.enabled && ducked !== t)) return;
    t.enabled = false;
    ducked = t;
    clearTimeout(duckTimer);
    duckTimer = setTimeout(() => {
      if (ducked === t) { ducked = null; if (t.readyState !== 'ended' && (!cfg || !cfg.localMicOn || cfg.localMicOn())) t.enabled = true; }
    }, Math.max(300, ms || 1500));
  }

  // ── Raised hands and the chime ──
  let actx = null;
  function audioCtx() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume().catch(() => {});
    } catch (_) { /* no Web Audio */ }
    return actx;
  }
  // Sounds, generated so they need no sound files. hand: a soft rising three-note chime (~1 s) for the people teaching;
  // warn: an alert "ding-dong, ding-dong" (~1.3 s) for a student who received a warning.
  // Each note: [Hz, start (s), loudness]; harmonics: [multiple of the note, share of its loudness].
  const SOUNDS = {
    hand: { notes: [[784, 0, 0.32], [1175, 0.14, 0.28], [1568, 0.28, 0.18]], harmonics: [[1, 1], [2, 0.18]], decay: 4.2, len: 1.1 },
    warn: { notes: [[988, 0, 0.3], [740, 0.2, 0.3], [988, 0.55, 0.3], [740, 0.75, 0.3]], harmonics: [[1, 1], [2, 0.25], [3, 0.12]], decay: 5.5, len: 1.4 },
  };
  function soundSample(snd, t) {
    let v = 0;
    for (const [f, d, a] of snd.notes) {
      const x = t - d;
      if (x < 0) continue;
      const env = Math.min(1, x / 0.012) * Math.exp(-x * snd.decay);
      for (const [m, share] of snd.harmonics) v += a * share * env * Math.sin(2 * Math.PI * f * m * x);
    }
    return v;
  }
  // each sound also as a small WAV: a plain <audio> element still plays when Web Audio is held back
  const soundEls = {};
  function soundElement(kind) {
    if (soundEls[kind] !== undefined) return soundEls[kind];
    const snd = SOUNDS[kind];
    try {
      const rate = 22050, n = Math.round(rate * snd.len), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, soundSample(snd, i / rate))) * 32767, true);
      const el = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
      el.preload = 'auto';
      soundEls[kind] = el;
    } catch (_) { soundEls[kind] = null; }
    return soundEls[kind];
  }
  // the first tap / key press unlocks sound for later (browsers block sound until the user has interacted)
  let unlocked = false;
  function unlockAudio() {
    audioCtx();
    if (unlocked) return;
    unlocked = true;
    Object.keys(SOUNDS).forEach((kind) => {
      const el = soundElement(kind);
      if (!el) return;
      el.muted = true;
      const p = el.play();
      if (p && p.then) p.then(() => { el.pause(); el.currentTime = 0; el.muted = false; }, () => { el.muted = false; unlocked = false; });
      else el.muted = false;
    });
  }
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));
  function playViaElement(kind) {
    const el = soundElement(kind);
    if (!el) return;
    try { el.muted = false; el.volume = 1; el.currentTime = 0; const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* no sound possible */ }
  }
  function chime(kind) {
    kind = SOUNDS[kind] ? kind : 'hand';
    const snd = SOUNDS[kind];
    duckMic(snd.len * 1000 + 450);
    const c = audioCtx();
    if (!c) { playViaElement(kind); return; }
    const play = () => {
      const t0 = c.currentTime + 0.02;
      const out = c.createGain();
      out.gain.value = 0.9;
      out.connect(c.destination);
      snd.notes.forEach(([f, d, a]) => {
        snd.harmonics.forEach(([m, share]) => {
          const o = c.createOscillator(), g = c.createGain();
          o.type = 'sine';
          o.frequency.value = f * m;
          g.gain.setValueAtTime(0.0001, t0 + d);
          g.gain.exponentialRampToValueAtTime(a * share, t0 + d + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 1.0);
          o.connect(g).connect(out);
          o.start(t0 + d);
          o.stop(t0 + d + 1.05);
        });
      });
    };
    if (c.state === 'running') { play(); return; }
    // held back: try to resume, otherwise use the <audio> fallback
    let done = false;
    const fallback = setTimeout(() => { if (!done) { done = true; playViaElement(kind); } }, 250);
    c.resume().then(() => { if (!done && c.state === 'running') { done = true; clearTimeout(fallback); play(); } }, () => {});
  }
  function setHand(uid, raised) {
    uid = String(uid || '');
    if (!uid) return;
    const was = hands.has(uid);
    if (raised) { if (!was) hands.set(uid, performance.now()); } else hands.delete(uid);
    if (raised && !was && uid !== localUid() && cfg && cfg.chimeOnHand && cfg.chimeOnHand()) chime('hand');
    if (raised !== was && cfg && cfg.onHand) cfg.onHand(uid, !!raised);
    schedule();
  }

  function init(options) {
    cfg = options;
    if (!document.getElementById('acnhs-stage-css')) {
      const style = document.createElement('style');
      style.id = 'acnhs-stage-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    cfg.grid.classList.add('stage-abs');
    // tiles added / removed by the page: place them before they are painted
    new MutationObserver(() => apply()).observe(cfg.grid, { childList: true });
    if (window.ResizeObserver) new ResizeObserver(schedule).observe(cfg.grid);
    // scrolling the grid turns video on for tiles coming into view (and off for those leaving it)
    cfg.grid.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastUpkeep = 0; schedule(); } });
    // voice activity every 100 ms; the layout right away when the speaker changes, otherwise every 250 ms
    let lastApply = 0, lastDom = null;
    setInterval(() => {
      track();
      const n = Date.now();
      if (speaker !== lastDom || n - lastApply >= 250) { lastDom = speaker; lastApply = n; apply(); }
      if (n - lastUpkeep > 2000) { lastUpkeep = n; upkeep(); }
    }, 100);
  }

  // Host commands. send(): host page. listen(): every page; isHost(identity) must confirm the sender.
  function send(lkRoom, msg, destination) {
    const lp = lkRoom && lkRoom.localParticipant;
    if (!lp || typeof lp.sendText !== 'function') return Promise.resolve();
    const options = { topic: TOPIC };
    if (destination) options.destinationIdentities = [destination];
    return lp.sendText(JSON.stringify(msg), options).catch((e) => console.warn('[classroom] send failed', e));
  }
  function listen(lkRoom, handlers) {
    if (!lkRoom || typeof lkRoom.registerTextStreamHandler !== 'function') return;
    lkRoom.registerTextStreamHandler(TOPIC, async (reader, info) => {
      try {
        const msg = JSON.parse(await reader.readAll());
        const from = info ? String(info.identity) : '';
        if (!from) return;
        if (msg.type === 'hand') { setHand(from, !!msg.raised); return; }
        // someone changed their camera-off picture: fetch it again (from the server, so nobody can set another person's)
        if (msg.type === 'camoff') { refreshCameraOff(from); return; }
        // lowering a hand is accepted from any instructor / admin in the class (not only the session's creator)
        if (msg.type === 'lower') {
          const targets = Array.isArray(msg.targets) ? msg.targets.map(String) : [];
          targets.forEach((t) => setHand(t, false));
          if (targets.includes(localUid()) && handlers.onLowerMe) handlers.onLowerMe(msg);
          return;
        }
        if (!(await handlers.isHost(from))) return;
        const me = localUid();
        const forMe = msg.targets === 'all' ? from !== me : Array.isArray(msg.targets) && msg.targets.map(String).includes(me);
        if (msg.type === 'state') {
          setPinned(typeof msg.pin === 'string' && msg.pin ? msg.pin : null);
          if (handlers.onState) handlers.onState(msg);
        } else if (msg.type === 'mute') {
          if (forMe && handlers.onMuteMe) handlers.onMuteMe(msg);
        } else if (msg.type === 'warn') {
          if (forMe && handlers.onWarn) handlers.onWarn(msg);
        } else if (msg.type === 'remove') {
          if (forMe && handlers.onRemove) handlers.onRemove(msg);
        }
      } catch (e) { console.warn('[classroom] receive failed', e); }
    });
  }

  // ── Push-to-talk: while the mic is muted, holding Space unmutes it; letting go mutes it again. Ignored while typing
  // (inputs, text areas, editable text) and inside dialogs / menus. cancel(): someone teaching muted this person during a
  // press — the mic stays off until Space is pressed again.
  function pushToTalk(o) {
    let pressing = false;   // this Space press is a push-to-talk press
    let open = false;       // push-to-talk unmuted the mic
    let pill = null;
    const isSpace = (e) => e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar';
    const typingIn = (el) => !!el && el.nodeType === 1 && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
      || !!el.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], dialog, [contenteditable=""], [contenteditable="true"]'));
    function show(on) {
      if (on && !pill) {
        pill = document.createElement('div');
        pill.className = 'ptt-pill';
        pill.setAttribute('role', 'status');
        pill.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>Talking — release <kbd>Space</kbd> to mute';
        document.body.appendChild(pill);
      }
      if (pill) pill.hidden = !on;
    }
    function release() {
      if (!pressing) return;
      pressing = false;
      show(false);
      if (open) { open = false; if (o.micOn()) o.setMic(false); }
    }
    document.addEventListener('keydown', (e) => {
      if (!isSpace(e)) return;
      if (pressing) { e.preventDefault(); return; }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (typingIn(e.target) || typingIn(document.activeElement)) return;
      if (!o.available() || o.micOn()) return;   // only while in the class with the mic muted
      e.preventDefault();                          // no page scroll, no "click" on a focused button
      pressing = true;
      open = true;
      o.setMic(true);
      show(true);
    }, true);
    document.addEventListener('keyup', (e) => { if (isSpace(e) && pressing) { e.preventDefault(); release(); } }, true);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    return {
      cancel() { open = false; show(false); },
      active: () => pressing && open,
    };
  }

  // ── What this page shows as on must really be sent: publish a camera / microphone that is not published yet (camera
  // turned on after joining, a page restored after a refresh), send the current track when it was replaced (restarted
  // device, overlay), and keep LiveKit's mute state equal to the buttons. Pages call it after a change and every 3 s.
  let syncing = false;
  async function syncPublished(lkRoom, m) {
    const L = LK();
    if (syncing || !L || !lkRoom || lkRoom.state !== 'connected' || !lkRoom.localParticipant) return;
    syncing = true;
    try {
      const lp = lkRoom.localParticipant, S = L.Track.Source;
      for (const [source, track, on] of [[S.Camera, m.camera, !!m.cameraOn], [S.Microphone, m.mic, !!m.micOn]]) {
        if (!track || track.readyState === 'ended') continue;
        let pub = lp.getTrackPublication(source);
        if (!pub || !pub.track) {
          if (!on) continue;   // nothing to send yet
          track.enabled = true;
          await lp.publishTrack(track, { source });
          continue;
        }
        if (pub.track.mediaStreamTrack !== track && typeof pub.track.replaceTrack === 'function') await pub.track.replaceTrack(track, true);
        if (on && pub.isMuted) await pub.unmute();
        else if (!on && !pub.isMuted) await pub.mute();
        if (track.enabled !== on && !(source === S.Microphone && ducked === track)) track.enabled = on;
      }
    } catch (e) { console.warn('[media] could not sync what is sent', e && e.message); }
    finally { syncing = false; }
  }

  function setPinned(uid) { pinned = uid ? String(uid) : null; schedule(); }
  function setFramed(uid, on) {
    uid = String(uid || '');
    if (!uid || framed.has(uid) === !!on) return;
    if (on) framed.add(uid); else framed.delete(uid);
    schedule();
  }
  function setViewMode(mode) {
    viewMode = mode === 'grid' ? 'grid' : 'speaker';
    try { localStorage.setItem('acnhsViewMode', viewMode); } catch (_) { /* storage blocked */ }
    schedule();
  }

  window.ACNHSStage = {
    TOPIC, init, send, listen, setPinned, setFramed, setCameraOff, refreshCameraOff, pushToTalk, duckMic,
    isGone: (uid) => lostSince.has(String(uid)) && Date.now() - lostSince.get(String(uid)) > LOST_GONE, syncPublished, setViewMode, micState, setHand, chime,
    syncAudio, dropAudio, setSpeaker,
    hands: () => new Set(hands.keys()),
    pinned: () => pinned, viewMode: () => viewMode, dominant: () => currentDominant, refresh: schedule,
  };
})();
