// Classroom stage for the call pages (Videocall.html, videocall-student.html):
//  • active speaker for everyone, the meeting creator included: LiveKit's voice-activity detection (server-side, not
//    "is the mic on") with light hysteresis — a new voice takes the stage after ~0.3 s, but only once the current speaker
//    has paused, so short interjections and background noise do not make the layout jump
//  • layout: every tile is positioned absolutely (speaker view: one large tile + a strip; grid view: equal tiles) and
//    only its position/size changes, briefly animated. Tiles are never moved in the DOM, so videos keep playing (iOS
//    Safari pauses a video that is moved)
//  • global pin from the host overrides the active speaker on every screen
//  • badges: crossed-out mic, pinned, raised hand; placeholder initials only while no video frames arrive
//  • media upkeep: remote video stays muted (always allowed to autoplay on iOS / Android), sound plays through
//    separate audio elements (with a "Tap to turn on sound" button when the browser blocks it), paused videos are
//    restarted, failed subscriptions retried, the received quality follows the tile size
// Host commands (pin, mute, warn, remove) travel over LiveKit (topic TOPIC) and are obeyed only when LiveKit says the
// session host sent them; raised hands are accepted from anyone (LiveKit tells who raised it).
(function () {
  const TOPIC = 'acnhs-classroom';
  const MIN_TALK = 300;   // must talk this long (ms) before taking the stage
  const GRACE = 450;      // pauses between words shorter than this keep a turn going
  const QUIET = 800;      // the current speaker keeps the stage until silent this long
  const DWELL = 900;      // at least this long between two switches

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

  const MIC_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
  const PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 3.24H7z"/><path d="M8 2h8"/></svg>';

  const CSS = `
    .video-grid.stage-abs { position: relative !important; display: block !important; overflow: hidden !important; min-height: 180px; }
    .video-grid.stage-abs > .video-tile { position: absolute !important; margin: 0 !important; aspect-ratio: auto !important; transform: none !important;
      max-width: none !important; min-width: 0 !important; min-height: 0 !important; box-sizing: border-box;
      transition: left .14s ease-out, top .14s ease-out, width .14s ease-out, height .14s ease-out, box-shadow .15s ease, border-color .15s ease !important; }
    .video-grid.stage-abs > .video-tile.stage-new { transition: none !important; }
    .video-grid.stage-abs > .video-tile.stage-off { visibility: hidden !important; pointer-events: none; }
    .video-grid.stage-abs > .video-tile > video { transition: opacity .15s ease; }
    .stage-more { position: absolute; z-index: 5; display: flex; align-items: center; justify-content: center; border-radius: 12px; box-sizing: border-box;
      background: rgba(4,14,28,0.88); border: 1px solid rgba(255,255,255,0.1); color: #f1e3bc; font: 600 13px Inter, system-ui, sans-serif; pointer-events: none; }
    .stage-more[hidden] { display: none; }
    .video-tile.stage-small .tile-role { display: none; }
    .video-tile.stage-small .tile-name { font-size: 11px; }
    .video-tile.stage-small .video-avatar { font-size: 18px; }
    .video-tile.stage-small .tile-status { display: none; }
    @media (prefers-reduced-motion: reduce) { .video-grid.stage-abs > .video-tile { transition: none !important; } }
    .tile-mic { position: absolute; right: 8px; bottom: 8px; z-index: 6; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      background: rgba(220, 38, 38, 0.92); color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: none; }
    .tile-mic svg { width: 14px; height: 14px; }
    .tile-mic[hidden], .tile-pin[hidden], .tile-hand[hidden] { display: none !important; }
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
  const fit = (aw, ah) => { let w = Math.max(0, aw), h = w * 9 / 16; if (h > ah) { h = Math.max(0, ah); w = h * 16 / 9; } return { w, h }; };
  function gridRects(tiles, W, H, gap) {
    const out = new Map(), n = tiles.length;
    let best = null;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const s = fit((W - gap * (c - 1)) / c, (H - gap * (r - 1)) / r);
      if (!best || s.w > best.w + 0.5) best = { c, r, w: s.w, h: s.h };
    }
    const blockH = best.r * best.h + (best.r - 1) * gap;
    tiles.forEach((t, i) => {
      const row = Math.floor(i / best.c), col = i % best.c;
      const inRow = row === best.r - 1 ? n - best.c * (best.r - 1) : best.c;
      const rowW = inRow * best.w + (inRow - 1) * gap;
      out.set(t, { x: (W - rowW) / 2 + col * (best.w + gap), y: (H - blockH) / 2 + row * (best.h + gap), w: best.w, h: best.h });
    });
    return { out, more: null };
  }
  function speakerRects(tiles, dom, W, H, gap) {
    const out = new Map();
    const others = tiles.filter((t) => t !== dom);
    const m = others.length;
    let more = null;
    if (W >= H * 1.15) {
      // strip on the right
      const stripW = Math.max(120, Math.min(W * 0.2, 260));
      let th = Math.min(stripW * 9 / 16, (H - gap * (m - 1)) / m), show = m;
      if (th < 50) { th = 50; show = Math.max(1, Math.floor((H + gap) / (th + gap))); }
      const tw = th * 16 / 9;
      const slots = Math.min(show, m);
      const y0 = (H - (slots * th + (slots - 1) * gap)) / 2;
      const visible = show < m ? others.slice(0, show - 1) : others;
      visible.forEach((t, i) => out.set(t, { x: W - tw, y: y0 + i * (th + gap), w: tw, h: th }));
      if (show < m) more = { x: W - tw, y: y0 + (show - 1) * (th + gap), w: tw, h: th, n: m - (show - 1) };
      const main = fit(W - tw - gap, H);
      out.set(dom, { x: (W - tw - gap - main.w) / 2, y: (H - main.h) / 2, w: main.w, h: main.h });
    } else {
      // strip along the bottom
      let th = Math.max(58, Math.min(H * 0.18, 140)), tw = th * 16 / 9, show = m;
      if (m * tw + (m - 1) * gap > W) {
        tw = (W - gap * (m - 1)) / m; th = tw * 9 / 16;
        if (tw < 96) { tw = 96; th = tw * 9 / 16; show = Math.max(1, Math.floor((W + gap) / (tw + gap))); }
      }
      const slots = Math.min(show, m);
      const x0 = (W - (slots * tw + (slots - 1) * gap)) / 2;
      const visible = show < m ? others.slice(0, show - 1) : others;
      visible.forEach((t, i) => out.set(t, { x: x0 + i * (tw + gap), y: H - th, w: tw, h: th }));
      if (show < m) more = { x: x0 + (show - 1) * (tw + gap), y: H - th, w: tw, h: th, n: m - (show - 1) };
      // portrait phone: the speaker may be up to square (the picture is cropped at the sides) so it fills the screen
      const availH = H - th - gap;
      const main = fit(W, availH);
      if (H > W) { main.w = W; main.h = Math.min(availH, W); }
      out.set(dom, { x: (W - main.w) / 2, y: (availH - main.h) / 2, w: main.w, h: main.h });
    }
    return { out, more };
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

  function videoQuality(pub, w) {
    const VQ = LK() && LK().VideoQuality;
    if (!VQ || !pub || typeof pub.setVideoQuality !== 'function') return;
    const q = w >= 520 ? VQ.HIGH : w >= 250 ? VQ.MEDIUM : VQ.LOW;
    if (pub._acnhsQ === q) return;
    pub._acnhsQ = q;
    try { pub.setVideoQuality(q); } catch (_) { /* not subscribed yet */ }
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
        || (fallback && fallback !== me && has(people, fallback) ? fallback : null)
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
    const shown = tiles.filter((t) => getComputedStyle(t).display !== 'none');
    const { out, more } = W > 40 && H > 40 && shown.length
      ? (domTile ? speakerRects(shown, domTile, W, H, gap) : gridRects(shown, W, H, gap))
      : { out: new Map(), more: null };
    let chip = grid.querySelector(':scope > .stage-more');
    if (more) {
      if (!chip) { chip = document.createElement('div'); chip.className = 'stage-more'; grid.appendChild(chip); }
      chip.hidden = false;
      chip.textContent = `+${more.n} more`;
      Object.assign(chip.style, { left: Math.round(more.x + padL) + 'px', top: Math.round(more.y + padT) + 'px', width: Math.round(more.w) + 'px', height: Math.round(more.h) + 'px' });
    } else if (chip) chip.hidden = true;

    const r = room();
    const now = performance.now();
    for (const t of tiles) {
      const box = out.get(t);
      t.classList.toggle('stage-off', !box);
      if (box) { setBox(t, box, padL, padT); t.classList.toggle('stage-small', box.w < 250); }
      const uid = t.dataset.uid;
      if (!uid || t.dataset.empty) continue;
      t.classList.toggle('is-dominant', t === domTile);
      t.classList.toggle('is-pinned', uid === pinned);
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
      const av = t.querySelector(':scope > .video-avatar');
      if (av) { const d = live ? 'none' : ''; if (av.style.display !== d) av.style.display = d; }
      if (v) { const o = live ? '1' : '0'; if (v.style.opacity !== o) v.style.opacity = o; }
      // Received quality follows the tile size (small tiles do not need HD)
      const p = r && uid !== me && r.remoteParticipants && r.remoteParticipants.get(uid);
      if (p) for (const pub of p.trackPublications.values()) if (pub.kind === 'video') videoQuality(pub, box ? box.w : 0);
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
    // hands of people who have left
    for (const uid of [...hands.keys()]) if (uid !== localUid() && !(r.remoteParticipants && r.remoteParticipants.has(uid))) hands.delete(uid);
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
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => document.addEventListener(ev, audioCtx, { passive: true }));
  // a soft two-note chime (~0.5 s, quiet), generated so it needs no sound file
  function chime() {
    const c = audioCtx();
    if (!c) return;
    const t0 = c.currentTime + 0.02;
    [[880, 0], [1318.5, 0.13]].forEach(([f, d]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.07, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.42);
      o.connect(g).connect(c.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.45);
    });
  }
  function setHand(uid, raised) {
    uid = String(uid || '');
    if (!uid) return;
    const was = hands.has(uid);
    if (raised) { if (!was) hands.set(uid, Date.now()); } else hands.delete(uid);
    if (raised && !was && uid !== localUid() && cfg && cfg.chimeOnHand && cfg.chimeOnHand()) chime();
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
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastUpkeep = 0; schedule(); } });
    setInterval(() => {
      track();
      apply();
      const n = Date.now();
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

  function setPinned(uid) { pinned = uid ? String(uid) : null; schedule(); }
  function setViewMode(mode) {
    viewMode = mode === 'grid' ? 'grid' : 'speaker';
    try { localStorage.setItem('acnhsViewMode', viewMode); } catch (_) { /* storage blocked */ }
    schedule();
  }

  window.ACNHSStage = {
    TOPIC, init, send, listen, setPinned, setViewMode, micState, setHand, chime,
    syncAudio, dropAudio, setSpeaker,
    hands: () => new Set(hands.keys()),
    pinned: () => pinned, viewMode: () => viewMode, dominant: () => currentDominant, refresh: schedule,
  };
})();
