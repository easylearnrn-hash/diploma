/*
 * QR codes drawn in the browser (js/qrcode.min.js) instead of being downloaded from api.qrserver.com:
 * instant, works offline, and the image is same-origin so the PDF renderer can always draw it.
 *   ACNHS_QR.dataUrl(text, px) -> 'data:image/png;base64,…'  ('' when the library is missing; callers fall back to the remote image)
 *   ACNHS_QR.remoteUrl(text, px) -> api.qrserver.com URL (fallback only)
 */
(function (root) {
  'use strict';
  var cache = {};

  function dataUrl(text, px) {
    if (!text || typeof root.QRCode === 'undefined') return '';
    // Drawn large and scaled down by the page, so the modules stay sharp in print and in PDFs
    var size = Math.max(256, Math.min(1024, Math.round((px || 128) * 4)));
    var key = size + '|' + text;
    if (cache[key]) return cache[key];
    var holder = document.createElement('div');
    try {
      new root.QRCode(holder, {
        text: String(text), width: size, height: size,
        colorDark: '#000000', colorLight: '#ffffff', correctLevel: root.QRCode.CorrectLevel.M
      });
      var canvas = holder.querySelector('canvas');
      var out = canvas ? canvas.toDataURL('image/png') : ((holder.querySelector('img') || {}).src || '');
      if (out) cache[key] = out;
      return out;
    } catch (e) {
      console.warn('Local QR generation failed:', e && e.message);
      return '';
    }
  }

  function remoteUrl(text, px) {
    var s = Math.round(px || 128);
    return 'https://api.qrserver.com/v1/create-qr-code/?size=' + s + 'x' + s + '&margin=0&data=' + encodeURIComponent(text);
  }

  root.ACNHS_QR = { dataUrl: dataUrl, remoteUrl: remoteUrl };
})(typeof window !== 'undefined' ? window : this);
