/*
 * Security artwork of the application record (pdf.html), drawn as SVG so it stays sharp at any print resolution.
 *   ACNHS_SECURITY.paper(w, h, {seed, reference, scale}) -> page background: fine-line pattern, guilloche border, microprinted frame
 *   ACNHS_SECURITY.rosette(seed) / ribbon(w, h, seed)    -> guilloche patterns; their shape follows from the seed (the document's codes)
 *   ACNHS_SECURITY.machineLines({name, reference, control, hash}) -> two 44-character lines with ICAO 7-3-1 check digits
 * All but machineLines return data: URLs.
 */
(function (root) {
  'use strict';

  var NAVY = '#0f2a4a', GOLD = '#a8862e';

  function svg(w, h, scale, content) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w * scale + '" height="' + h * scale +
      '" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + content + '</svg>');
  }

  function escapeXml(text) { return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // Same seed, same numbers (FNV-1a + mulberry32)
  function random(seed) {
    var h = 2166136261;
    for (var i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    return function () {
      h = (h + 0x6D2B79F5) | 0;
      var t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function path(points, closed) {
    return 'M' + points.map(function (p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join('L') + (closed ? 'Z' : '');
  }

  function rosetteCurves(cx, cy, radius, next, layers, width) {
    var petals = 9 + Math.floor(next() * 8), second = petals + 4 + Math.floor(next() * 7), turn = next() * Math.PI;
    var out = '';
    for (var k = 0; k < layers; k++) {
      var points = [], shift = k / layers * Math.PI * 2;
      for (var i = 0; i < 360; i++) {
        var a = i / 360 * Math.PI * 2;
        var r = radius * (0.76 + 0.15 * Math.cos(petals * a + shift + turn) + 0.09 * Math.cos(second * a - shift));
        points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      out += '<path d="' + path(points, true) + '" stroke="' + (k % 2 ? GOLD : NAVY) + '" stroke-width="' + width + '"/>';
    }
    return out;
  }

  function rosette(seed) {
    return svg(120, 120, 4, '<g fill="none" stroke-opacity=".5">' + rosetteCurves(60, 60, 59, random('rosette' + seed), 8, 0.35) + '</g>');
  }

  function ribbon(w, h, seed) {
    var next = random('ribbon' + seed);
    var waves = 3 + Math.floor(next() * 3), detail = 11 + Math.floor(next() * 7), turn = next() * Math.PI * 2;
    var out = '', lines = 22;
    for (var k = 0; k < lines; k++) {
      var points = [], t = k / (lines - 1) * 2 - 1;
      for (var x = 0; x <= w; x += 3) {
        var a = x / w * Math.PI * 2;
        var y = h / 2 + h * 0.45 * (t * Math.cos(waves * a / 2 + turn) * 0.8 + 0.2 * Math.sin(detail * a + t * 3 + turn));
        points.push([x, y]);
      }
      out += '<path d="' + path(points) + '" stroke="' + (k % 2 ? GOLD : NAVY) + '"/>';
    }
    return svg(w, h, 3, '<g fill="none" stroke-width=".45" stroke-opacity=".22">' + out + '</g>');
  }

  function paper(w, h, options) {
    var narrow = w < 700;
    var edge = narrow ? 7 : 22, band = narrow ? 10 : 14;
    var inner = edge + band + 4, gap = 4.6;
    var text = escapeXml('ARMENIAN COLLEGE OF NURSING & HEALTH SCIENCES · OFFICE OF ADMISSIONS · REPUBLIC OF ARMENIA · ' + (options.reference ? options.reference + ' · ' : ''));

    function wave(id, tile) {
      var m = band / 2, q = band / 4, l = tile / 4;
      function curve(offset, amplitude, color) {
        var c = offset;
        return '<path d="M0 ' + c + 'Q' + l + ' ' + (c + amplitude) + ' ' + 2 * l + ' ' + c + 'T' + 4 * l + ' ' + c + '" stroke="' + color + '"/>';
      }
      return '<pattern id="' + id + '" width="' + tile + '" height="' + band + '" patternUnits="userSpaceOnUse"><g fill="none" stroke-width=".65">' +
        curve(m, m * 1.8, NAVY) + curve(m, -m * 1.8, NAVY) + curve(q, m, GOLD) + curve(band - q, -m, GOLD) + curve(m, m * 0.8, GOLD) + curve(m, -m * 0.8, NAVY) + '</g></pattern>';
    }
    // Whole number of waves on each side; every strip is drawn from its own origin
    var acrossTile = (w - 2 * edge) / Math.round((w - 2 * edge) / 28), downTile = (h - 2 * edge) / Math.round((h - 2 * edge) / 28);
    function strip(transform, length, id) {
      return '<rect width="' + length + '" height="' + band + '" fill="url(#' + id + ')" transform="' + transform + '"/>';
    }
    function micro(transform, length) {
      var line = '';
      while (line.length * 1.5 < length) line += text;
      return '<g transform="' + transform + '"><svg width="' + length + '" height="4" overflow="hidden"><text x="0" y="2.8" xml:space="preserve">' + line + '</text></svg></g>';
    }
    var iw = w - 2 * inner, ih = h - 2 * inner;
    var corners = [[edge + band / 2, edge + band / 2], [w - edge - band / 2, edge + band / 2], [edge + band / 2, h - edge - band / 2], [w - edge - band / 2, h - edge - band / 2]];
    var medallion = band * 0.95;

    return svg(w, h, options.scale || 1,
      '<defs><pattern id="p" width="44" height="44" patternUnits="userSpaceOnUse"><g fill="none" stroke="' + NAVY + '" stroke-opacity=".055" stroke-width=".6">' +
        '<circle cx="22" cy="22" r="20"/><circle r="20"/><circle cx="44" r="20"/><circle cy="44" r="20"/><circle cx="44" cy="44" r="20"/></g></pattern>' +
        wave('h', acrossTile) + wave('v', downTile) + '</defs>' +
      '<rect width="' + w + '" height="' + h + '" fill="#fffefa"/><rect width="' + w + '" height="' + h + '" fill="url(#p)"/>' +
      strip('translate(' + edge + ' ' + edge + ')', w - 2 * edge, 'h') + strip('translate(' + edge + ' ' + (h - edge - band) + ')', w - 2 * edge, 'h') +
      strip('translate(' + (edge + band) + ' ' + edge + ') rotate(90)', h - 2 * edge, 'v') + strip('translate(' + (w - edge) + ' ' + edge + ') rotate(90)', h - 2 * edge, 'v') +
      '<g fill="none">' + corners.map(function (c) {
        return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + medallion + '" fill="#fffefa" stroke="' + NAVY + '" stroke-width=".6"/>' + rosetteCurves(c[0], c[1], medallion - 1, random('corner' + options.seed), 5, 0.4);
      }).join('') + '</g>' +
      '<g fill="none"><rect x="' + inner + '" y="' + inner + '" width="' + iw + '" height="' + ih + '" stroke="' + NAVY + '" stroke-opacity=".6"/>' +
        '<rect x="' + (inner + gap) + '" y="' + (inner + gap) + '" width="' + (iw - 2 * gap) + '" height="' + (ih - 2 * gap) + '" stroke="' + GOLD + '" stroke-opacity=".8" stroke-width=".5"/></g>' +
      '<g font-family="Helvetica,Arial,sans-serif" font-size="2.7" fill="' + NAVY + '">' +
        micro('translate(' + (inner + gap) + ' ' + (inner + 0.4) + ')', iw - 2 * gap) +
        micro('translate(' + (inner + gap) + ' ' + (h - inner - gap + 0.4) + ')', iw - 2 * gap) +
        micro('translate(' + (inner + gap - 0.4) + ' ' + (inner + gap) + ') rotate(90)', ih - 2 * gap) +
        micro('translate(' + (w - inner - 0.4) + ' ' + (inner + gap) + ') rotate(90)', ih - 2 * gap) + '</g>');
  }

  // ── Machine-readable lines ─────────────────────────────────────────────

  function machineText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '<').replace(/^<+|<+$/g, '');
  }
  function checkDigit(text) {
    var weights = [7, 3, 1], sum = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      sum += (c === '<' ? 0 : c <= '9' ? +c : c.charCodeAt(0) - 55) * weights[i % 3];
    }
    return String(sum % 10);
  }
  function fill(text, length) { return (text + '<'.repeat(length)).slice(0, length); }

  function machineLines(codes) {
    var second = fill(machineText(codes.reference).replace(/</g, ''), 21), control = fill(machineText(codes.control).replace(/</g, ''), 14);
    var body = second + checkDigit(second) + control + checkDigit(control);
    var hash = fill(machineText(codes.hash).replace(/^SHA256</, ''), 6);
    return [fill('AR<ACNHS<<' + machineText(codes.name), 44), body + hash + checkDigit(body + hash)];
  }

  root.ACNHS_SECURITY = { paper: paper, rosette: rosette, ribbon: ribbon, machineLines: machineLines };
})(typeof window !== 'undefined' ? window : this);
