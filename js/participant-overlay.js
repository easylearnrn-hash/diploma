// Video overlays (name banner + logo), shared by Videocall.html and videocall-student.html.
//
// paint()      draws an overlay onto a canvas (the host's own camera is composited with it before sending).
// apply(map)   overlays the host has put on other participants: { <participant id>: spec }. Every page draws them on
//              that person's video tile (camera on or off), so everyone in the class sees the same banner. The host sends the map over
//              LiveKit (topic TOPIC); pages accept it only from the session's host (see the call pages).
// spec: { title, subtitle, align: 'left'|'center'|'right', logo: null|'acnhs-seal'|'data:image/…', scale: 5-60, x: 0-100, y: 0-100 }
(function () {
  const ALIGNS = ['left', 'center', 'right'];
  const TOPIC = 'acnhs-participant-overlays';
  const FONT = 'Inter, system-ui, -apple-system, sans-serif';

  // The camera is cover-cropped into the canvas, never stretched
  function drawCover(ctx, video, W, H) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return;
    const s = Math.max(W / vw, H / vh), sw = W / s, sh = H / s;
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
  }

  // Logo and name banner, drawn relative to the picture size so they look the same at any resolution
  function paint(ctx, W, H, o) {
    if (o.image) {
      const ratio = (o.image.naturalWidth || o.image.width) / (o.image.naturalHeight || o.image.height) || 1;
      const m = W * 0.025;
      let tw = W * (o.scale / 100), th = tw / ratio;
      if (th > H - m * 2) { th = H - m * 2; tw = th * ratio; }
      ctx.drawImage(o.image, m + (W - tw - m * 2) * (o.x / 100), m + (H - th - m * 2) * (o.y / 100), tw, th);
    }
    if (o.title) {
      const u = W / 1280;
      const pad = 16 * u, bar = 6 * u, nameSize = Math.max(13, 34 * u), subSize = Math.max(10, 21 * u), gap = 5 * u;
      ctx.textBaseline = 'top';
      ctx.font = `700 ${nameSize}px ${FONT}`;
      const nameW = ctx.measureText(o.title).width;
      ctx.font = `500 ${subSize}px ${FONT}`;
      const subW = o.subtitle ? ctx.measureText(o.subtitle).width : 0;
      const boxW = Math.min(W - 64 * u, Math.max(nameW, subW) + pad * 2 + bar);
      const boxH = pad * 2 + nameSize + (o.subtitle ? gap + subSize : 0);
      const align = ALIGNS.includes(o.align) ? o.align : 'left';
      const bx = align === 'center' ? (W - boxW) / 2 : align === 'right' ? W - boxW - 32 * u : 32 * u;
      // Low on the picture like a TV lower third; on the left it stays just clear of the name label every call tile prints there.
      // labelTop (tiles drawn on the page) is where that tile's own name label starts, so the banner never covers it.
      let bottom = align === 'left' ? H * 0.885 : H - 36 * u;
      if (o.labelTop > 0 && align !== 'right') bottom = Math.min(bottom, o.labelTop - 2 * u);
      const by = Math.max(4 * u, bottom - boxH);
      // On the right the gold accent bar sits on the outer (right) edge and the text lines up with it
      const barX = align === 'right' ? bx + boxW - bar : bx;
      const textX = align === 'right' ? bx + boxW - bar - pad : align === 'center' ? bx + bar + (boxW - bar) / 2 : bx + bar + pad;
      ctx.fillStyle = 'rgba(4, 17, 31, 0.84)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, 10 * u); else ctx.rect(bx, by, boxW, boxH);
      ctx.fill();
      ctx.fillStyle = '#c9a84c';
      ctx.fillRect(barX, by + 8 * u, bar, boxH - 16 * u);
      ctx.textAlign = align === 'right' ? 'right' : align === 'center' ? 'center' : 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${nameSize}px ${FONT}`;
      ctx.fillText(o.title, textX, by + pad, boxW - bar - pad * 2);
      if (o.subtitle) {
        ctx.fillStyle = '#e3cc93';
        ctx.font = `500 ${subSize}px ${FONT}`;
        ctx.fillText(o.subtitle, textX, by + pad + nameSize + gap, boxW - bar - pad * 2);
      }
      ctx.textAlign = 'start';
    }
  }

  // ── Overlays on other participants' tiles ──
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  function cleanSpec(s) {
    if (!s || typeof s !== 'object') return null;
    const logo = s.logo === 'acnhs-seal' || (typeof s.logo === 'string' && /^data:image\/(png|webp|jpeg);base64,/.test(s.logo) && s.logo.length <= 1500000) ? s.logo : null;
    const spec = {
      title: String(s.title || '').slice(0, 60), subtitle: String(s.subtitle || '').slice(0, 70),
      align: ALIGNS.includes(s.align) ? s.align : 'left', logo,
      scale: num(s.scale, 5, 60, 18), x: num(s.x, 0, 100, 97), y: num(s.y, 0, 100, 5),
    };
    return spec.title || spec.logo ? spec : null;
  }
  function cleanMap(map) {
    const out = {};
    if (map && typeof map === 'object') {
      for (const [uid, s] of Object.entries(map).slice(0, 100)) {
        const spec = cleanSpec(s);
        if (spec && uid) out[String(uid)] = spec;
      }
    }
    return out;
  }

  let specs = {};
  const images = new Map();
  function imageFor(logo) {
    const url = logo === 'acnhs-seal' ? window.ACNHS_LOGO_DATA_URL : logo;
    if (!url) return null;
    let img = images.get(url);
    if (!img) {
      img = new Image();
      img.onload = () => schedule();
      img.src = url;
      images.set(url, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  // The part of the tile where the picture is visible (object-fit cover fills the tile; contain leaves bars)
  function visibleRect(tile, video) {
    const t = tile.getBoundingClientRect(), v = video.getBoundingClientRect();
    const vw = video.videoWidth, vh = video.videoHeight;
    let x = v.left, y = v.top, w = v.width, h = v.height;
    const fit = getComputedStyle(video).objectFit;
    if (fit === 'contain' || fit === 'scale-down') {
      const s = Math.min(v.width / vw, v.height / vh);
      w = vw * s; h = vh * s; x = v.left + (v.width - w) / 2; y = v.top + (v.height - h) / 2;
    }
    const left = Math.max(x, t.left), top = Math.max(y, t.top);
    const right = Math.min(x + w, t.right), bottom = Math.min(y + h, t.bottom);
    return { left: left - t.left, top: top - t.top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  const watched = new WeakSet();
  let resizeObserver = null;
  function renderTile(tile) {
    const spec = specs[tile.dataset.uid];
    let canvas = tile.querySelector(':scope > canvas.p-overlay');
    if (!spec || tile.dataset.empty) { if (canvas) canvas.remove(); return; }
    // Over the picture when the camera is on; over the whole tile (avatar) when it is off, so the banner always identifies the person
    const video = tile.querySelector(':scope > video');
    const live = video && video.videoWidth && video.style.display !== 'none' && getComputedStyle(video).display !== 'none';
    const r = live ? visibleRect(tile, video) : { left: 0, top: 0, width: tile.clientWidth, height: tile.clientHeight };
    if (r.width < 20 || r.height < 20) { if (canvas) canvas.remove(); return; }
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'p-overlay';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;pointer-events:none;z-index:2;';
      tile.appendChild(canvas);
    }
    if (resizeObserver && !watched.has(tile)) { resizeObserver.observe(tile); watched.add(tile); }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    Object.assign(canvas.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const label = tile.querySelector('.tile-name-bar .tile-name') || tile.querySelector('.tile-name-bar');
    const labelTop = label ? (label.getBoundingClientRect().top - tile.getBoundingClientRect().top - r.top) * dpr : 0;
    paint(ctx, W, H, { image: spec.logo ? imageFor(spec.logo) : null, title: spec.title, subtitle: spec.subtitle, align: spec.align, scale: spec.scale, x: spec.x, y: spec.y, labelTop });
  }
  function refresh() {
    document.querySelectorAll('.video-tile[data-uid]').forEach(renderTile);
    document.querySelectorAll('canvas.p-overlay').forEach((c) => { const t = c.parentElement; if (!t || !specs[t.dataset.uid]) c.remove(); });
  }
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; refresh(); });
  }

  function start() {
    // Tiles are rebuilt often; redraw when they change, resize, or a video gets its first frame / changes size
    new MutationObserver((records) => {
      if (!Object.keys(specs).length) return;
      if (records.some((r) => [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1 && !(n.classList && n.classList.contains('p-overlay'))))) schedule();
    }).observe(document.body, { childList: true, subtree: true });
    if (window.ResizeObserver) resizeObserver = new ResizeObserver(schedule);
    ['loadedmetadata', 'resize', 'playing'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.target && e.target.tagName === 'VIDEO') schedule(); }, true));
    window.addEventListener('resize', schedule);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.ACNHSOverlay = {
    TOPIC, ALIGNS, paint, drawCover, cleanSpec, cleanMap,
    apply(map) { specs = cleanMap(map); schedule(); },
    get() { return specs; },
    refresh: schedule,
  };
})();
