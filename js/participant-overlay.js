// Video overlays (name banner + logo), shared by Videocall.html and videocall-student.html.
//
// paint()      draws an overlay onto a canvas (the host's own camera is composited with it before sending).
// apply(map)   overlays the host has put on other participants: { <participant id>: spec }. Every page draws them on
//              that person's video tile (camera on or off), so everyone in the class sees the same banner. The host sends the map over
//              LiveKit (topic TOPIC); pages accept it only from the session's host (see the call pages).
// spec: { title, subtitle, align: 'left'|'center'|'right', logo: null|'acnhs-seal'|'data:image/…', scale: 5-60, x: 0-100, y: 0-100 }
// On tiles the overlay is laid out for the tile's real size (paintTile): text sizes follow the tile, long text ends in "…"
// instead of being squeezed, the banner takes the place of the tile's own name label, and the banner and logo keep clear
// of the tile's badges and buttons (mic, raised hand, status, host controls). Tiles too small for a readable banner show
// the logo only and keep their normal name label.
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
      const pad = 18 * u, bar = 7 * u, nameSize = Math.max(13, 40 * u), subSize = Math.max(10, 26 * u), gap = 6 * u;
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

  // ── Drawing on a tile, in CSS pixels ──
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  function fitText(ctx, text, max) {
    if (ctx.measureText(text).width <= max) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, mid).trimEnd() + '…').width <= max) lo = mid; else hi = mid - 1; }
    return lo ? text.slice(0, lo).trimEnd() + '…' : '';
  }
  // o: { image, title, subtitle, align, scale, x, y, obstacles: [{x, y, w, h}] } → true when the banner was drawn
  function paintTile(ctx, cw, ch, o) {
    const k = Math.min(cw / 560, ch / 315);           // 1 at a 560 × 315 tile
    const m = clamp(12 * k, 6, 18);
    const obstacles = o.obstacles || [];
    let banner = null;
    if (o.title) {
      const nameSize = clamp(18 * k, 12, 26), subSize = clamp(12.5 * k, 10, 17);
      const pad = clamp(9 * k, 5, 14), bar = clamp(3.5 * k, 2, 5), gap = clamp(3 * k, 1, 5);
      // keep clear of badges in the lower part of the tile (mic, hand…): narrow the strip the banner may use
      let left = m, right = cw - m;
      for (const b of obstacles) {
        if (b.y + b.h < ch * 0.55) continue;
        if (b.x + b.w / 2 < cw / 2) left = Math.max(left, b.x + b.w + 6); else right = Math.min(right, b.x - 6);
      }
      const avail = right - left;
      if (avail >= 80 && ch >= 54) {
        ctx.textBaseline = 'top';
        ctx.font = `700 ${nameSize}px ${FONT}`;
        const textMax = avail - bar - pad * 2;
        const name = fitText(ctx, o.title, textMax);
        let sub = '';
        const showSub = o.subtitle && ch >= 120;
        if (showSub) { ctx.font = `500 ${subSize}px ${FONT}`; sub = fitText(ctx, o.subtitle, textMax); }
        ctx.font = `700 ${nameSize}px ${FONT}`;
        const nameW = ctx.measureText(name).width;
        ctx.font = `500 ${subSize}px ${FONT}`;
        const subW = sub ? ctx.measureText(sub).width : 0;
        const boxW = Math.min(avail, Math.max(nameW, subW) + pad * 2 + bar);
        const boxH = pad * 2 + nameSize * 1.15 + (sub ? gap + subSize * 1.15 : 0);
        const align = ALIGNS.includes(o.align) ? o.align : 'left';
        const bx = align === 'center' ? left + (avail - boxW) / 2 : align === 'right' ? right - boxW : left;
        const by = ch - m - boxH;
        if (name && by > m) {
          const r = Math.min(8, boxH / 4);
          ctx.fillStyle = 'rgba(4, 17, 31, 0.86)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, r); else ctx.rect(bx, by, boxW, boxH);
          ctx.fill();
          const barX = align === 'right' ? bx + boxW - bar : bx;
          ctx.fillStyle = '#c9a84c';
          ctx.fillRect(barX, by + pad * 0.6, bar, boxH - pad * 1.2);
          const textX = align === 'right' ? bx + boxW - bar - pad : align === 'center' ? bx + bar / 2 + boxW / 2 : bx + bar + pad;
          ctx.textAlign = align === 'right' ? 'right' : align === 'center' ? 'center' : 'left';
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${nameSize}px ${FONT}`;
          ctx.fillText(name, textX, by + pad);
          if (sub) {
            ctx.fillStyle = '#e3cc93';
            ctx.font = `500 ${subSize}px ${FONT}`;
            ctx.fillText(sub, textX, by + pad + nameSize * 1.15 + gap);
          }
          ctx.textAlign = 'start';
          banner = { x: bx, y: by, w: boxW, h: boxH };
        }
      }
    }
    if (o.image) {
      const ratio = (o.image.naturalWidth || o.image.width) / (o.image.naturalHeight || o.image.height) || 1;
      let tw = clamp(cw * (o.scale / 100), 16, Math.min(cw * 0.4, 140)), th = tw / ratio;
      const maxH = Math.max(16, ch * 0.32);
      if (th > maxH) { th = maxH; tw = th * ratio; }
      const box = { x: m + (cw - tw - m * 2) * (o.x / 100), y: m + (ch - th - m * 2) * (o.y / 100), w: tw, h: th };
      // slide down (or up) past any badge or the banner it would cover
      const blockers = banner ? obstacles.concat([banner]) : obstacles;
      for (let i = 0; i < 4; i++) {
        const b = blockers.find((ob) => hit(box, ob));
        if (!b) break;
        const below = b.y + b.h + 4, above = b.y - th - 4;
        if (below + th <= ch - m && (!banner || below + th <= banner.y - 4)) box.y = below;
        else if (above >= m) box.y = above;
        else break;
      }
      ctx.drawImage(o.image, box.x, box.y, tw, th);
    }
    return !!banner;
  }

  // ── Overlays on other participants' tiles ──
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  function cleanSpec(s) {
    if (!s || typeof s !== 'object') return null;
    const logo = s.logo === 'acnhs-seal' || (typeof s.logo === 'string' && /^data:image\/(png|webp|jpeg);base64,/.test(s.logo) && s.logo.length <= 1500000) ? s.logo : null;
    const spec = {
      title: String(s.title || '').slice(0, 60), subtitle: String(s.subtitle || '').slice(0, 70),
      align: ALIGNS.includes(s.align) ? s.align : 'right', logo,
      scale: num(s.scale, 5, 60, 9), x: num(s.x, 0, 100, 3), y: num(s.y, 0, 100, 5),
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
    if (!spec || tile.dataset.empty) { if (canvas) canvas.remove(); tile.classList.remove('p-banner'); return; }
    // Over the picture when the camera is on; over the whole tile (avatar) when it is off, so the banner always identifies the person
    const video = tile.querySelector(':scope > video');
    const live = video && video.videoWidth && video.style.display !== 'none' && getComputedStyle(video).display !== 'none';
    const r = live ? visibleRect(tile, video) : { left: 0, top: 0, width: tile.clientWidth, height: tile.clientHeight };
    if (r.width < 20 || r.height < 20) { if (canvas) canvas.remove(); tile.classList.remove('p-banner'); return; }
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
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr * W / Math.max(1, r.width * dpr), 0, 0, dpr * H / Math.max(1, r.height * dpr), 0, 0);
    // badges and buttons on the tile, in the canvas's coordinates
    const tr = tile.getBoundingClientRect();
    const obstacles = [...tile.querySelectorAll(OBSTACLES)].filter((el) => !el.hidden && el.getClientRects().length && getComputedStyle(el).display !== 'none')
      .map((el) => { const b = el.getBoundingClientRect(); return { x: b.left - tr.left - r.left, y: b.top - tr.top - r.top, w: b.width, h: b.height }; })
      .filter((b) => b.w > 0 && b.h > 0);
    const drawn = paintTile(ctx, r.width, r.height, { image: spec.logo ? imageFor(spec.logo) : null, title: spec.title, subtitle: spec.subtitle, align: spec.align, scale: spec.scale, x: spec.x, y: spec.y, obstacles });
    // the banner names the person, so the tile's own label steps aside (it stays when the tile is too small for a banner)
    tile.classList.toggle('p-banner', drawn);
  }
  const OBSTACLES = '.tile-mic, .tile-hand, .tile-status, .tile-mute, .tile-more, .tile-pin, .tile-badges';
  function refresh() {
    document.querySelectorAll('.video-tile[data-uid]').forEach(renderTile);
    document.querySelectorAll('canvas.p-overlay').forEach((c) => { const t = c.parentElement; if (!t || !specs[t.dataset.uid]) { c.remove(); t && t.classList.remove('p-banner'); } });
  }
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; refresh(); });
  }

  function start() {
    const style = document.createElement('style');
    style.textContent = '.video-tile.p-banner > .tile-name-bar { visibility: hidden; }';
    document.head.appendChild(style);
    // Tiles are rebuilt often; redraw when they change, resize, a badge appears / goes, or a video gets its first frame / changes size
    new MutationObserver((records) => {
      if (!Object.keys(specs).length) return;
      if (records.some((r) => (r.type === 'attributes' ? r.target.matches && r.target.matches(OBSTACLES)
        : [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1 && !(n.classList && n.classList.contains('p-overlay')))))) schedule();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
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
