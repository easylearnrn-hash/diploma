/*
 * ACNHS demo classroom — the live class of the demonstration student (test@acnhs.am, js/demo-student.js).
 *
 * videocall-student.html (the student's view) and Videocall.html?demo=instructor (the instructor's view of the same class) load this
 * right after the LiveKit library; the sample data comes from js/demo-class-data.js. It does nothing unless the demo session is active.
 * When it is, the real classroom page runs unchanged against a simulated class:
 *  - LivekitClient is replaced by an in-browser stand-in: an instructor and ten students whose "cameras" are sample clips
 *    (assets/demo-class, Mixkit free licence), plus the visitor's own camera and microphone (never sent anywhere);
 *  - the class records (session, lobby, attendance, chat) and the token / camera-off functions are answered here, and the
 *    database's live updates are simulated, so nothing reaches the real database, LiveKit or other people;
 *  - a guided tour plays the classroom features (active speaker, raised hands, pin for everyone, mute badges, camera-off
 *    ID photos, name banners, chat, people leaving and joining) and a small "Demo" panel triggers any of them on demand,
 *    including the instructor's warning, "mute all" and removal.
 */
(function () {
  'use strict';
  if (typeof acnhsDemoActive !== 'function' || !acnhsDemoActive() || !window.ACNHS_DEMO) return;

  const ACCOUNT = window.ACNHS_DEMO.account;
  const C = window.ACNHS_DEMO.classroom;
  if (!C) return;
  // Two views of one class: the student's (videocall-student.html) and the instructor's (Videocall.html?demo=instructor)
  const HOST_PAGE = /\/videocall\.html$/i.test(location.pathname);
  if (HOST_PAGE && new URLSearchParams(location.search).get('demo') !== 'instructor') return;
  const ROLE = HOST_PAGE ? 'instructor' : 'student';
  const STUDENT_URL = `videocall-student.html?session=${C.code}`;
  const INSTRUCTOR_URL = `Videocall.html?session=${C.code}&demo=instructor`;
  const IDENTITY_KEYS = ['userId', 'userName', 'userRole', 'isAdmin', 'isLoggedIn'];
  if (ROLE === 'instructor') {
    // this tab signs in as the demo instructor (this tab only; the student identity is put back when leaving the page)
    try {
      if (!sessionStorage.getItem('demoStudentIdentity')) {
        const saved = {};
        IDENTITY_KEYS.forEach((k) => { saved[k] = sessionStorage.getItem(k); });
        sessionStorage.setItem('demoStudentIdentity', JSON.stringify(saved));
      }
      sessionStorage.setItem('userId', C.instructor.id);
      sessionStorage.setItem('userName', C.instructor.name);
      sessionStorage.setItem('userRole', 'Teacher');
      sessionStorage.setItem('isAdmin', 'false');
      sessionStorage.setItem('isLoggedIn', 'true');
      // the name banners the instructor gave three students (Set Overlay keeps them for the class)
      const key = `acnhsParticipantOverlays:${C.code}`;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, JSON.stringify({
          'demo-s01': { title: 'Ani Petrosyan', subtitle: 'Group leader · BSN 101', align: 'left', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
          'demo-s03': { title: 'Mariam Sargsyan', subtitle: 'Peer tutor', align: 'right', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
          'demo-s09': { title: 'Arman Poghosyan', subtitle: 'Class representative', align: 'right', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
        }));
      }
    } catch (_) { /* storage blocked */ }
    window.addEventListener('pagehide', () => {
      try {
        const saved = JSON.parse(sessionStorage.getItem('demoStudentIdentity') || 'null');
        if (saved) IDENTITY_KEYS.forEach((k) => { if (saved[k] == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, saved[k]); });
        sessionStorage.removeItem('demoStudentIdentity');
        const live = JSON.parse(localStorage.getItem('acnhs_session') || 'null');
        if (live && live.sessionCode === C.code) localStorage.removeItem('acnhs_session');
      } catch (_) { /* storage blocked */ }
    });
  } else {
    // The page reads the visitor's name from storage
    [sessionStorage, localStorage].forEach((st) => { try { st.setItem('userName', ACCOUNT.name); st.setItem('userRole', 'Student'); } catch (_) { /* storage blocked */ } });
  }
  // the id the page joins with (what it stores as userId), so the instructor's commands reach this visitor
  const ME = ROLE === 'instructor' ? C.instructor.id
    : (() => { try { return sessionStorage.getItem('userId') || localStorage.getItem('userId') || String(ACCOUNT.studentId); } catch (_) { return String(ACCOUNT.studentId); } })();
  // Opened from a folder (file://) the browser will not turn a video file into a camera feed (canvas / captureStream are blocked),
  // so there each clip plays directly inside its tile instead (FILE_MODE). On the website the clips are real video tracks.
  const FILE_MODE = location.protocol === 'file:';
  const FIRST = ACCOUNT.name.split(' ')[0];
  const CODE = C.code;
  const SESSION_ID = C.sessionId;
  const MEDIA = 'assets/demo-class/';
  const TOPIC = 'acnhs-classroom';
  const OVERLAY_TOPIC = 'acnhs-participant-overlays';

  // ── The class (all names fictional; js/demo-class-data.js) ──
  const INSTRUCTOR = Object.assign({}, C.instructor, { w: 1280, h: 720, mic: true, cam: true });
  const START = { 'demo-s04': { mic: true }, 'demo-s06': { cam: false }, 'demo-s09': { mic: true } };
  const STUDENTS = C.students.map((st) => Object.assign({}, st, { w: 640, h: 360, mic: false, cam: true }, START[st.id] || {}));
  // the demonstration student, as the instructor sees them: they knock in the lobby and join with the camera off (ID photo)
  const VISITOR = Object.assign({}, C.visitor, { w: 640, h: 360, mic: false, cam: false });
  const PEOPLE = ROLE === 'student' ? [INSTRUCTOR, ...STUDENTS] : [...STUDENTS, VISITOR];   // the others in the room
  const byId = (id) => PEOPLE.find((p) => p.id === id);
  // Name banners the instructor put on three students (as the host would with "Name banner / logo")
  const STUDENT_BANNERS = {
    'demo-s01': { title: 'Ani Petrosyan', subtitle: 'Group leader · BSN 101', align: 'left', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
    'demo-s03': { title: 'Mariam Sargsyan', subtitle: 'Peer tutor', align: 'right', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
    'demo-s09': { title: 'Arman Poghosyan', subtitle: 'Class representative', align: 'right', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 },
  };

  // ── Sample cameras: each clip is drawn onto a canvas whose stream is the participant's video track ──
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:4px;height:4px;overflow:hidden;opacity:0;pointer-events:none;';
  (document.body || document.documentElement).appendChild(holder);
  function makeMedia(p) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
    if (!FILE_MODE && p.video) { v.src = MEDIA + p.video; holder.appendChild(v); }
    const c = document.createElement('canvas');
    c.width = p.w; c.height = p.h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#081a33'; ctx.fillRect(0, 0, c.width, c.height);
    const track = c.captureStream(15).getVideoTracks()[0];
    p.media = { v, c, ctx, track, visible: true };
    if (!FILE_MODE && p.video) v.play().catch(() => {});
  }
  PEOPLE.forEach(makeMedia);
  // a muted video may only start after a tap on some phones
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) => document.addEventListener(ev, () => {
    if (!FILE_MODE) PEOPLE.forEach((p) => { if (p.video && p.media.v.paused && wantsFrames(p)) p.media.v.play().catch(() => {}); });
    document.querySelectorAll('video.demo-clip').forEach((v) => { if (v.paused && v.style.display !== 'none') v.play().catch(() => {}); });
  }, { passive: true }));

  const wantsFrames = (p) => p.present && p.cam && p.media.visible;
  function drawFrames() {
    if (FILE_MODE) {
      // a plain frame keeps each track "live" (the clip itself plays over it, see clipLayers)
      for (const p of PEOPLE) { p.media.ctx.fillStyle = '#081a33'; p.media.ctx.fillRect(0, 0, 2, 2); }
      return;
    }
    for (const p of PEOPLE) {
      const m = p.media;
      if (!p.video) continue;
      if (!wantsFrames(p)) { if (!m.v.paused) m.v.pause(); continue; }
      if (m.v.paused) m.v.play().catch(() => {});
      if (m.v.readyState < 2) continue;
      if (window.ACNHSOverlay) window.ACNHSOverlay.drawCover(m.ctx, m.v, m.c.width, m.c.height);
      else m.ctx.drawImage(m.v, 0, 0, m.c.width, m.c.height);
      // the instructor's own name banner and the ACNHS seal are part of her picture (like the host's overlay)
      if (p === INSTRUCTOR && window.ACNHSOverlay && sealImage.complete && sealImage.naturalWidth) {
        window.ACNHSOverlay.paint(m.ctx, m.c.width, m.c.height, { image: sealImage, title: p.banner.title, subtitle: p.banner.subtitle, align: 'right', scale: 9, x: 3, y: 5 });
      }
    }
  }
  const sealImage = new Image();
  sealImage.src = window.ACNHS_LOGO_DATA_URL || 'assets/acnhs-seal.png';
  setInterval(drawFrames, 66);

  // ── Instructor view: "your camera" is Dr. Grigoryan's video (the microphone stays the visitor's own) ──
  let ownCam = null;   // { v, c, ctx }: her clip drawn onto a canvas whose stream is the page's camera
  function instructorCameraTrack() {
    if (!ownCam) {
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
      if (!FILE_MODE) { v.src = MEDIA + INSTRUCTOR.video; holder.appendChild(v); v.play().catch(() => {}); }
      const c = document.createElement('canvas');
      c.width = 1280; c.height = 720;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#081a33'; ctx.fillRect(0, 0, c.width, c.height);
      ownCam = { v, c, ctx };
      setInterval(() => {
        if (FILE_MODE) { ctx.fillStyle = '#081a33'; ctx.fillRect(0, 0, 2, 2); return; }   // the clip plays over the tile instead (clipLayers)
        if (v.paused) v.play().catch(() => {});
        if (v.readyState >= 2) { if (window.ACNHSOverlay) window.ACNHSOverlay.drawCover(ctx, v, c.width, c.height); else ctx.drawImage(v, 0, 0, c.width, c.height); }
      }, 66);
    }
    return ownCam.c.captureStream(15).getVideoTracks()[0];
  }
  if (ROLE === 'instructor' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const realGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const c = constraints || {};
      const out = new MediaStream();
      if (c.audio) {
        try { (await realGetUserMedia({ audio: c.audio })).getAudioTracks().forEach((t) => out.addTrack(t)); }
        catch (e) { if (!c.video) throw e; }   // no microphone: her video still works
      }
      if (c.video) out.addTrack(instructorCameraTrack());
      return out;
    };
    // her picture is shown as everyone sees it, not mirrored like a webcam preview
    const st = document.createElement('style');
    st.textContent = '#localVideoTile > video { transform: none !important; }';
    (document.head || document.documentElement).appendChild(st);
    // Her overlay (name banner, subject, ACNHS seal) is on from the start, as if she had set it with "Set Overlay".
    // On the website it is drawn into her picture by the page's own overlay; opened from a folder the browser will not
    // redraw a picture, so there the same banner is laid over her tile instead (and follows Set Overlay changes).
    const hostState = () => (typeof state !== 'undefined' ? state : null);   // the page's own state (Videocall.html)
    const ov = window.ACNHSOverlay;
    if (FILE_MODE && ov && typeof ov.apply === 'function') {
      const apply = ov.apply.bind(ov);
      ov.apply = (map) => {
        const st = hostState(), on = st && typeof overlayActive === 'function' && overlayActive();
        const mine = on ? { [INSTRUCTOR.id]: { title: st.overlayTitle, subtitle: st.overlaySubtitle, align: st.overlayTitleAlign,
          logo: st.overlayImage ? 'acnhs-seal' : null, scale: st.overlayScale, x: st.overlayX, y: st.overlayY } } : {};
        return apply(Object.assign({}, map || {}, mine));
      };
    }
    let overlayStarted = false;
    const startOverlay = setInterval(async () => {
      const st = hostState();
      if (overlayStarted || !st || !st.rawVideoStream || !st.livekitRoom || typeof applyOverlayState !== 'function') return;
      overlayStarted = true;
      clearInterval(startOverlay);
      try {
        if (typeof loadSavedOverlays === 'function') await loadSavedOverlays();
        const seal = typeof overlayLogoById === 'function' ? overlayLogoById('acnhs-seal') : null;
        st.selectedOverlayId = seal ? 'acnhs-seal' : null;
        st.overlayImage = seal ? seal.imageObj : null;
        st.overlayTitle = INSTRUCTOR.banner.title;
        st.overlaySubtitle = INSTRUCTOR.banner.subtitle;
        st.overlayTitleAlign = 'right';
        st.overlayScale = 9; st.overlayX = 3; st.overlayY = 5;
        st._overlayRemembered = { title: st.overlayTitle, subtitle: st.overlaySubtitle, selectedId: st.selectedOverlayId, overlayX: st.overlayX };
        try { activePresetId = 'demo-preset-1'; } catch (_) { /* not on this page */ }
        await applyOverlayState();
      } catch (e) { console.warn('[demo class] overlay', e); }
    }, 400);
    setTimeout(() => clearInterval(startOverlay), 60000);
  }

  // FILE_MODE: the clip plays in a video element laid over the tile's own (blank) video, shown only while the camera is on
  function clipLayers() {
    if (!FILE_MODE) return;
    document.querySelectorAll('.video-tile[data-uid]').forEach((tile) => {
      const own = ROLE === 'instructor' && tile.dataset.uid === ME;
      const p = own ? INSTRUCTOR : byId(tile.dataset.uid);
      if (!p || !p.video) return;
      const base = tile.querySelector(':scope > video:not(.demo-clip)');
      let clip = tile.querySelector(':scope > video.demo-clip');
      const show = !!(base && getComputedStyle(base).display !== 'none' && base.style.display !== 'none'
        && (own ? !!(base.srcObject && base.srcObject.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')) : (p.present && p.cam && p.media.visible)));
      if (!clip) {
        if (!show) return;
        clip = document.createElement('video');
        clip.className = 'demo-clip';
        clip.muted = true; clip.loop = true; clip.playsInline = true; clip.autoplay = true;
        clip.setAttribute('playsinline', ''); clip.setAttribute('muted', ''); clip.setAttribute('aria-hidden', 'true');
        clip.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:inherit;background:#081a33;';
        clip.src = MEDIA + p.video;
        tile.insertBefore(clip, base.nextSibling);
      }
      clip.style.objectFit = base ? getComputedStyle(base).objectFit : 'cover';
      clip.style.display = show ? '' : 'none';
      if (show && clip.paused) clip.play().catch(() => {});
      if (!show && !clip.paused) clip.pause();
    });
  }
  setInterval(clipLayers, 250);

  // A red frame around a student whose camera is off (like the green frame of whoever is speaking; speaking wins)
  const camOffStyle = document.createElement('style');
  camOffStyle.textContent = `
    .video-tile.demo-cam-off:not(.speaking) { box-shadow: 0 0 0 3px #ef4444, 0 0 22px rgba(239, 68, 68, 0.35) !important; border-color: #ef4444 !important; }
    .video-tile.demo-cam-off.stage-small:not(.speaking) { box-shadow: 0 0 0 2px #ef4444, 0 0 14px rgba(239, 68, 68, 0.3) !important; }`;
  (document.head || document.documentElement).appendChild(camOffStyle);
  const shown = (el) => !!el && !el.hidden && el.style.display !== 'none' && getComputedStyle(el).display !== 'none';
  function camOffFrames() {
    document.querySelectorAll('.video-tile[data-uid]').forEach((tile) => {
      const uid = tile.dataset.uid;
      const student = uid !== INSTRUCTOR.id && !(ROLE === 'instructor' && uid === ME);
      const off = student && !tile.dataset.empty
        && (shown(tile.querySelector(':scope > .tile-camoff')) || shown(tile.querySelector(':scope > .video-avatar')));
      tile.classList.toggle('demo-cam-off', off);
    });
  }
  setInterval(camOffFrames, 250);

  // ── LiveKit stand-in ──
  const Source = { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share', ScreenShareAudio: 'screen_share_audio', Unknown: 'unknown' };
  const RoomEvent = {
    Connected: 'connected', Reconnecting: 'reconnecting', Reconnected: 'reconnected', Disconnected: 'disconnected',
    ParticipantConnected: 'participantConnected', ParticipantDisconnected: 'participantDisconnected',
    TrackSubscribed: 'trackSubscribed', TrackUnsubscribed: 'trackUnsubscribed', TrackMuted: 'trackMuted', TrackUnmuted: 'trackUnmuted',
    LocalTrackPublished: 'localTrackPublished', LocalTrackUnpublished: 'localTrackUnpublished', ActiveSpeakersChanged: 'activeSpeakersChanged',
    AudioPlaybackStatusChanged: 'audioPlaybackChanged', ConnectionQualityChanged: 'connectionQualityChanged',
  };
  const DisconnectReason = { UNKNOWN_REASON: 0, CLIENT_INITIATED: 1, DUPLICATE_IDENTITY: 2, SERVER_SHUTDOWN: 3, PARTICIPANT_REMOVED: 4, ROOM_DELETED: 5 };
  const VideoQuality = { LOW: 0, MEDIUM: 1, HIGH: 2, OFF: 3 };
  let sidN = 0;
  const sid = (p) => `${p}_${++sidN}`;

  class Emitter {
    constructor() { this._h = new Map(); }
    on(e, f) { if (!this._h.has(e)) this._h.set(e, []); this._h.get(e).push(f); return this; }
    off(e, f) { const l = this._h.get(e); if (l) this._h.set(e, l.filter((x) => x !== f)); return this; }
    emit(e, ...a) { (this._h.get(e) || []).slice().forEach((f) => { try { f(...a); } catch (err) { console.warn('[demo class]', err); } }); }
  }
  class FakeTrack {
    constructor(kind, source, mst) { this.kind = kind; this.source = source; this.mediaStreamTrack = mst; this.sid = sid('TR'); this._els = []; }
    attach() {
      const el = document.createElement(this.kind === 'audio' ? 'audio' : 'video');
      el.autoplay = true; el.playsInline = true;
      if (this.mediaStreamTrack) el.srcObject = new MediaStream([this.mediaStreamTrack]);
      this._els.push(el);
      return el;
    }
    detach() { const e = this._els; this._els = []; return e; }
    replaceTrack(t) { this.mediaStreamTrack = t; if (this.kind === 'audio') listenToMic(t); return Promise.resolve(); }
    stop() {}
  }
  function getPub(src) { for (const pub of this.trackPublications.values()) if (pub.source === src) return pub; return undefined; }

  function remoteParticipant(p) {
    const rp = { identity: p.id, name: p.name, sid: sid('PA'), isLocal: false, isSpeaking: false, audioLevel: 0, connectionQuality: 'excellent',
      metadata: '', attributes: {}, permissions: {}, trackPublications: new Map(), getTrackPublication: getPub };
    const cam = { trackSid: sid('TR'), kind: 'video', source: Source.Camera, isMuted: !p.cam, isSubscribed: true, isDesired: true, isEnabled: true,
      track: new FakeTrack('video', Source.Camera, p.media.track),
      setSubscribed() {}, setVideoQuality() {},
      setEnabled(on) { p.media.visible = !!on; this.isEnabled = !!on; } };
    const mic = { trackSid: sid('TR'), kind: 'audio', source: Source.Microphone, isMuted: !p.mic, isSubscribed: true, isDesired: true, track: null,
      setSubscribed() {}, setEnabled() {} };
    rp.trackPublications.set(cam.trackSid, cam);
    rp.trackPublications.set(mic.trackSid, mic);
    p.rp = rp; p.camPub = cam; p.micPub = mic;
    return rp;
  }

  // The visitor's own microphone: speaking (for the active speaker) is measured here, as LiveKit would
  let micMeter = null;
  function listenToMic(track) {
    try {
      if (micMeter) { micMeter.src.disconnect(); micMeter = null; }
      if (!track || track.kind !== 'audio') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = listenToMic.ctx || (listenToMic.ctx = new AC());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(new MediaStream([track]));
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      micMeter = { src, an, buf: new Uint8Array(an.fftSize), track, last: 0 };
    } catch (_) { micMeter = null; }
  }
  setInterval(() => {
    const lp = room && room.localParticipant;
    if (!lp) return;
    let level = 0;
    if (micMeter && micMeter.track.enabled && micMeter.track.readyState === 'live') {
      micMeter.an.getByteTimeDomainData(micMeter.buf);
      let sum = 0;
      for (let i = 0; i < micMeter.buf.length; i++) { const x = (micMeter.buf[i] - 128) / 128; sum += x * x; }
      level = Math.sqrt(sum / micMeter.buf.length);
    }
    const now = performance.now();
    if (level > 0.03) micMeter.last = now;
    lp.isSpeaking = !!(micMeter && now - micMeter.last < 350);
    lp.audioLevel = Math.min(1, level * 5);
  }, 100);

  class LocalParticipant {
    constructor(r) { this.room = r; this.identity = ME; this.name = ROLE === 'instructor' ? INSTRUCTOR.name : ACCOUNT.name; this.sid = sid('PA'); this.isLocal = true; this.isSpeaking = false; this.audioLevel = 0; this.trackPublications = new Map(); this.getTrackPublication = getPub; }
    publishTrack(track, opts) {
      const source = (opts && opts.source) || (track.kind === 'audio' ? Source.Microphone : Source.Camera);
      const lp = this, r = this.room;
      const pub = { trackSid: sid('TR'), kind: track.kind, source, isMuted: false, track: new FakeTrack(track.kind, source, track),
        mute() { this.isMuted = true; r.emit(RoomEvent.TrackMuted, this, lp); return Promise.resolve(); },
        unmute() { this.isMuted = false; r.emit(RoomEvent.TrackUnmuted, this, lp); return Promise.resolve(); } };
      this.trackPublications.set(pub.trackSid, pub);
      if (source === Source.Microphone) listenToMic(track);
      r.emit(RoomEvent.LocalTrackPublished, pub, lp);
      return Promise.resolve(pub);
    }
    unpublishTrack(track) {
      for (const [k, pub] of this.trackPublications) {
        if (pub.track && (pub.track.mediaStreamTrack === track || pub.track === track)) { this.trackPublications.delete(k); this.room.emit(RoomEvent.LocalTrackUnpublished, pub, this); return Promise.resolve(pub); }
      }
      return Promise.resolve(undefined);
    }
    sendText(text, options) { setTimeout(() => sim.fromVisitor((options && options.topic) || '', text), 0); return Promise.resolve({ id: sid('TX') }); }
    setMicrophoneEnabled() { return Promise.resolve(); }
    setCameraEnabled() { return Promise.resolve(); }
  }

  let room = null;
  class Room extends Emitter {
    constructor() {
      super();
      room = this;
      this.state = 'disconnected';
      this.name = CODE;
      this.remoteParticipants = new Map();
      this.localParticipant = new LocalParticipant(this);
      this.canPlaybackAudio = true;
      this._text = new Map();
    }
    connect() {
      return new Promise((resolve) => setTimeout(() => {
        this.state = 'connected';
        PEOPLE.filter((p) => p.present).forEach((p) => this.remoteParticipants.set(p.id, remoteParticipant(p)));
        resolve();
        this.emit(RoomEvent.Connected);
        setTimeout(() => {
          this.remoteParticipants.forEach((rp) => { const p = byId(rp.identity); this.emit(RoomEvent.TrackSubscribed, p.camPub.track, p.camPub, rp); });
          sim.start();
        }, 120);
      }, 700));
    }
    disconnect() {
      if (this.state === 'disconnected') return Promise.resolve();
      this.state = 'disconnected';
      sim.stop();
      this.emit(RoomEvent.Disconnected, this._reason || DisconnectReason.CLIENT_INITIATED);
      return Promise.resolve();
    }
    startAudio() { return Promise.resolve(); }
    registerTextStreamHandler(topic, fn) { this._text.set(topic, fn); }
    unregisterTextStreamHandler(topic) { this._text.delete(topic); }
    _deliver(topic, from, msg) {
      const fn = this._text.get(topic);
      if (!fn) return;
      const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
      fn({ readAll: () => Promise.resolve(text) }, { identity: from, topic });
    }
  }
  window.LivekitClient = Object.assign({}, window.LivekitClient || {}, {
    Room, RoomEvent, DisconnectReason, VideoQuality, Track: { Source, Kind: { Audio: 'audio', Video: 'video' } }, ConnectionState: { Connected: 'connected', Disconnected: 'disconnected' },
  });

  // ── The class records (js/demo-class-data.js; js/demo-student.js serves the queries) ──
  const T = window.ACNHS_DEMO.tables;
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const chatRow = (p, message, min) => ({ id: sid('CH'), session_id: SESSION_ID, session_code: CODE, user_id: p.id, user_name: p.name, user_role: p.role, message, sent_at: ago(min) });
  PEOPLE.forEach((p) => { p.present = p !== VISITOR; });

  // ── Simulated live updates (the page subscribes to database changes and a broadcast channel) ──
  const channels = new Set();
  class FakeChannel {
    constructor(name) { this.topic = name; this.state = 'closed'; this._h = []; }
    on(type, filter, cb) { this._h.push({ type, filter: filter || {}, cb }); return this; }
    subscribe(cb) { this.state = 'joined'; channels.add(this); setTimeout(() => { try { cb && cb('SUBSCRIBED'); } catch (_) { /* page */ } }, 0); return this; }
    send(payload) { if (payload && payload.type === 'broadcast') setTimeout(() => sim.fromVisitorBroadcast(payload.event, payload.payload), 0); return Promise.resolve('ok'); }
    unsubscribe() { this.state = 'closed'; channels.delete(this); return Promise.resolve('ok'); }
  }
  function broadcast(event, payload) {
    channels.forEach((ch) => ch._h.forEach((h) => {
      if (h.type !== 'broadcast' || (h.filter.event && h.filter.event !== event)) return;
      try { h.cb({ type: 'broadcast', event, payload }); } catch (e) { console.warn('[demo class]', e); }
    }));
  }
  function dbChange(table, eventType, row) {
    channels.forEach((ch) => ch._h.forEach((h) => {
      if (h.type !== 'postgres_changes' || h.filter.table !== table) return;
      if (h.filter.event && h.filter.event !== '*' && h.filter.event !== eventType) return;
      try { h.cb({ eventType, new: row, old: {}, table }); } catch (e) { console.warn('[demo class]', e); }
    }));
  }
  const client = typeof initSupabase === 'function' ? initSupabase() : null;
  if (client) {
    client.channel = (name) => new FakeChannel(name);
    client.removeChannel = (ch) => (ch && ch.unsubscribe ? ch.unsubscribe() : Promise.resolve('ok'));
    client.removeAllChannels = () => { channels.forEach((c) => c.unsubscribe()); return Promise.resolve([]); };
    client.getChannels = () => [...channels];
  }

  // ── Requests: class tables and the video-token function ──
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const parse = (init) => { try { return init && typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch (_) { return null; } };
  const baseHandle = window.ACNHS_DEMO.handle;
  window.ACNHS_DEMO.handle = function (input, init) {
    let u;
    try { u = new URL(typeof input === 'string' ? input : input.url); } catch (_) { return baseHandle(input, init); }
    const method = String((init && init.method) || 'GET').toUpperCase();
    if (u.pathname === '/functions/v1/generate-livekit-token') {
      const body = parse(init) || {};
      if (body.action === 'cameraOff') return cameraOffPictures(body.identities);
      if (body.action === 'remove') {
        const p = byId(String(body.identity || ''));
        if (!p || ROLE !== 'instructor') return Promise.resolve(json({ error: 'Not available in the demo class.' }, 403));
        sim.removed(p, body.block === true);
        return Promise.resolve(json({ ok: true, disconnected: true, blocked: body.block === true }));
      }
      return Promise.resolve(json({ token: 'demo-token', identity: ME }));
    }
    const table = u.pathname.indexOf('/rest/v1/') === 0 ? decodeURIComponent(u.pathname.slice(9).split('/')[0]) : '';
    if (/^video_call_/.test(table) && method !== 'GET' && method !== 'HEAD') return Promise.resolve(write(table, method, u, init));
    return baseHandle(input, init);
  };
  function write(table, method, u, init) {
    let body = parse(init);
    const rows = Array.isArray(body) ? body : body ? [body] : [];
    const wantsObject = /vnd\.pgrst\.object/.test((init && init.headers && new Headers(init.headers).get('Accept')) || '');
    const out = [];
    if (method === 'POST') {
      rows.forEach((r) => {
        const row = Object.assign({ id: sid('ROW') }, r);
        out.push(row);
        if (table === 'video_call_lobby') {
          T.video_call_lobby.push(row);
          // the instructor admits the visitor after a moment
          if (ROLE === 'student') setTimeout(() => { row.status = 'admitted'; row.decided_at = new Date().toISOString(); }, 2200);
        } else if (table === 'video_call_chat') {
          T.video_call_chat.push(row);
          sim.visitorChat(row.message);
        } else if (table === 'video_call_participants') {
          T.video_call_participants = T.video_call_participants.filter((x) => !(x.session_id === row.session_id && x.participant_user_id === row.participant_user_id));
          T.video_call_participants.push(row);
        } else if (table === 'video_call_activity_log') {
          T.video_call_activity_log.push(row);
        }
      });
    } else if (method === 'PATCH' && table === 'video_call_participants') {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      T.video_call_participants.forEach((r) => { if (r.id === id) Object.assign(r, rows[0] || {}); });
    } else if (method === 'PATCH' && table === 'video_call_lobby') {
      // the instructor admitted / denied someone waiting
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      T.video_call_lobby.forEach((r) => {
        if (String(r.id) !== id) return;
        Object.assign(r, rows[0] || {});
        sim.lobbyDecision(r);
      });
    }
    if (!/return=representation/.test((init && init.headers && new Headers(init.headers).get('Prefer')) || '')) return new Response(null, { status: method === 'POST' ? 201 : 204 });
    return json(wantsObject ? (out[0] || {}) : out, method === 'POST' ? 201 : 200);
  }
  async function cameraOffPictures(ids) {
    const images = {};
    for (const id of (Array.isArray(ids) ? ids : []).map(String)) {
      if (id === INSTRUCTOR.id) images[id] = { kind: 'staff', src: null };
      else if (id === ME) images[id] = { kind: 'photo', src: VISITOR.photo };
      else {
        const p = byId(id);
        if (!p) continue;
        images[id] = p.photo ? { kind: 'photo', src: p.photo } : { kind: 'none', src: null };
      }
    }
    return json({ images });
  }

  // ── What happens in the class ──
  const later = (ms, fn) => { const t = setTimeout(() => { sim.timers.delete(t); fn(); }, ms); sim.timers.add(t); return t; };
  const rand = (a, b) => a + Math.random() * (b - a);
  const sim = {
    running: false, timers: new Set(), talking: new Map(), tour: true, handUp: new Set(), instructorQuiet: 0, pinned: null, tourStep: 0,

    start() {
      if (this.running) return;
      this.running = true;
      setInterval(() => this.levels(), 120);
      if (ROLE === 'instructor') {
        later(2500, () => this.say(S(1), 'Good morning, Dr. Grigoryan! 👋'));
        later(3000, () => caption('You are the instructor of this class. Ten students are in it; “Chat & People” holds the participant list, attendance, the lobby and the class code.'));
        later(8000, () => this.tourNext());
        return;
      }
      // as a host page does when someone joins: banners on participants, the framed picture, the pin state
      later(1200, () => {
        const overlays = Object.assign({}, STUDENT_BANNERS);
        if (FILE_MODE) overlays[INSTRUCTOR.id] = { title: INSTRUCTOR.banner.title, subtitle: INSTRUCTOR.banner.subtitle, align: 'right', logo: 'acnhs-seal', scale: 9, x: 3, y: 5 };
        room._deliver(OVERLAY_TOPIC, INSTRUCTOR.id, { overlays, framed: true });
        room._deliver(TOPIC, INSTRUCTOR.id, { type: 'state', pin: null });
      });
      this.instructorLoop();
      later(2500, () => this.say(INSTRUCTOR, `Welcome, ${FIRST}! Glad you could join us.`));
      later(4000, () => caption('You are in the live class. The instructor is the main video; whoever speaks takes the stage for everyone.'));
      later(9000, () => this.tourNext());
    },
    stop() { this.running = false; this.timers.forEach(clearTimeout); this.timers.clear(); },

    // speaking: short natural pauses keep a turn going; the active-speaker logic needs ~0.3 s of speech to switch
    speak(p, ms, done) {
      if (!this.running || !p.present) return;
      const end = performance.now() + ms;
      const burst = () => {
        if (!this.running || !p.rp || performance.now() >= end || !p.mic) { this.talking.delete(p.id); if (p.rp) p.rp.isSpeaking = false; if (done) done(); return; }
        this.talking.set(p.id, true);
        p.rp.isSpeaking = true;
        later(rand(700, 1600), () => { if (!p.rp) return; p.rp.isSpeaking = false; later(rand(120, 320), burst); });
      };
      burst();
    },
    levels() { PEOPLE.forEach((p) => { if (p.rp) p.rp.audioLevel = p.rp.isSpeaking ? rand(0.25, 0.85) : 0; }); },
    instructorLoop() {
      const loop = () => {
        if (!this.running) return;
        if (performance.now() < this.instructorQuiet || this.talking.size) { later(800, loop); return; }
        this.speak(INSTRUCTOR, rand(4000, 9000), () => later(rand(1200, 3200), loop));
      };
      loop();
    },
    quietInstructor(ms) { this.instructorQuiet = performance.now() + ms; INSTRUCTOR.rp && (INSTRUCTOR.rp.isSpeaking = false); this.talking.delete(INSTRUCTOR.id); },

    setMic(p, on) {
      if (!p.micPub || p.mic === on) return;
      p.mic = on; p.micPub.isMuted = !on;
      room.emit(on ? RoomEvent.TrackUnmuted : RoomEvent.TrackMuted, p.micPub, p.rp);
    },
    setCam(p, on) {
      if (!p.camPub || p.cam === on) return;
      p.cam = on; p.camPub.isMuted = !on;
      room.emit(on ? RoomEvent.TrackUnmuted : RoomEvent.TrackMuted, p.camPub, p.rp);
    },
    raiseHand(p) {
      if (!p.present) return;
      this.handUp.add(p.id);
      room._deliver(TOPIC, p.id, { type: 'hand', raised: true });
      // the instructor's view: a student lowers their own hand if nobody calls on them for a while
      if (ROLE === 'instructor') later(45000, () => { if (this.handUp.has(p.id) && p.present) { this.handUp.delete(p.id); room._deliver(TOPIC, p.id, { type: 'hand', raised: false }); } });
    },
    lowerHand(p) { this.handUp.delete(p.id); room._deliver(TOPIC, INSTRUCTOR.id, { type: 'lower', targets: [p.id] }); },
    pin(id) { this.pinned = id; room._deliver(TOPIC, INSTRUCTOR.id, { type: 'state', pin: id }); },
    leave(p) {
      if (!p.present || !p.rp) return;
      const rp = p.rp;
      p.present = false;
      this.talking.delete(p.id); rp.isSpeaking = false; this.handUp.delete(p.id);
      if (this.pinned === p.id) this.pin(null);
      room.remoteParticipants.delete(p.id);
      room.emit(RoomEvent.TrackUnsubscribed, p.camPub.track, p.camPub, rp);
      room.emit(RoomEvent.ParticipantDisconnected, rp);
      T.video_call_participants.forEach((r) => { if (r.session_id === SESSION_ID && r.participant_user_id === p.id && r.is_present) { r.is_present = false; r.left_at = new Date().toISOString(); } });
      dbChange('video_call_participants', 'UPDATE', {});
    },
    join(p) {
      if (p.present || !room || room.state !== 'connected') return;
      p.present = true;
      const rp = remoteParticipant(p);
      room.remoteParticipants.set(p.id, rp);
      room.emit(RoomEvent.ParticipantConnected, rp);
      later(150, () => room.emit(RoomEvent.TrackSubscribed, p.camPub.track, p.camPub, rp));
      const row = T.video_call_participants.find((r) => r.session_id === SESSION_ID && r.participant_user_id === p.id);
      if (row) Object.assign(row, { is_present: true, left_at: null, joined_at: new Date().toISOString() });
      else T.video_call_participants.push({ id: sid('ATT'), session_id: SESSION_ID, participant_user_id: p.id, participant_name: p.name, participant_role: p.role,
        participant_email: p.email || '', joined_at: new Date().toISOString(), left_at: null, is_present: true });
      dbChange('video_call_participants', 'UPDATE', {});
    },
    // the instructor's view: someone asks to join from the lobby
    knock(p) {
      if (p.present || T.video_call_lobby.some((r) => r.user_id === p.id && r.status === 'waiting')) return false;
      const row = { id: sid('LOBBY'), session_id: SESSION_ID, session_code: CODE, user_id: p.id, user_name: p.name, user_role: 'Student',
        user_email: p.email || '', status: 'waiting', requested_at: new Date().toISOString() };
      T.video_call_lobby.push(row);
      dbChange('video_call_lobby', 'INSERT', row);
      return true;
    },
    lobbyDecision(r) {
      const p = byId(r.user_id);
      if (!p) return;
      if (r.status === 'admitted') {
        caption(`You admitted ${p.name}. They join in a moment.`);
        later(2000, () => { this.join(p); if (p === VISITOR) later(2500, () => this.say(p, 'Thank you, Dr. Grigoryan — sorry I am late!')); });
      } else if (r.status === 'denied') caption(`You declined ${p.name}'s request. They see that the instructor declined it.`);
    },
    removed(p, block) {
      this.leave(p);
      caption(`${p.name} was removed from the class${block ? ' and needs your approval to come back' : ''}. Their tile and list entry are gone for everyone.`);
    },
    say(p, message) {
      if (!this.running) return;
      const row = chatRow(p, message, 0);
      T.video_call_chat.push(row);
      // the student page follows the chat table; the instructor's page follows the class channel
      if (ROLE === 'instructor') broadcast('chat-message', { userId: p.id, userName: p.name, userRole: p.role, message, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
      else dbChange('video_call_chat', 'INSERT', row);
    },
    // a student is called on: hand down, unmute, speak (they take the stage), mute again
    callOn(p, line, reply) {
      if (!p.present) return;
      this.lowerHand(p);
      this.quietInstructor(9000);
      later(600, () => { this.setMic(p, true); this.speak(p, 5200, () => later(500, () => { this.setMic(p, false); if (reply) this.say(INSTRUCTOR, reply); })); });
      if (line) later(400, () => this.say(p, line));
    },

    // ── The visitor ──
    fromVisitor(topic, text) {
      let msg = null;
      try { msg = JSON.parse(text); } catch (_) { return; }
      if (ROLE === 'instructor') { if (topic === TOPIC && msg) this.fromInstructor(msg); return; }
      if (topic === TOPIC && msg && msg.type === 'hand') {
        if (msg.raised) {
          caption('Your raised hand appears on your tile for everyone; the instructor hears a chime and sees it in her list.');
          later(3000, () => this.say(INSTRUCTOR, `Yes, ${FIRST}? Please unmute — or hold Space to talk — and go ahead.`));
          later(14000, () => { room._deliver(TOPIC, INSTRUCTOR.id, { type: 'lower', targets: [ME] }); this.say(INSTRUCTOR, `Thank you, ${FIRST}. Great question.`); });
        }
      }
    },
    // the instructor's view: what the students do when the visitor (the instructor) acts
    fromInstructor(msg) {
      const targets = msg.targets === 'all' ? PEOPLE.filter((p) => p.present) : (Array.isArray(msg.targets) ? msg.targets.map(byId).filter(Boolean) : []);
      if (msg.type === 'lower') {
        targets.forEach((p) => {
          if (!this.handUp.delete(p.id)) return;
          caption(`You lowered ${p.name}'s hand — they unmute and answer; their video becomes the main one.`);
          later(700, () => { this.setMic(p, true); this.speak(p, 5000, () => later(400, () => this.setMic(p, false))); });
          later(1200, () => this.say(p, pickLine(ANSWERS)));
        });
      } else if (msg.type === 'mute') {
        targets.forEach((p) => this.setMic(p, false));
        caption(msg.targets === 'all' ? 'Everyone was muted — every tile shows the crossed-out microphone.' : `${targets.map((p) => p.name).join(', ')} muted.`);
      } else if (msg.type === 'warn') {
        targets.forEach((p) => later(2500, () => this.say(p, 'Sorry, Dr. Grigoryan — it won’t happen again.')));
        caption(`${targets.map((p) => p.name).join(', ')} received your warning: a full-screen notice with a warning chime on their screen.`);
      } else if (msg.type === 'state') {
        const p = msg.pin && byId(msg.pin);
        caption(p ? `${p.name} is pinned for everyone — the main video on every screen until you unpin.` : 'Unpinned: the main video follows whoever is speaking again.');
      } else if (msg.type === 'remove') {
        targets.forEach((p) => this.removed(p, !!msg.block));
      }
    },
    fromVisitorBroadcast() { /* chat and hand changes are already handled through the records and LiveKit */ },
    visitorChat(message) {
      if (!this.running || this._replies > 3) return;
      this._replies = (this._replies || 0) + 1;
      if (ROLE === 'instructor') {
        const p = PEOPLE.filter((x) => x.present && x !== VISITOR)[Math.floor(Math.random() * 6)] || S(1);
        later(rand(2500, 4500), () => this.say(p, /\?\s*$/.test(message || '') ? 'Good question — I was wondering the same.' : 'Thank you, Dr. Grigoryan!'));
        return;
      }
      later(rand(2500, 4500), () => this.say(INSTRUCTOR, /\?\s*$/.test(message || '')
        ? `Good question, ${FIRST} — I will come back to it in a moment.` : `Thanks, ${FIRST}!`));
    },

    // ── Guided tour: one feature at a time, round and round ──
    tourNext() {
      if (!this.running) return;
      if (!this.tour) { later(3000, () => this.tourNext()); return; }
      const list = ROLE === 'instructor' ? HOST_TOUR : TOUR;
      const step = list[this.tourStep % list.length];
      this.tourStep += 1;
      const wait = step();
      later(wait || 9000, () => this.tourNext());
    },
  };

  const S = (n) => STUDENTS[n - 1];
  const TOUR = [
    () => { sim.raiseHand(S(3)); caption(`${S(3).name} raised her hand — the ✋ badge shows on her tile for everyone.`); return 6000; },
    () => { sim.callOn(S(3), '', 'Exactly right, Mariam — 60 to 100 beats per minute for adults.'); caption(`The instructor lowers ${S(3).name.split(' ')[0]}'s hand; she unmutes and speaks, so her video becomes the main one.`); return 10000; },
    () => { caption('The stage returns to the instructor once nobody else is speaking.'); return 7000; },
    () => { sim.say(S(4), 'Could you repeat the normal respiratory rate range, please?'); caption('Chat messages arrive live. Open the chat with the speech-bubble button.'); return 5000; },
    () => { sim.say(INSTRUCTOR, 'Adults: 12–20 breaths per minute. Count for a full 30 seconds and double it.'); return 6000; },
    () => { sim.pin(S(2).id); caption(`The instructor pinned ${S(2).name} for everyone — he stays the main video even while she speaks.`); return 11000; },
    () => { sim.pin(null); caption('Unpinned: active-speaker switching is back for everyone.'); return 6000; },
    () => { sim.setCam(S(7), false); caption(`${S(7).name} turned his camera off — his official 3 × 4 ID photo appears instead of initials.`); return 9000; },
    () => { sim.setCam(S(6), true); caption(`${S(6).name} turned her camera on — her live video replaces her ID photo.`); return 8000; },
    () => { sim.setMic(S(9), false); sim.setMic(S(4), false); caption('Crossed-out microphone badges show who is muted, updated in real time.'); return 7000; },
    () => { sim.leave(S(10)); caption(`${S(10).name} left — his tile disappears at once and the others close the gap.`); return 8000; },
    () => { sim.join(S(10)); sim.setCam(S(7), true); caption(`${S(10).name} rejoined and appears again automatically.`); return 8000; },
    () => { sim.raiseHand(S(5)); sim.raiseHand(S(1)); caption('Several raised hands at once — the instructor calls on them in order.'); return 6000; },
    () => { sim.callOn(S(5), 'Is the radial pulse always the best site?', 'Usually yes, Tigran — use the apical pulse for infants or irregular rhythms.'); return 10000; },
    () => { sim.callOn(S(1), '', 'Thank you, Ani!'); return 10000; },
    () => { sim.setCam(S(6), false); sim.setMic(S(4), true); caption('Try it yourself: raise your hand, chat, hold Space to talk, switch the layout, or go fullscreen. The Demo panel triggers any feature.'); return 12000; },
  ];

  // ── The instructor's view of the same class ──
  const ANSWERS = ['For adults, 60 to 100 beats per minute.', 'We use the radial artery and count for a full 30 seconds.', 'Twelve to twenty breaths per minute.',
    'An SpO₂ below 92 % should be reported.', 'We should use the right cuff size, otherwise the reading is wrong.'];
  const pickLine = (a) => a[Math.floor(Math.random() * a.length)];
  const HOST_TOUR = [
    () => { if (sim.knock(VISITOR)) caption(`${VISITOR.name} is asking to join — admit him from the notice, or from the Lobby tab under “Chat & People”.`); return 14000; },
    () => { sim.raiseHand(S(3)); caption(`${S(3).name} raised her hand: you hear a chime and a notice with “Lower” stays at the top until you press it.`); return 14000; },
    () => { sim.setMic(S(4), true); sim.speak(S(4), 5500, () => sim.setMic(S(4), false)); caption(`${S(4).name} is speaking — his video becomes the main one on every screen.`); return 10000; },
    () => { sim.say(S(5), 'Is the radial pulse always the best site?'); caption('A question in the chat — open “Chat & People” to read and answer it.'); return 8000; },
    () => { sim.setCam(S(7), false); caption(`${S(7).name} turned his camera off — his official 3 × 4 ID photo shows instead.`); return 9000; },
    () => { caption('Open the ⌄ menu on any student’s tile (or in the Participants list) to pin them for everyone, send a warning, give them a name banner, or remove them.'); return 13000; },
    () => { sim.leave(S(10)); caption(`${S(10).name} left — his tile, his place in the list and the count update at once.`); return 8000; },
    () => { sim.join(S(10)); sim.setCam(S(7), true); caption(`${S(10).name} is back.`); return 7000; },
    () => { sim.raiseHand(S(1)); sim.raiseHand(S(8)); caption('Two hands at once — each gets its own notice. Lower one to call on that student.'); return 14000; },
    () => { caption('“Mute all” mutes every student at once. “History” opens the attendance report: today’s class and the past sessions.'); return 13000; },
    () => { caption('Set Overlay puts your name banner and the ACNHS seal on your video; saved overlays are shared with all instructors.'); return 12000; },
  ];

  // ── Demo panel ──
  let captionEl = null;
  function caption(text) { if (captionEl) captionEl.textContent = text; }
  const STUDENT_ACTIONS = [
    ['Raise a student’s hand', () => { const p = STUDENTS.find((s) => s.present && !sim.handUp.has(s.id)); if (p) { sim.raiseHand(p); caption(`${p.name} raised a hand.`); } }],
    ['Call on a raised hand', () => { const id = [...sim.handUp][0]; const p = id && byId(id); if (p) { sim.callOn(p, '', `Thank you, ${p.name.split(' ')[0]}.`); caption(`${p.name} is speaking — the main video follows.`); } else caption('No hands are raised. Raise one first.'); }],
    ['A student speaks', () => { const p = STUDENTS.filter((s) => s.present && s.cam)[Math.floor(Math.random() * 6)] || S(2); sim.quietInstructor(7000); sim.setMic(p, true); sim.speak(p, 5000, () => sim.setMic(p, false)); caption(`${p.name} is speaking and becomes the main video.`); }],
    ['Pin / unpin a student', () => { if (sim.pinned) { sim.pin(null); caption('Unpinned for everyone.'); } else { const p = S(8); sim.pin(p.id); caption(`${p.name} is pinned for everyone.`); } }],
    ['Camera off / on', () => { const p = S(2); sim.setCam(p, !p.cam); caption(p.cam ? `${p.name}'s camera is on.` : `${p.name}'s camera is off — his ID photo shows.`); }],
    ['A student leaves / rejoins', () => { const p = S(9); if (p.present) { sim.leave(p); caption(`${p.name} left the class.`); } else { sim.join(p); caption(`${p.name} rejoined.`); } }],
    ['Chat message', () => { const lines = ['Thank you, that was very clear!', 'Which cuff size should we use for adults?', 'Will this be on the midterm?', 'Can we practise this in the skills lab on Thursday?']; const p = STUDENTS.filter((s) => s.present)[Math.floor(Math.random() * 8)] || S(1); sim.say(p, lines[Math.floor(Math.random() * lines.length)]); caption(`${p.name} wrote in the chat.`); }],
    ['Instructor mutes everyone', () => { STUDENTS.forEach((s) => sim.setMic(s, false)); room._deliver(TOPIC, INSTRUCTOR.id, { type: 'mute', targets: 'all' }); caption('“Mute all”: every student’s microphone is muted, including yours.'); }],
    ['Instructor sends you a warning', () => { room._deliver(TOPIC, INSTRUCTOR.id, { type: 'warn', targets: [ME] }); caption('A warning from the instructor: a prominent notice with a warning chime.'); }, true],
    ['Instructor removes you', () => { room._deliver(TOPIC, INSTRUCTOR.id, { type: 'remove', targets: [ME], block: false }); }, true],
  ];
  // the instructor's view: the students act, the visitor answers with the real controls
  const INSTRUCTOR_ACTIONS = [
    ['A student raises a hand', () => { const p = STUDENTS.find((x) => x.present && !sim.handUp.has(x.id)); if (p) { sim.raiseHand(p); caption(`${p.name} raised a hand — press “Lower” on the notice to call on them.`); } }],
    ['A student speaks', () => { const p = STUDENTS.filter((x) => x.present && x.cam)[Math.floor(Math.random() * 6)] || S(2); sim.setMic(p, true); sim.speak(p, 5000, () => sim.setMic(p, false)); caption(`${p.name} is speaking and becomes the main video.`); }],
    ['A student asks to join', () => {
      // every click: one more student waiting (someone not in the class, else a latecomer from the rest of the group)
      const p = [VISITOR, ...STUDENTS, ...LATECOMERS].find((x) => !x.present && !waiting(x)) || latecomer();
      sim.knock(p);
      const n = T.video_call_lobby.filter((r) => r.status === 'waiting').length;
      caption(`${p.name} is waiting in the lobby (${n} waiting) — admit or decline from the notice or the Lobby tab, or “Admit All”.`);
    }],
    ['Camera off / on', () => { const p = S(2); sim.setCam(p, !p.cam); caption(p.cam ? `${p.name}'s camera is on.` : `${p.name}'s camera is off — his ID photo shows.`); }],
    ['A student leaves / rejoins', () => { const p = S(10); if (p.present) { sim.leave(p); caption(`${p.name} left the class.`); } else { sim.join(p); caption(`${p.name} rejoined.`); } }],
    ['Chat message', () => { const lines = ['Thank you, that was very clear!', 'Which cuff size should we use for adults?', 'Will this be on the midterm?', 'Can we practise this in the skills lab on Thursday?']; const p = STUDENTS.filter((x) => x.present)[Math.floor(Math.random() * 8)] || S(1); sim.say(p, lines[Math.floor(Math.random() * lines.length)]); caption(`${p.name} wrote in the chat — open “Chat & People” to read it.`); }],
    ['Open attendance history', () => { openHistory(); caption('The attendance report: today’s class and the past sessions, with join / leave times and every event.'); }],
  ];
  const ACTIONS = ROLE === 'instructor' ? INSTRUCTOR_ACTIONS : STUDENT_ACTIONS;
  // Latecomers for the lobby: more (fictional) students of the group; they arrive with the camera off
  const LATE_NAMES = ['Anush Grigoryan', 'Vahe Simonyan', 'Karine Hovhannisyan', 'Levon Martirosyan', 'Nare Ghazaryan', 'Samvel Danielyan',
    'Elen Stepanyan', 'Artur Khachatryan', 'Milena Vardanyan', 'Erik Mnatsakanyan', 'Hasmik Zakaryan', 'Ruben Galstyan',
    'Tatev Asatryan', 'Mher Torosyan', 'Anahit Melkonyan', 'Aram Sahakyan', 'Gayane Davtyan', 'Vardan Muradyan'];
  const LATECOMERS = [];
  const waiting = (x) => T.video_call_lobby.some((r) => r.user_id === x.id && r.status === 'waiting');
  function latecomer() {
    const n = LATECOMERS.length;
    const base = LATE_NAMES[n % LATE_NAMES.length];
    const name = n < LATE_NAMES.length ? base : `${base} ${Math.floor(n / LATE_NAMES.length) + 1}`;
    const [first, last] = base.toLowerCase().split(' ');
    const p = { id: `demo-late-${n + 1}`, name, role: 'Student', email: `${first[0]}.${last}@acnhs.am`, video: null, photo: null,
      w: 640, h: 360, mic: false, cam: false, present: false };
    makeMedia(p);
    PEOPLE.push(p);
    LATECOMERS.push(p);
    return p;
  }
  function openHistory() {
    const scr = window.screen;
    const w = window.open('attendance.html', 'acnhs_attendance', `popup=yes,left=${scr.availLeft || 0},top=${scr.availTop || 0},width=${scr.availWidth},height=${scr.availHeight},menubar=no,toolbar=no,location=no,scrollbars=yes,resizable=yes`);
    if (w) { try { w.moveTo(scr.availLeft || 0, scr.availTop || 0); w.resizeTo(scr.availWidth, scr.availHeight); } catch (_) { /* not allowed */ } w.focus(); }
    else window.location.href = 'attendance.html';
  }
  if (ROLE === 'instructor') {
    // History: the attendance report with every session of this demo class (not only today's)
    document.addEventListener('click', (e) => {
      if (!e.target.closest || !e.target.closest('#historyBtn')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      openHistory();
    }, true);
  }
  function buildPanel() {
    const style = document.createElement('style');
    style.textContent = `
      .demo-ctl { position: fixed; left: 12px; top: 64px; z-index: 450; width: min(270px, calc(100vw - 24px)); font-family: Inter, system-ui, sans-serif; color: #f0ece3; }
      .demo-chip { display: inline-flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 14px; border-radius: 999px; cursor: pointer;
        border: 1px solid rgba(201,168,76,0.55); background: rgba(6,18,34,0.94); color: #f0e3bc; font: 700 11px Inter, system-ui, sans-serif; letter-spacing: 0.12em; text-transform: uppercase;
        box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
      .demo-chip::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #c9a84c; }
      .demo-body { margin-top: 8px; padding: 12px 14px; border-radius: 16px; background: rgba(6,18,34,0.96); border: 1px solid rgba(201,168,76,0.32); box-shadow: 0 18px 50px rgba(0,0,0,0.55); }
      .demo-ctl:not(.open) .demo-body { display: none; }
      .demo-now { font-size: 12.5px; line-height: 1.5; color: #d4c9b8; min-height: 38px; }
      .demo-now b { display: block; font-size: 10px; letter-spacing: 0.16em; text-transform: uppercase; color: #d4b56a; margin-bottom: 3px; }
      .demo-switch { display: flex; align-items: center; justify-content: center; min-height: 36px; margin-top: 10px; border-radius: 10px; text-decoration: none;
        background: linear-gradient(180deg, #d4b56a, #c9a84c); color: #0a1626; font: 700 12.5px Inter, system-ui, sans-serif; }
      .demo-switch:hover { filter: brightness(1.06); }
      .demo-tour { display: flex; align-items: center; gap: 8px; margin: 10px 0; font-size: 12.5px; cursor: pointer; }
      .demo-tour input { accent-color: #c9a84c; width: 16px; height: 16px; }
      .demo-more { width: 100%; min-height: 34px; border-radius: 10px; border: 1px solid rgba(201,168,76,0.4); background: rgba(201,168,76,0.1); color: #f0e3bc;
        font: 700 12px Inter, system-ui, sans-serif; cursor: pointer; }
      .demo-more[aria-expanded="true"] { margin-bottom: 8px; }
      .demo-actions[hidden] { display: none !important; }
      .demo-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; max-height: 42vh; overflow-y: auto; }
      .demo-actions button { min-height: 36px; padding: 6px 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04);
        color: #f0ece3; font: 600 11.5px Inter, system-ui, sans-serif; line-height: 1.25; cursor: pointer; text-align: left; }
      .demo-actions button:hover { border-color: rgba(201,168,76,0.55); background: rgba(201,168,76,0.1); }
      .demo-actions button.danger { color: #fca5a5; }
      .demo-ctl:not(.more) .demo-note { display: none; }
      .demo-note { margin-top: 10px; font-size: 10.5px; line-height: 1.45; color: #9b917f; }
      body.fs-mode .demo-ctl { top: 12px; }
      @media (max-width: 600px) { .demo-ctl { top: auto; bottom: 96px; } .demo-body { max-height: 55vh; overflow-y: auto; } }`;
    document.head.appendChild(style);
    const box = document.createElement('div');
    box.className = 'demo-ctl' + (window.innerWidth > 900 ? ' open' : '');
    box.innerHTML = `<button type="button" class="demo-chip" aria-expanded="false">Demo class</button>
      <div class="demo-body" role="region" aria-label="Demo controls">
        <div class="demo-now" aria-live="polite"><b>Now</b><span></span></div>
        <a class="demo-switch" href="${ROLE === 'instructor' ? STUDENT_URL : INSTRUCTOR_URL}">${ROLE === 'instructor' ? '⇄ Switch to the student view' : '⇄ Switch to the instructor view'}</a>
        <label class="demo-tour"><input type="checkbox" checked> Guided tour (plays each feature in turn)</label>
        <button type="button" class="demo-more" aria-expanded="false">Show a feature ▾</button>
        <div class="demo-actions" hidden></div>
        <p class="demo-note">${ROLE === 'instructor' ? 'You are the instructor of a simulated class: the students are sample videos (Mixkit, free licence) and the attendance and history are sample records.' : 'A simulated class for demonstration: the instructor and students are sample videos (Mixkit, free licence).'} Your camera and microphone stay on this device; nothing is recorded or sent.</p>
      </div>`;
    captionEl = box.querySelector('.demo-now span');
    captionEl.textContent = ROLE === 'instructor' ? 'Opening the class as its instructor…' : 'Press “Request to Join”. The instructor admits you in a moment.';
    const chip = box.querySelector('.demo-chip');
    const sync = () => chip.setAttribute('aria-expanded', String(box.classList.contains('open')));
    chip.addEventListener('click', () => { box.classList.toggle('open'); sync(); });
    sync();
    box.querySelector('.demo-tour input').addEventListener('change', (e) => { sim.tour = e.target.checked; caption(sim.tour ? 'Guided tour on.' : 'Guided tour paused — use the buttons below.'); });
    const actions = box.querySelector('.demo-actions');
    const more = box.querySelector('.demo-more');
    more.addEventListener('click', () => {
      const open = actions.hidden;
      actions.hidden = !open;
      box.classList.toggle('more', open);
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open ? 'Hide features ▴' : 'Show a feature ▾';
    });
    ACTIONS.forEach(([label, fn, danger]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (danger) b.className = 'danger';
      b.addEventListener('click', () => {
        if (!sim.running) { caption(ROLE === 'instructor' ? 'The class is still opening — one moment.' : 'Join the class first: press “Request to Join”.'); return; }
        try { fn(); } catch (e) { console.warn('[demo class]', e); caption('That did not work this time — please try again.'); }
      });
      actions.appendChild(b);
    });
    document.body.appendChild(box);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildPanel); else buildPanel();

  // Opened without a class code (e.g. from an old link): go to the demo class
  if (!new URLSearchParams(location.search).get('session')) {
    history.replaceState(null, '', `${location.pathname}?session=${CODE}`);
  }
})();
