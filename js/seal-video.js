// Animated ACNHS seal: plays once and stays on its last frame. Used on login.html, admission-form.html, Student-page.html,
// hub.html (menu) and in the homepage header (index.html):
//   <video muted playsinline …></video><script src="js/seal-video.js"></script><script>ACNHS_SEAL.start(video)</script>
// Order of preference:
//   1. assets/VIDEO/acnhs-seal-gold.mp4  silent H.264 on black, blended with "screen" so the black disappears into the page
//   2. assets/VIDEO/acnhs-seal-gold.webp the same clip as an animated image, where the browser refuses to autoplay any video (Safari set to
//      "Never Auto-Play", iPhone Low Power Mode): those rules do not apply to images. About 1 MB, so only loaded when needed.
//   3. the still seal, when motion is reduced or neither can be loaded
// start(video, 'small') uses a lighter copy (144 px instead of 288) for logos shown at up to 48 px.
// startOnVisit(video, 'small') is for the homepage header: it plays on the first homepage view of a visit and when the homepage is refreshed;
// coming back to the homepage through a link shows the still seal. A click on the header logo clears the flag, so it opens the homepage and plays. The header of every other page is always still (js/site-chrome.js).
// It starts when the seal comes into view (the hub's menu is off screen on phones until it is opened).
// The clip is gold and white only (no navy inside). To replace it, make all four files again in both sizes: .mp4, .webp, -first.jpg and .png.
(function () {
  function start(v, size, stillOnly) {
    var base = 'assets/VIDEO/acnhs-seal-gold' + (size === 'small' ? '-small' : '');
    var MP4 = base + '.mp4', WEBP = base + '.webp', FIRST = base + '-first.jpg', STILL = base + '.png';
    var triedBlob = false, replaced = false;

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
      replaced = true;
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
        else if (v.currentTime || replaced) return;
        else if (v.networkState === 2) watch();   // slow connection: still downloading
        else animatedImage();
      }, 5000);
    }

    if (stillOnly || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { still(); return; }
    // Some viewers (VS Code's built-in browser on local files) cannot stream a video file; load it whole instead
    v.addEventListener('error', function () {
      if (replaced) return;
      if (triedBlob || !window.fetch || !window.URL || !URL.createObjectURL) { animatedImage(); return; }
      triedBlob = true;
      fetch(MP4).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(function (b) { v.src = URL.createObjectURL(new Blob([b], { type: 'video/mp4' })); play(); })
        .catch(animatedImage);
    });
    v.muted = true;
    v.poster = FIRST;   // the clip's own first frame, so the place is not empty while it loads
    function begin() {
      v.preload = 'auto';
      v.src = MP4;
      play();
      watch();
    }
    if (!window.IntersectionObserver) { begin(); return; }
    var seen = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      seen.disconnect();
      begin();
    });
    seen.observe(v);
  }

  function startOnVisit(v, size) {
    var KEY = 'acnhs-seal-played', played = false;
    try { played = sessionStorage.getItem(KEY) === '1'; sessionStorage.setItem(KEY, '1'); } catch (e) { /* storage blocked: plays each time */ }
    var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    start(v, size, played && !(nav && nav.type === 'reload'));
  }

  window.ACNHS_SEAL = { start: start, startOnVisit: startOnVisit };
})();
