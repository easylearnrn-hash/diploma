// Animated ACNHS seal: plays once and stays on its last frame. Used on login.html, admission-form.html, Student-page.html,
// hub.html (menu) and in the site header (index.html, and js/site-chrome.js for the other public pages):
//   <video muted playsinline …></video><script src="js/seal-video.js"></script><script>ACNHS_SEAL.start(video)</script>
// Order of preference:
//   1. assets/VIDEO/acnhs-seal-gold.mp4  silent H.264 on black, blended with "screen" so the black disappears into the page
//   2. assets/VIDEO/acnhs-seal-gold.webp the same clip as an animated image, where the browser refuses to autoplay any video (Safari set to
//      "Never Auto-Play", iPhone Low Power Mode): those rules do not apply to images. About 1 MB, so only loaded when needed.
//   3. the still seal, when motion is reduced or neither can be loaded
// start(video, 'small') uses a lighter copy (144 px instead of 288) for logos shown at up to 48 px.
// start(video, size) plays each time its page opens (login, admission form, student portal, hub), independent of the header logo.
// startHeader(video) is for the header logo: one animation per visit (browser tab), continued from page to page.
// sessionStorage 'acnhs-seal' holds its state:
// addFooter() puts the same logo beside the college name in the page footer. It works like the header logo but has its own state
// ('acnhs-seal-footer'): it starts on the first page where the footer is seen and waits while the footer is out of view.
//   nothing   not played yet: the homepage starts it
//   '3.25'    the visitor left a page at this second: the next page continues from there ('acnhs-seal-frame' is the picture at that moment,
//             shown while the video loads, so nothing jumps)
//   'done'    finished: every header shows the still seal
//   'replay'  the header logo was clicked: play from the start
// Refreshing a page also plays it from the start. js/site-chrome.js reads the same key to decide whether a header needs the player.
// The animated image (2.) cannot be continued from the middle, so after it the next pages show the still seal.
// It starts when the seal comes into view (the hub's menu is off screen on phones until it is opened).
// The clip is gold and white only (no navy inside). To replace it, make all four files again in both sizes: .mp4, .webp, -first.jpg and .png.
(function () {
  function get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function set(k, value) { try { sessionStorage.setItem(k, value); } catch (e) { /* storage blocked: each page plays on its own */ } }

  var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];

  function start(v, size) { run(v, size, null); }
  function startHeader(v) { resume(v, 'acnhs-seal'); }
  function resume(v, key) {
    if (nav && nav.type === 'reload') set(key, 'replay');
    run(v, 'small', key);
  }

  function addFooter() {
    var brand = document.querySelector('.site-footer .footer-brand');
    if (!brand || brand.querySelector('.footer-logo')) return;
    var text = document.createElement('div');
    while (brand.firstChild) text.appendChild(brand.firstChild);
    var link = document.createElement('a');
    link.href = 'index.html';
    link.className = 'footer-logo';
    link.setAttribute('aria-label', 'ACNHS homepage');
    // Like the header logo: opens the homepage and plays again (there and in the footer)
    link.addEventListener('click', function (e) {
      if (!e.metaKey && !e.ctrlKey) { set('acnhs-seal', 'replay'); set('acnhs-seal-footer', 'replay'); }
    });
    var v = document.createElement('video');
    v.className = 'footer-logo-seal';
    v.muted = v.playsInline = v.disablePictureInPicture = true;
    v.preload = 'none';
    v.tabIndex = -1;
    v.setAttribute('aria-hidden', 'true');
    v.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;mix-blend-mode:screen;pointer-events:none';
    link.appendChild(v);
    brand.appendChild(link);
    brand.appendChild(text);
    brand.classList.add('has-seal');
    // The visible seal reaches from the top of the capitals in the name to the bottom of the last line. Below each other on phones and
    // tablets the text can be five lines high, so the logo keeps its one-line-name size there.
    function fit() {
      var size = 62, shift = 0;
      if (getComputedStyle(brand.parentNode).flexDirection !== 'column') {
        var above = (text.firstElementChild.offsetHeight - 20) / 2 + 5.25, below = 3.5;   // empty space inside the first and last line
        size = Math.round((text.offsetHeight - above - below) / 0.922);                    // the seal fills 92.2% of the clip
        shift = (above - below) / 2 - 0.5;
      }
      link.style.width = link.style.height = size + 'px';
      link.style.top = shift + 'px';   // not transform: it would break the blending of the video
    }
    fit();
    window.addEventListener('resize', fit);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    window.addEventListener('load', fit);
    resume(v, 'acnhs-seal-footer');
  }

  // key: where the state is kept; null = plays each time the page opens
  function run(v, size, key) {
    var frame = key + '-frame', footer = key === 'acnhs-seal-footer';
    function mark(value) { if (key) set(key, value); }
    function started() {   // a visitor who leaves before the first frame still gets the animation on the next page
      if (!key || from) return;
      mark('0.01');
      try { sessionStorage.removeItem(frame); } catch (e) { /* ignore */ }
    }
    var state = key ? get(key) : null, from = parseFloat(state) || 0, playing = false;
    var base = 'assets/VIDEO/acnhs-seal-gold' + (size === 'small' ? '-small' : '');
    var MP4 = base + '.mp4', WEBP = base + '.webp', FIRST = base + '-first.jpg', STILL = base + '.png';
    var triedBlob = false, replaced = false, at = from ? '#t=' + from : '';   // start position inside the clip

    function replace(img, blend) {
      if (!v.parentNode) return;
      img.id = v.id; img.className = v.className; img.style.cssText = v.style.cssText;
      img.style.mixBlendMode = blend; img.style.pointerEvents = 'none';
      img.alt = v.getAttribute('aria-label') || '';
      if (v.getAttribute('aria-hidden')) img.setAttribute('aria-hidden', 'true');
      v.parentNode.replaceChild(img, v);
    }
    function still() {
      if (replaced) return;
      replaced = true;
      var img = new Image();
      img.src = STILL;
      replace(img, 'normal');
    }
    function animatedImage() {
      if (replaced) return;
      if (from) { mark('done'); still(); return; }
      replaced = true;
      mark('done');
      var img = new Image();
      img.onload = function () { img.onload = null; replace(img, 'screen'); };
      img.onerror = function () { replaced = false; still(); };
      img.src = WEBP;
    }
    function play() {
      var p = v.play();
      if (p && p.catch) p.catch(function (e) { if (e && e.name === 'NotAllowedError') animatedImage(); });
    }
    // Neither playing nor refused (the browser is holding the video back): never leave an empty space
    function watch() {
      setTimeout(function () {
        if (document.hidden) document.addEventListener('visibilitychange', watch, { once: true });
        else if (playing || replaced) return;
        else if (v.networkState === 2) watch();   // slow connection: still downloading
        else animatedImage();
      }, 5000);
    }

    // Remember the position and the picture when the visitor leaves
    function save() {
      if (!key || !playing || replaced || get(key) === 'replay') return;
      if (v.ended || v.currentTime >= v.duration - 0.05) { mark('done'); return; }
      mark(String(v.currentTime));
      try {
        var c = document.createElement('canvas');
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        set(frame, c.toDataURL('image/jpeg', 0.92));
      } catch (e) { try { sessionStorage.removeItem(frame); } catch (x) { /* ignore */ } }
    }

    if (state === 'done' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { still(); return; }
    if (!footer) started();
    v.addEventListener('playing', function () { if (!playing) { playing = true; mark(String(v.currentTime)); } });
    v.addEventListener('ended', function () { mark('done'); });
    v.addEventListener('loadedmetadata', function () { if (from && Math.abs(v.currentTime - from) > 0.3) v.currentTime = from; });
    window.addEventListener('pagehide', save);
    // Back button to a page the browser kept in memory: follow what happened on the other pages meanwhile
    window.addEventListener('pageshow', function (e) {
      if (!key || !e.persisted || replaced) return;
      var now = get(key);
      if (now === 'done') { still(); return; }
      if (parseFloat(now)) v.currentTime = parseFloat(now);
      if (!footer) play();   // the footer continues when it is in view
    });
    // Some viewers (VS Code's built-in browser on local files) cannot stream a video file; load it whole instead
    v.addEventListener('error', function () {
      if (replaced) return;
      if (triedBlob || !window.fetch || !window.URL || !URL.createObjectURL) { animatedImage(); return; }
      triedBlob = true;
      fetch(MP4).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(function (b) { v.src = URL.createObjectURL(new Blob([b], { type: 'video/mp4' })) + at; play(); })
        .catch(animatedImage);
    });
    v.muted = true;
    v.poster = (from && get(frame)) || FIRST;   // the picture where it continues, so the place is not empty while it loads
    function begin() {
      if (footer) started();
      v.preload = 'auto';
      v.src = MP4 + at;
      play();
      watch();
    }
    if (!window.IntersectionObserver) { begin(); return; }
    var begun = false;
    var seen = new IntersectionObserver(function (entries) {
      var visible = entries[entries.length - 1].isIntersecting;
      if (footer && begun) {
        if (v.ended || replaced) seen.disconnect();
        else if (visible) { v.currentTime = v.currentTime; play(); }   // Safari's engine may lose the position without this
        else v.pause();
        return;
      }
      if (!visible) return;
      begun = true;
      if (!footer) seen.disconnect();
      begin();
    }, { threshold: footer ? 0.6 : 0 });
    seen.observe(v);
  }

  window.ACNHS_SEAL = { start: start, startHeader: startHeader, addFooter: addFooter };
})();
