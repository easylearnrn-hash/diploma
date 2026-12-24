// Animated ACNHS seal: plays once and stays on its last frame. Used on login.html, admission-form.html and Student-page.html:
//   <video muted playsinline …></video><script src="js/seal-video.js"></script><script>ACNHS_SEAL.start(video)</script>
// Order of preference:
//   1. assets/VIDEO/acnhs-seal.mp4  silent H.264 on black, blended with "screen" so the black disappears into the page
//   2. assets/VIDEO/acnhs-seal.webp the same clip as an animated image, where the browser refuses to autoplay any video (Safari set to
//      "Never Auto-Play", iPhone Low Power Mode): those rules do not apply to images. About 1 MB, so only loaded when needed.
//   3. the still seal, when motion is reduced or neither can be loaded
// start(video, 'acnhs-seal-clear') plays the version without the navy inside (gold and white only, the page shows through).
// A named version has its own four files: .mp4, .webp, -first.jpg and .png (still).
(function () {
  function start(v, version) {
    var base = 'assets/VIDEO/' + (version || 'acnhs-seal');
    var MP4 = base + '.mp4', WEBP = base + '.webp', FIRST = base + '-first.jpg';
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
      img.src = version ? base + '.png' : window.ACNHS_LOGO_DATA_URL || 'assets/acnhs-seal.png';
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

    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { still(); return; }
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
    v.preload = 'auto';
    v.src = MP4;
    play();
    watch();
  }

  window.ACNHS_SEAL = { start: start };
})();
