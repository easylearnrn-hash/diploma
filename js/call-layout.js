// Classroom stage for the call pages (Videocall.html, videocall-student.html):
//  • active speaker: LiveKit's voice-activity detection (server-side audio levels, not "is the mic on"), with hysteresis so
//    coughs, background noise and two people talking at once do not make the layout jump
//  • speaker view: the dominant person large, everyone else in a strip (right side in landscape, bottom in portrait);
//    "grid" view keeps everyone the same size (a local preference)
//  • global pin: the host pins someone for the whole class; that person stays dominant regardless of who speaks
//  • crossed-out microphone badge on every tile whose microphone is muted, and a green ring while someone speaks
// Host commands travel over LiveKit (topic TOPIC); pages only act on them when LiveKit says the host sent them.
(function () {
  const TOPIC = 'acnhs-classroom';
  const MIN_TALK = 700;   // must talk this long (ms) before taking the stage
  const GRACE = 500;      // pauses between words shorter than this keep a turn going
  const QUIET = 1200;     // the current speaker keeps the stage until silent this long
  const DWELL = 1800;     // at least this long between two switches

  let cfg = null;
  let pinned = null;
  let speaker = null;
  let lastSwitch = 0;
  let currentDominant = null;
  let viewMode = 'speaker';
  try { viewMode = localStorage.getItem('acnhsViewMode') === 'grid' ? 'grid' : 'speaker'; } catch (_) { /* storage blocked */ }
  const talk = new Map(); // uid -> { since, last }

  const MIC_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
  const PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76V6h6v4.76l2 3.24H7z"/><path d="M8 2h8"/></svg>';

  const CSS = `
    .video-grid.stage-speaker { display: flex !important; flex-direction: row; align-items: stretch; align-content: normal; gap: 10px; overflow: hidden; }
    .stage-main { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center; container-type: size; }
    .stage-main > .video-tile { width: 100%; max-width: 100%; min-width: min(100%, 240px); aspect-ratio: 16 / 9; height: auto; flex: none; }
    @supports (width: 1cqw) { .stage-main > .video-tile { width: min(100cqw, 100cqh * 16 / 9); } }
    .stage-strip { flex: none; display: flex; flex-direction: column; gap: 8px; width: clamp(140px, 19%, 250px); min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; overscroll-behavior: contain; }
    .stage-strip:empty { display: none; }
    .stage-strip > .video-tile { width: 100%; aspect-ratio: 16 / 9; height: auto; flex: none; min-height: 0; }
    .stage-strip > .video-tile .tile-name { font-size: 11px; }
    .stage-strip > .video-tile .tile-role { display: none; }
    .stage-strip > .video-tile .video-avatar { font-size: 18px; }
    @media (orientation: portrait), (max-width: 640px) {
      .video-grid.stage-speaker { flex-direction: column; }
      /* portrait: the speaker uses the full width (no height to size against when the page scrolls) */
      .stage-main { container-type: normal; }
      .stage-main > .video-tile { width: 100%; }
      .stage-strip { flex-direction: row; width: auto; height: clamp(68px, 16vh, 128px); overflow-x: auto; overflow-y: hidden; }
      .stage-strip > .video-tile { height: 100%; width: auto; }
    }
    .video-tile.is-dominant { transition: box-shadow 0.25s ease; }
    .tile-mic { position: absolute; right: 8px; bottom: 8px; z-index: 6; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      background: rgba(220, 38, 38, 0.92); color: #fff; box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: none; }
    .tile-mic svg { width: 14px; height: 14px; }
    .tile-mic[hidden], .tile-pin[hidden] { display: none !important; }
    .stage-strip .tile-mic { width: 22px; height: 22px; right: 6px; bottom: 6px; }
    .stage-strip .tile-mic svg { width: 12px; height: 12px; }
    .tile-pin { position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 6; display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px 3px 8px;
      border-radius: 999px; background: rgba(4,14,28,0.85); border: 1px solid rgba(201,168,76,0.55); color: #f1e3bc; font: 600 11px Inter, system-ui, sans-serif; pointer-events: none; white-space: nowrap; }
    .tile-pin svg { width: 12px; height: 12px; }
    .stage-strip .tile-pin { display: none !important; }
  `;

  const has = (tiles, uid) => !!uid && tiles.some((t) => t.dataset.uid === uid);
  function room() { return cfg && cfg.getRoom ? cfg.getRoom() : null; }
  function localUid() { return String((cfg && cfg.localUid && cfg.localUid()) || ''); }
  function micSource() { return window.LivekitClient && window.LivekitClient.Track.Source.Microphone; }

  // true = on, false = muted, null = not in the call (no badge)
  function micState(uid) {
    const r = room();
    if (!r) return null;
    if (uid === localUid()) return cfg.localMicOn ? !!cfg.localMicOn() : null;
    const p = r.remoteParticipants && r.remoteParticipants.get(uid);
    if (!p) return null;
    const pub = p.getTrackPublication(micSource());
    return !!(pub && !pub.isMuted);
  }

  function track() {
    const r = room();
    const now = performance.now();
    if (!r) { talk.clear(); speaker = null; return; }
    const people = [...(r.remoteParticipants ? r.remoteParticipants.values() : [])];
    if (r.localParticipant) people.push(r.localParticipant);
    for (const p of people) {
      const uid = String(p.identity);
      const t = talk.get(uid) || { since: 0, last: 0 };
      if (p.isSpeaking && micState(uid) !== false) { if (!t.since) t.since = now; t.last = now; }
      else if (t.since && now - t.last > GRACE) t.since = 0;
      talk.set(uid, t);
    }
    // Only other people take the stage (like Google Meet, you do not see yourself big when you talk)
    let best = null, level = -1;
    for (const p of (r.remoteParticipants ? r.remoteParticipants.values() : [])) {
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

  function placeTiles(grid, tiles, dominantTile) {
    let main = grid.querySelector(':scope > .stage-main');
    let strip = grid.querySelector(':scope > .stage-strip');
    if (!dominantTile) {
      // back to a plain grid
      if (main || strip) {
        const order = [...tiles];
        order.forEach((t) => { if (t.parentElement !== grid) grid.appendChild(t); });
        main && main.remove(); strip && strip.remove();
        wake(order);
      }
      grid.classList.remove('stage-speaker');
      return;
    }
    const moved = [];
    if (!main) { main = document.createElement('div'); main.className = 'stage-main'; grid.appendChild(main); }
    if (!strip) { strip = document.createElement('div'); strip.className = 'stage-strip'; grid.appendChild(strip); }
    if (main.nextElementSibling !== strip) grid.appendChild(strip);
    for (const t of [...main.children]) if (t !== dominantTile) { strip.prepend(t); moved.push(t); }
    if (dominantTile.parentElement !== main) { main.appendChild(dominantTile); moved.push(dominantTile); }
    for (const t of tiles) if (t !== dominantTile && t.parentElement !== strip) { strip.appendChild(t); moved.push(t); }
    grid.classList.add('stage-speaker');
    wake(moved);
  }
  // Moving a tile in one go keeps its video playing; this only restarts one a browser paused anyway
  function wake(tiles) {
    tiles.forEach((t) => t.querySelectorAll('video').forEach((v) => { if (v.paused && v.srcObject) v.play().catch(() => {}); }));
  }

  function apply() {
    if (!cfg || !cfg.grid) return;
    const grid = cfg.grid;
    const tiles = [...grid.querySelectorAll('.video-tile')].filter((t) => t.dataset.uid && !t.dataset.empty);
    const me = localUid();
    let dom = has(tiles, pinned) ? pinned : null;
    if (!dom && viewMode === 'speaker') {
      const fallback = cfg.defaultDominant ? String(cfg.defaultDominant() || '') : '';
      dom = (has(tiles, speaker) && speaker !== me ? speaker : null)
        || (fallback && fallback !== me && has(tiles, fallback) ? fallback : null)
        || (tiles.find((t) => t.dataset.uid !== me) || {}).dataset?.uid || null;
    }
    if (tiles.length < 2) dom = null;
    currentDominant = dom;
    const domTile = dom ? tiles.find((t) => t.dataset.uid === dom) : null;
    placeTiles(grid, tiles, domTile);
    const now = performance.now();
    for (const t of tiles) {
      const uid = t.dataset.uid;
      t.classList.toggle('is-dominant', t === domTile);
      t.classList.toggle('is-pinned', uid === pinned);
      const mic = micState(uid);
      badge(t, 'tile-mic', MIC_OFF, mic === false, 'Microphone muted');
      badge(t, 'tile-pin', `${PIN}<span>Pinned for everyone</span>`, uid === pinned, '');
      const tk = talk.get(uid);
      t.classList.toggle('speaking', !!(tk && tk.last && now - tk.last < 350 && mic !== false));
    }
    // Lists (e.g. the host's participants list) mark people with data-mic-uid and style on data-mic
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

  function init(options) {
    cfg = options;
    if (!document.getElementById('acnhs-stage-css')) {
      const style = document.createElement('style');
      style.id = 'acnhs-stage-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    // the pages rebuild their tiles often: put them back into place right after
    new MutationObserver(schedule).observe(cfg.grid, { childList: true });
    setInterval(() => { track(); apply(); }, 200);
    window.addEventListener('orientationchange', schedule);
  }

  // Host commands. send(): from the host page. listen(): every page; isHost(identity) must confirm the sender.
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
        if (!info || !(await handlers.isHost(String(info.identity)))) return;
        if (msg.type === 'state') {
          setPinned(typeof msg.pin === 'string' && msg.pin ? msg.pin : null);
          if (handlers.onState) handlers.onState(msg);
        } else if (msg.type === 'mute') {
          const me = localUid();
          const forMe = msg.targets === 'all' ? String(info.identity) !== me : Array.isArray(msg.targets) && msg.targets.map(String).includes(me);
          if (forMe && handlers.onMuteMe) handlers.onMuteMe(msg);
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
    TOPIC, init, send, listen, setPinned, setViewMode, micState,
    pinned: () => pinned, viewMode: () => viewMode, dominant: () => currentDominant, refresh: schedule,
  };
})();
