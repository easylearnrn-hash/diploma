/* ACNHS Word export: a native, fully editable .docx
 *
 * read()  takes the document exactly as the page preview has laid it out (same fonts, same measures, same "keep together"
 *         marks) and turns it into a list of paragraphs and tables. It looks at computed styles and positions, not at document
 *         types, so a new template needs nothing extra here.
 * build() writes that list as Office Open XML: real paragraphs, lists, tables, headers, footers and page fields. Word divides
 *         the pages itself, from the paragraph properties, so the pagination follows every later edit in Word.
 *
 * Used only by the Word button in documents.html. The PDF export does not touch this file.
 */
(function () {
  'use strict';

  const TWIPS = 15;            // 1 CSS px = 0.75 pt = 15 twips
  const EMU = 9525;            // 1 CSS px
  const MM = 96 / 25.4;        // px per mm
  const PAGE = { width: 11906, height: 16838, side: 680, top: 12 * MM, bottom: 35 * MM, header: 8 * MM };   // twips / px, see .pdf-flow-top and .pdf-flow-bottom
  const tw = px => Math.round(px * TWIPS);
  const emu = px => Math.round(px * EMU);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
  const num = v => parseFloat(v) || 0;

  /* ── Colours: Word has no transparent text or borders, so a transparent colour becomes what it looks like on white paper ── */
  function partsOf(css) {
    const m = String(css).match(/rgba?\(([^)]+)\)/), [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { color: [r, g, b].map(c => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: a };
  }
  function colorOf(css) {
    const m = String(css).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (!a) return null;
    return [r, g, b].map(c => Math.round(255 - (255 - c) * a).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /* ── Fonts: the print fonts (WOFF) are unpacked to TrueType, so Word can carry them inside the document ── */
  async function inflate(bytes, format) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unpackWoff(woff) {
    const v = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
    const count = v.getUint16(12), tables = [];
    for (let i = 0; i < count; i++) {
      const p = 44 + i * 20, offset = v.getUint32(p + 4), packed = v.getUint32(p + 8), length = v.getUint32(p + 12);
      const raw = woff.subarray(offset, offset + packed);
      tables.push({ tag: String.fromCharCode(...woff.subarray(p, p + 4)), sum: v.getUint32(p + 16), data: packed < length ? await inflate(raw, 'deflate') : raw });
    }
    tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
    const size = tables.reduce((n, t) => n + ((t.data.length + 3) & ~3), 12 + 16 * count);
    const out = new Uint8Array(size), o = new DataView(out.buffer);
    const power = Math.floor(Math.log2(count));
    o.setUint32(0, v.getUint32(4)); o.setUint16(4, count);
    o.setUint16(6, 16 << power); o.setUint16(8, power); o.setUint16(10, count * 16 - (16 << power));
    let at = 12 + 16 * count;
    tables.forEach((t, i) => {
      const p = 12 + i * 16;
      for (let k = 0; k < 4; k++) out[p + k] = t.tag.charCodeAt(k);
      o.setUint32(p + 4, t.sum); o.setUint32(p + 8, at); o.setUint32(p + 12, t.data.length);
      out.set(t.data, at);
      at += (t.data.length + 3) & ~3;
    });
    return { bytes: out, tables: Object.fromEntries(tables.map(t => [t.tag, new DataView(t.data.buffer, t.data.byteOffset, t.data.byteLength)])) };
  }

  function readCmap(v) {
    const chars = new Set();
    for (let i = 0; i < v.getUint16(2); i++) {
      const p = v.getUint32(4 + i * 8 + 4), format = v.getUint16(p);
      if (format === 12) {
        for (let g = 0; g < v.getUint32(p + 12); g++) {
          const q = p + 16 + g * 12;
          for (let c = v.getUint32(q); c <= v.getUint32(q + 4); c++) chars.add(c);
        }
      } else if (format === 4) {
        const seg = v.getUint16(p + 6) / 2;
        for (let s = 0; s < seg; s++) {
          const end = v.getUint16(p + 14 + s * 2), start = v.getUint16(p + 16 + seg * 2 + s * 2);
          const delta = v.getUint16(p + 16 + seg * 4 + s * 2), r = p + 16 + seg * 6 + s * 2, range = v.getUint16(r);
          for (let c = start; c <= end && c < 0xffff; c++) {
            if (range ? v.getUint16(r + range + (c - start) * 2) : (c + delta) & 0xffff) chars.add(c);
          }
        }
      }
    }
    return chars;
  }

  function readName(v, id) {
    const store = v.getUint16(4);
    for (let i = 0; i < v.getUint16(2); i++) {
      const p = 6 + i * 12;
      if (v.getUint16(p) !== 3 || v.getUint16(p + 6) !== id) continue;
      let text = '';
      for (let k = 0; k < v.getUint16(p + 8); k += 2) text += String.fromCharCode(v.getUint16(store + v.getUint16(p + 10) + k));
      return text;
    }
    return '';
  }

  // The same font under another family name (a new name table at the end of the file)
  function renameFont(font, family, style) {
    const names = [[1, family], [2, style], [3, family + ' ACNHS'], [4, family], [6, family.replace(/ /g, '') + '-' + style.replace(/ /g, '')]];
    const text = names.map(n => n[1]).join(''), size = 6 + names.length * 12 + text.length * 2;
    const at = font.length, bytes = new Uint8Array(at + ((size + 3) & ~3)), v = new DataView(bytes.buffer);
    bytes.set(font);
    v.setUint16(at + 2, names.length); v.setUint16(at + 4, 6 + names.length * 12);
    let offset = 0;
    names.forEach(([id, value], i) => {
      [3, 1, 0x409, id, value.length * 2, offset].forEach((n, k) => v.setUint16(at + 6 + i * 12 + k * 2, n));
      offset += value.length * 2;
    });
    for (let i = 0; i < text.length; i++) v.setUint16(at + 6 + names.length * 12 + i * 2, text.charCodeAt(i));
    for (let p = 12; p < 12 + v.getUint16(4) * 16; p += 16) {
      if (String.fromCharCode(...bytes.subarray(p, p + 4)) !== 'name') continue;
      let sum = 0;
      for (let i = at; i < bytes.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
      v.setUint32(p + 4, sum); v.setUint32(p + 8, at); v.setUint32(p + 12, size);
    }
    return bytes;
  }

  const hex = (n, len) => (n >>> 0).toString(16).toUpperCase().padStart(len, '0');
  let _faces = null;
  function loadFaces(printFonts) {
    return _faces ||= Promise.all(printFonts.map(async f => {
      const { bytes, tables } = await unpackWoff(Uint8Array.from(atob(f.data), c => c.charCodeAt(0)));
      const upm = tables.head.getUint16(18), os2 = tables['OS/2'], style = readName(tables.name, 2);
      // Word for Mac takes only the regular letters of an embedded family and draws false bold and italic ones from them.
      // Under a family name of their own the real letters are used, on Windows as well; the text itself stays "Bold".
      const family = readName(tables.name, 1), isRegular = !/bold|italic/i.test(style), own = isRegular ? family : family + ' ' + style;
      return {
        css: f.family.toLowerCase(), weight: Number(f.weight), italic: f.style === 'italic',
        name: own, family, isBold: /bold/i.test(style), isItalic: /italic/i.test(style),
        ascent: tables.hhea.getInt16(4) / upm, descent: -tables.hhea.getInt16(6) / upm,
        tallest: (os2.getUint16(74) + os2.getUint16(76)) / upm,   // the line height Word for Windows gives the font
        panose: Array.from({ length: 10 }, (_, i) => hex(os2.getUint8(32 + i), 2)).join(''),
        sig: [42, 46, 50, 54].map(o => hex(os2.getUint32(o), 8)).concat([78, 82].map(o => hex(os2.getUint32(o), 8))),
        chars: readCmap(tables.cmap), bytes, ownBytes: isRegular ? bytes : renameFont(bytes, own, style),
      };
    })).catch(e => { _faces = null; throw e; });
  }

  // Fonts every computer with Word has; only their Latin letters and common signs are relied on
  const SYSTEM = {
    arial: { name: 'Arial', ascent: 0.905, descent: 0.212, tallest: 1.15 },
    georgia: { name: 'Georgia', ascent: 0.917, descent: 0.219, tallest: 1.136 },
    'times new roman': { name: 'Times New Roman', ascent: 0.891, descent: 0.216, tallest: 1.15 },
  };
  Object.assign(SYSTEM, { helvetica: SYSTEM.arial, 'helvetica neue': SYSTEM.arial, 'sans-serif': SYSTEM.arial, serif: SYSTEM['times new roman'] });
  const isSystemChar = c => c < 0x250 || c >= 0x370 && c < 0x500 || c >= 0x2010 && c <= 0x2122;

  // The face the browser takes (CSS font matching), with the name and the bold/italic switches Word knows it by
  function matchFace(faces, family, weight, italic) {
    const own = faces.filter(f => f.css === family);
    if (!own.length) return null;
    const slanted = own.filter(f => f.italic === italic), pool = slanted.length ? slanted : own;
    const below = pool.filter(f => f.weight <= weight).sort((a, b) => b.weight - a.weight), above = pool.filter(f => f.weight >= weight).sort((a, b) => a.weight - b.weight);
    const middle = above.filter(f => f.weight <= 500);
    const face = weight >= 400 && weight <= 500 ? middle[0] || below[0] || above[0] : weight < 400 ? below[0] || above[0] : above[0] || below[0];
    return { face, name: face.name, bold: face.isBold || weight >= 600 && face.weight < 600, italic: face.isItalic || italic && !face.italic, ascent: face.ascent, descent: face.descent, tallest: face.tallest };
  }

  // A line as the style sheet has it: the browser rounds 1.5px or 0.5px to the pixels of the screen it happens to run on
  function lineWidth(el, side, computed) {
    if (!computed) return 0;
    const unit = { px: 1, pt: 4 / 3, mm: MM }, read = style => { const m = style[side] && style[side].match(/^([\d.]+)(px|pt|mm)$/); return m ? m[1] * unit[m[2]] : 0; };
    let found = 0;
    for (const tag of el.ownerDocument.querySelectorAll('style')) for (const rule of tag.sheet.cssRules) if (rule.style && rule.style[side] && el.matches(rule.selectorText)) found = read(rule.style) || found;
    found = read(el.style) || found;
    return Math.abs(found - computed) < 1 ? found || computed : computed;
  }

  /* ═════════════ Reading the laid-out document ═════════════ */
  function createReader(view, faces) {
    const styles = new WeakMap(), fontCache = new Map();
    const css = el => { let s = styles.get(el); if (!s) styles.set(el, s = view.getComputedStyle(el)); return s; };
    const lists = [], images = [];

    function fontsFor(cs) {
      const key = cs.fontFamily + '|' + cs.fontWeight + '|' + cs.fontStyle;
      let found = fontCache.get(key);
      if (!found) {
        const weight = Number(cs.fontWeight) || 400, italic = cs.fontStyle !== 'normal';
        found = cs.fontFamily.split(',').map(f => f.trim().replace(/^["']|["']$/g, '').toLowerCase()).map(name =>
          matchFace(faces, name, weight, italic) || (SYSTEM[name] && { ...SYSTEM[name], bold: weight >= 600, italic })).filter(Boolean);
        if (!found.length) found = [{ ...SYSTEM.serif, bold: weight >= 600, italic }];
        fontCache.set(key, found);
      }
      return found;
    }
    const fontFor = (fonts, code) => fonts.find(f => f.face ? f.face.chars.has(code) : isSystemChar(code)) || fonts[0];

    // Character formatting of an element's own text, everything but the font
    function look(el, extra) {
      const cs = css(el), px = num(css(/^SU[BP]$/.test(el.tagName) ? el.parentElement : el).fontSize);   // (Word makes raised letters small itself)
      return {
        size: Math.round(px * 1.5 + 1e-3), px, spacing: num(cs.letterSpacing), color: colorOf(cs.color) || '000000',
        caps: cs.textTransform === 'uppercase', underline: !!extra.underline, strike: !!extra.strike, vert: extra.vert || '',
      };
    }

    // Inline content → pieces: { text, font, … } | { br } | { image }
    function inline(nodes, parent, out = [], extra = {}) {
      const cs = css(parent), fonts = fontsFor(cs), form = look(parent, extra);
      for (const n of nodes) {
        if (n.nodeType === 3) {
          let text = n.data.replace(/[\u00ad\u200b\ufeff]/g, '');
          if (cs.textTransform === 'uppercase') text = text.toUpperCase();
          if (!/^pre/.test(cs.whiteSpace)) text = text.replace(/[ \t\n\r\f]+/g, ' ');
          const isWhole = cs.whiteSpace === 'nowrap';
          for (const ch of text) {
            const font = fontFor(fonts, ch.codePointAt(0)), last = out[out.length - 1];
            if (last && last.text !== undefined && last.font === font && last.form === form && last.isWhole === isWhole) last.text += ch;
            else out.push({ text: ch, font, form, isWhole });
          }
        } else if (n.nodeType === 1 && !isHidden(n)) {
          if (n.tagName === 'BR') { out.push({ br: true, font: fonts[0], form }); continue; }
          if (n.tagName === 'IMG') { const image = readImage(n); if (image) out.push({ image }); continue; }
          const line = css(n).textDecorationLine;
          inline(n.childNodes, n, out, {
            underline: extra.underline || /underline/.test(line), strike: extra.strike || /line-through/.test(line),
            vert: n.tagName === 'SUP' ? 'superscript' : n.tagName === 'SUB' ? 'subscript' : extra.vert,
          });
        }
      }
      return out;
    }

    function readImage(img) {
      const r = img.getBoundingClientRect();
      if (!r.width || !r.height || !img.naturalWidth) return null;
      const scale = css(img).objectFit === 'contain' ? Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight) : 0;
      const w = scale ? img.naturalWidth * scale : r.width, h = scale ? img.naturalHeight * scale : r.height;
      const image = { src: img.currentSrc || img.src, w, h, x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, alt: img.alt || '' };
      images.push(image);
      return image;
    }

    // Spaces as the browser collapses them; the trailing <br> of a block shows nothing
    function tidy(pieces) {
      let isGap = true;
      const out = [];
      const trimEnd = () => { const last = out[out.length - 1]; if (last && last.text !== undefined) { last.text = last.text.replace(/ +$/, ''); if (!last.text) { out.pop(); trimEnd(); } } };
      pieces.forEach(p => {
        if (p.br) { trimEnd(); out.push(p); isGap = true; return; }
        if (p.image) { out.push(p); isGap = false; return; }
        let text = '';
        for (const ch of p.text) { if (ch === ' ' && isGap) continue; text += ch; isGap = ch === ' '; }
        if (text) out.push({ ...p, text });
      });
      trimEnd();
      if (out.length && out[out.length - 1].br) out.pop();
      return out;
    }

    const BLOCKS = /^(P|DIV|UL|OL|LI|H[1-6]|HR|TABLE|BLOCKQUOTE|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|PRE)$/;
    const isHidden = el => el.classList.contains('pb-rep') || el.classList.contains('pb-fix') || css(el).display === 'none';
    const isBlock = n => n.nodeType === 1 && (BLOCKS.test(n.tagName) || /^(block|flex|grid|list-item|table|flow-root)$/.test(css(n).display)) && n.tagName !== 'IMG';
    const isFilled = n => n.nodeType === 3 ? !!n.data.trim() : n.nodeType === 1 && !isHidden(n) && (!!n.textContent.trim() || !!n.querySelector('img') || n.tagName === 'IMG');
    const isInlineOnly = el => ![...el.querySelectorAll('*')].some(isBlock);
    const avoids = v => /avoid/.test(v);
    const bordersOf = el => { const cs = css(el); return Object.fromEntries(['Top', 'Left', 'Bottom', 'Right'].map(s => [s.toLowerCase(), { w: cs[`border${s}Style`] === 'none' ? 0 : lineWidth(el, `border${s}Width`, num(cs[`border${s}Width`])), color: colorOf(cs[`border${s}Color`]) }])); };
    const hasBorder = b => Object.values(b).some(s => s.w && s.color);
    const contentBox = el => {
      const r = el.getBoundingClientRect(), cs = css(el);
      return { l: r.left + num(cs.borderLeftWidth) + num(cs.paddingLeft), r: r.right - num(cs.borderRightWidth) - num(cs.paddingRight), t: r.top + num(cs.borderTopWidth) + num(cs.paddingTop), b: r.bottom - num(cs.borderBottomWidth) - num(cs.paddingBottom) };
    };
    const rectsOf = nodes => {
      const range = view.document.createRange(), list = [].concat(nodes);
      range.setStartBefore(list[0]); range.setEndAfter(list[list.length - 1]);
      return [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
    };

    function roleOf(el) {
      const at = s => el.closest(s);
      if (at('.doc-sig-wrapper, .doc-signature-section')) return at('.doc-sig-heading') ? 'Signature Heading' : 'Signature Block';
      if (at('.doc-header')) return 'Letterhead';
      if (at('.doc-microtext')) return 'Microtext';
      if (at('th')) return 'Table Heading';
      if (at('td')) return 'Table Text';
      if (at('.doc-title-block')) return el.tagName === 'H1' ? 'Document Title' : 'Document Subtitle';
      if (at('.doc-section-heading')) return 'Section Heading';
      if (at('.doc-list')) return at('ol') ? 'Numbered Clause' : 'Clause List';
      if (at('li')) return at('ol') ? 'Body List Number' : 'Body List Bullet';
      if (at('.doc-letter')) return 'Letter Text';
      if (at('.doc-section')) return 'Clause Text';
      return 'Document Text';
    }

    // How much lower Word sets the letters in a line than the browser does. The browser centres them in the line height. Word sets
    // them at the bottom of an "at least" line and at 80% of an "exact" one (measured in Word, with 0.2pt for its rounding).
    function dropIn(font, px, lh, isExact) {
      const up = Math.round(font.ascent * px), down = Math.round(font.descent * px);
      return (isExact ? 0.8 * lh : lh - font.descent * px) + 0.27 - (lh + up - down) / 2;
    }

    const linesIn = el => {
      const range = view.document.createRange();
      range.selectNodeContents(el);
      let count = 0, last = null;
      for (const r of range.getClientRects()) {
        if (!r.width) continue;
        if (last && r.top < last.bottom - 2 && r.bottom > last.top + 2) { last = { top: Math.min(last.top, r.top), bottom: Math.max(last.bottom, r.bottom) }; continue; }
        count++; last = r;
      }
      return Math.max(1, count);
    };

    function paragraph(pieces, el, box, more = {}) {
      const cs = css(el);
      let form = look(el, {}), font = fontsFor(cs)[0];
      let lh = cs.lineHeight === 'normal' ? (font.ascent + font.descent) * form.px : num(cs.lineHeight);
      const big = pieces.filter(p => p.text && p.text.trim()).sort((a, b) => b.form.px - a.form.px)[0];
      if (big && big.form.px > form.px + 0.5 && isInlineOnly(el)) {   // text larger than the paragraph's own size makes its lines higher
        lh = (box.b - box.t) / linesIn(el);
        form = { ...form, px: big.form.px, size: big.form.size }; font = big.font;
      }
      const align = { center: 'center', right: 'right', end: 'right', justify: 'both' }[cs.textAlign] || 'left';
      const exact = font.tallest * form.px > lh + 0.01;
      const p = {
        type: 'p', role: roleOf(el), pieces: tidy(pieces), font, form, align, lh, l: box.l, r: box.r, t: box.t, b: Math.max(box.b, box.t + 1),
        exact, shift: dropIn(font, form.px, lh, exact),
        lines: Math.max(1, Math.round((box.b - box.t) / lh)), keepLines: avoids(cs.breakInside), ...more,
      };
      return p;
    }

    // Which paragraphs stay together: the same break rules the print style sheet gives the PDF and the preview
    const rowsOf = b => b.type === 'table' ? b.rows : [b];
    function applyBreaks(el, blocks, from) {
      const cs = css(el), added = blocks.slice(from);
      if (!added.length) return;
      if (avoids(cs.breakBefore) && blocks[from - 1]) rowsOf(blocks[from - 1]).slice(-1)[0].keepNext = true;
      if (avoids(cs.breakAfter)) rowsOf(added[added.length - 1]).slice(-1)[0].keepNext = true;
      if (avoids(cs.breakInside)) {
        const all = added.flatMap(rowsOf);
        all.forEach((b, i) => { b.keepLines = true; if (i < all.length - 1) b.keepNext = true; });
      }
      if (/^(page|column|always|left|right)$/.test(cs.breakBefore) || el.classList.contains('body-page')) added[0].pageBreak = true;
    }

    // An element's children, in order: runs of inline content become paragraphs, everything else is read by its own kind
    function flow(el, out) {
      let run = [];
      const close = () => {
        if (run.some(isFilled) || run.some(n => n.nodeName === 'BR')) {
          const box = contentBox(el), rects = run.some(isFilled) ? rectsOf(run) : [run.find(n => n.nodeName === 'BR').getBoundingClientRect()];
          const lh = num(css(el).lineHeight) || rects[0].height, mid = r => (r.top + r.bottom) / 2;
          const tops = rects.map(mid);
          box.t = Math.min(...tops) - lh / 2; box.b = Math.max(...tops) + lh / 2;
          out.push(paragraph(inline(run, el), el, box));
        }
        run = [];
      };
      [...el.childNodes].forEach(n => {
        if (n.nodeType === 8 || n.nodeType === 1 && isHidden(n)) return;
        if (isBlock(n)) { close(); block(n, out); } else run.push(n);
      });
      close();
    }

    function block(el, out) {
      const cs = css(el), from = out.length, borders = bordersOf(el), hasText = isFilled(el) || !!el.querySelector('br');
      if (el.tagName === 'IMG') { const image = imageBlock(el); if (image) out.push(image); }
      else if (el.tagName === 'TABLE') table(el, out);
      else if (/^(UL|OL)$/.test(el.tagName)) list(el, out, 0);
      else if (!hasText) {
        const side = ['top', 'bottom'].find(s => borders[s].w && borders[s].color);
        if (side) {
          const r = el.getBoundingClientRect(), w = borders[side].w, t = side === 'top' ? r.top : r.bottom - num(cs.borderBottomWidth);
          out.push({ type: 'rule', role: 'Rule', t, b: t + w, l: r.left, r: r.right, w, color: borders[side].color });
        } else {
          [...el.children].filter(n => !isHidden(n) && isBlock(n)).forEach(n => block(n, out));
        }
      } else if (/flex|grid/.test(cs.display)) row(el, out);
      else if (colorOf(cs.backgroundColor) || hasBorder(borders)) {
        out.push(boxTable([[cell(el, true)]], el.getBoundingClientRect()));
      } else if (isInlineOnly(el)) {
        const pieces = clip(el, inline(el.childNodes, el));
        out.push(paragraph(pieces, el, contentBox(el), { flowsOn: el.classList.contains('flows-on') }));
        if (/^H[1-6]$/.test(el.tagName)) out[out.length - 1].outline = Number(el.tagName[1]) - 1;
      } else flow(el, out);
      applyBreaks(el, out, from);
    }

    // One line that is cut at the edge of its box (the microtext): only what can be seen is text
    function clip(el, pieces) {
      const cs = css(el);
      if (cs.overflowX !== 'hidden' || cs.whiteSpace !== 'nowrap') return pieces;
      const edge = contentBox(el).r, walker = view.document.createTreeWalker(el, 4), range = view.document.createRange();
      let kept = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        for (let i = 0; i < n.data.length; i++) {
          range.setStart(n, i); range.setEnd(n, i + 1);
          const r = range.getBoundingClientRect();
          if (r.width && r.right > edge + 0.5) return inline([view.document.createTextNode(kept.replace(/^\s+/, ''))], el);
          kept += n.data[i];
        }
      }
      return pieces;
    }

    /* ── Rows of a flex or grid layout ── */
    function row(el, out) {
      const kids = [...el.childNodes].filter(n => n.nodeType === 1 ? !isHidden(n) && (isFilled(n) || hasBorder(bordersOf(n))) : n.nodeType === 3 && n.data.trim());
      if (!kids.length) return;
      const box = contentBox(el), rect = n => n.nodeType === 3 ? rectsOf(n).reduce((a, r) => ({ left: Math.min(a.left, r.left), right: Math.max(a.right, r.right), top: Math.min(a.top, r.top), bottom: Math.max(a.bottom, r.bottom) }), { left: 1e9, right: -1e9, top: 1e9, bottom: -1e9 }) : n.getBoundingClientRect();
      const isPlain = n => n.nodeType === 3 || isInlineOnly(n) && !hasBorder(bordersOf(n)) && !colorOf(css(n).backgroundColor) && !n.querySelector('img') && n.tagName !== 'IMG';

      if (kids.length === 1 && kids[0].nodeType === 1 && !isPlain(kids[0])) { block(kids[0], out); return; }
      if (kids.every(isPlain)) {
        // Text side by side is one paragraph with tab stops
        const pieces = [], tabs = [], first = rect(kids[0]);
        const from = n => n.nodeType === 3 ? el : n;
        let hang = 0;
        kids.forEach((n, i) => {
          if (i) {
            const r = rect(n), isRight = i === kids.length - 1 && Math.abs(r.right - box.r) < 2 && r.left - rect(kids[i - 1]).right > 12;
            tabs.push(isRight ? { at: box.r - box.l, kind: 'right' } : { at: r.left - box.l, kind: 'left' });
            if (!isRight) hang = r.left - box.l;
            pieces.push({ tab: true });
          }
          pieces.push(...tidy(inline(n.nodeType === 3 ? [n] : n.childNodes, from(n))));
        });
        const p = paragraph([], el, box, { pieces, tabs, hang });
        p.l = first.left;
        const number = kids.length === 2 && kids[0].nodeType === 1 && /^\d+\.$/.test(kids[0].textContent.trim());
        if (number) {   // a numbered article: Word counts it, so articles renumber themselves
          const marker = pieces[0];
          p.pieces = pieces.slice(2);
          p.number = { kind: 'article', value: parseInt(marker.text, 10), marker: { format: 'decimal', text: '', tail: '.', font: marker.font, form: marker.form }, l: first.left };
          p.l = box.l + hang; p.tabs = []; p.hang = 0; p.outline = 0;
        }
        if (tabs.some(t => t.kind === 'right')) {   // the letters of the row decide the line, not the empty element around it
          p.lh = box.b - box.t; p.exact = true;
          const big = pieces.filter(x => x.form).sort((a, b) => a.text.length < b.text.length ? 1 : -1)[0];
          if (big) { p.font = big.font; p.form = big.form; }
          p.shift = dropIn(p.font, p.form.px, p.lh, true);
        }
        out.push(p);
        return;
      }
      const lines = [];
      kids.forEach(n => {
        const r = rect(n), last = lines[lines.length - 1];
        if (last && r.left > last.right - 1) { last.kids.push(n); last.right = r.right; } else lines.push({ kids: [n], right: r.right });
      });
      out.push(boxTable(lines.map(l => l.kids.map(n => cell(n.nodeType === 1 ? n : el, true, n))), { ...rect(el), left: box.l, right: box.r, top: Math.min(...kids.map(n => rect(n).top)), bottom: Math.max(...kids.map(n => rect(n).bottom)) }));
    }

    function cell(el, isBox) {
      const r = el.getBoundingClientRect(), cs = css(el), content = contentBox(el), blocks = [];
      if (isBox && /flex|grid/.test(cs.display)) row(el, blocks); else if (el.tagName === 'IMG') block(el, blocks); else flow(el, blocks);
      return { l: r.left, r: r.right, t: r.top, b: r.bottom, content, blocks, borders: bordersOf(el), fill: colorOf(cs.backgroundColor), vAlign: el.tagName === 'TD' || el.tagName === 'TH' ? cs.verticalAlign : 'top', el };
    }
    function imageBlock(img) {
      const image = readImage(img), r = img.getBoundingClientRect();
      return image && { ...paragraph([], img.parentElement, { l: r.left, r: r.right, t: r.top, b: r.bottom }), pieces: [{ image }] };
    }
    function boxTable(rows, rect) {
      return {
        type: 'table', role: 'Layout', t: rect.top, b: rect.bottom, l: rect.left, r: rect.right,
        rows: rows.map(cells => {
          const t = Math.min(...cells.map(c => c.t)), b = Math.max(...cells.map(c => c.b));
          cells.forEach(c => {
            if (!hasBorder(c.borders)) { c.t = t; c.b = b; }
            if (c.borders.left.color) c.l += c.borders.left.w;   // Word draws the left line of a cell outside of it
          });
          return { cells, t, b, keepLines: true };
        }),
      };
    }

    /* ── Tables ── */
    function table(el, out) {
      const rect = el.getBoundingClientRect(), rows = [...el.rows].filter(r => !isHidden(r) && !r.closest('.pb-rep, .pb-fix') && r.cells.length);
      if (!rows.length) return;
      out.push({
        type: 'table', role: 'Data', t: rect.top, b: rect.bottom, l: rect.left, r: rect.right, isGrid: true, flowsOn: el.classList.contains('flows-on'),
        rows: rows.map(tr => {
          const r = tr.getBoundingClientRect(), isHead = !!tr.closest('thead');
          return {
            t: r.top, b: r.bottom, isHead, keepNext: isHead || avoids(css(tr).breakAfter), keepLines: r.height < 200 * MM,
            cells: [...tr.cells].map(td => ({ ...cell(td), rowSpan: td.rowSpan })),
          };
        }),
      });
    }

    /* ── Lists ── */
    const FORMATS = { decimal: 'decimal', 'decimal-leading-zero': 'decimalZero', 'lower-alpha': 'lowerLetter', 'lower-latin': 'lowerLetter', 'upper-alpha': 'upperLetter', 'upper-latin': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman' };
    const SIGNS = { disc: '\u2022', circle: '\u25e6', square: '\u25aa' };

    function list(el, out, level) {
      const items = [...el.children].filter(li => li.tagName === 'LI' && !isHidden(li)), before = out[out.length - 1];
      if (!items.length) return;
      const continues = before && before.listFlowsOn;
      const id = continues ? before.number.list : lists.push({ level }) - 1, own = lists[id];
      items.forEach((li, i) => {
        const from = out.length, lcs = css(li), pseudo = view.getComputedStyle(li, '::before'), content = pseudo.content;
        const isDrawn = content && content !== 'none' && content !== 'normal';
        if (isDrawn) readDrawnItem(li, pseudo, content, out); else flow(li, out);
        const first = out[from];
        if (!first || first.type !== 'p') return;
        const type = lcs.listStyleType, marker = isDrawn ? drawnMarker(pseudo, content) : plainMarker(li, type);
        if (marker) {
          first.number = { kind: 'list', list: id, marker, l: isDrawn ? contentBox(li).l : null };
          own.start ??= el.start || 1;
        }
        const last = out[out.length - 1];
        if (i === items.length - 1 && el.classList.contains('flows-on') && last.number) last.listFlowsOn = true;
        applyBreaks(li, out, from);
      });
    }

    // The template's own lists ("1." or a dash drawn with ::before): a flex row of [marker, text]
    function readDrawnItem(li, pseudo, content, out) {
      const nodes = [...li.childNodes].filter(isFilled);
      if (!nodes.length) return;
      const one = nodes.length === 1 && nodes[0].nodeType === 1 ? nodes[0] : null, host = one || li, box = contentBox(li);
      const rects = rectsOf(one ? [...one.childNodes].filter(isFilled) : nodes), lh = num(css(host).lineHeight), mid = r => (r.top + r.bottom) / 2;
      const left = one ? one.getBoundingClientRect().left : Math.min(...rects.map(r => r.left));
      const t = Math.min(...rects.map(mid)) - lh / 2, b = Math.max(...rects.map(mid)) + lh / 2;
      out.push(paragraph(inline(one ? one.childNodes : nodes, host), host, { l: left, r: box.r, t, b }));
    }
    function markerForm(cs) {
      const fonts = fontsFor(cs), px = num(cs.fontSize);
      return { fonts, form: { size: Math.round(px * 1.5 + 1e-3), px, spacing: num(cs.letterSpacing), color: colorOf(cs.color) || '000000' } };
    }
    function drawnMarker(cs, content) {
      const { fonts, form } = markerForm(cs), isCounter = /counter\(/.test(content);
      const text = isCounter ? '' : content.replace(/^"|"$/g, '');
      return { format: isCounter ? 'decimal' : 'bullet', text, tail: (content.match(/"([^"]*)"\s*$/) || [])[1] || '', font: fontFor(fonts, isCounter ? 49 : text.codePointAt(0)), form };
    }
    function plainMarker(li, type) {
      if (type === 'none') return null;
      const { fonts, form } = markerForm(css(li));
      if (FORMATS[type]) return { format: FORMATS[type], text: '', tail: '.', font: fontFor(fonts, 49), form, isOutside: true };
      // The browser draws the sign itself, by the height of the letters. Inter has the same round sign: 0.3125em wide, its middle 0.29em up.
      const up = Math.round(fonts[0].ascent * form.px), reach = Math.floor(up * 2 / 3), width = Math.floor((reach + 1) / 2), middle = up - 3 * (up - reach) / 2 - width / 2;
      const px = width / 0.3125, inter = matchFace(faces, 'inter', 500, false);
      return { format: 'bullet', text: SIGNS[type] || SIGNS.disc, tail: '', font: inter || fonts[0], form: { ...form, px, size: Math.round(px * 1.5), raise: Math.round((middle - 0.29 * px) * 1.5) }, hang: reach + 7 + 0.11 * px };
    }

    // The parts prepareForPages() divided for the preview (a last paragraph, a last list, a last table) are one piece again:
    // Word divides them itself
    function rejoin(blocks) {
      const out = [];
      blocks.forEach(b => {
        const last = out[out.length - 1];
        if (last && last.flowsOn && last.type === b.type) {
          if (b.type === 'p') {
            const end = last.pieces[last.pieces.length - 1];
            if (end && end.text !== undefined && !/[\s\u00a0-]$/.test(end.text)) end.text += ' ';
            last.pieces.push(...b.pieces);
            last.lines += b.lines; last.keepLines = false; last.keepNext = b.keepNext;
          } else last.rows.push(...b.rows);
          last.b = b.b; last.flowsOn = b.flowsOn;
        } else out.push(b);
      });
      return out;
    }

    // Letterhead: the header and the microtext line at the very top of a document
    function read(content) {
      const kids = [...content.children].filter(el => !isHidden(el)), head = { blocks: [], images: [], lines: [] };
      const origin = content.getBoundingClientRect();
      while (kids.length && kids[0].matches('.doc-header, .doc-microtext')) {
        const el = kids.shift(), r = el.getBoundingClientRect(), cs = css(el);
        if (el.matches('.doc-header')) {
          const from = head.blocks.length;
          row(el, head.blocks);
          head.blocks.slice(from).forEach(b => {
            b.b = r.bottom - num(cs.borderBottomWidth); b.underline = bordersOf(el).bottom;
            const line = view.getComputedStyle(el, '::after');
            if (line.content !== 'none' && colorOf(line.backgroundColor)) b.second = { gap: -num(line.bottom) - num(line.height) - b.underline.w, w: num(line.height), color: colorOf(line.backgroundColor) };
            b.rows && b.rows.forEach(rw => rw.cells.forEach(c => {   // pictures stand at their exact place on the page
              c.blocks = c.blocks.filter(p => { const pics = (p.pieces || []).filter(x => x.image); head.images.push(...pics.map(x => x.image)); return !pics.length || pics.length < p.pieces.length; });
            }));
          });
        } else block(el, head.blocks);
      }
      const body = [];
      kids.forEach(el => block(el, body));
      return { head, body: rejoin(body), origin: { l: origin.left + num(css(content).paddingLeft), t: origin.top, pageLeft: origin.left }, width: contentBox(content).r - contentBox(content).l, lists, images };
    }
    return { read, css };
  }

  // Page frame, security lines and watermark, as the print page draws them behind every page
  function readDecoration(doc) {
    const view = doc.defaultView, out = { frames: [], hatch: null, mark: null };
    doc.querySelectorAll('.pdf-frame-outer, .pdf-frame-inner').forEach(el => {
      const cs = view.getComputedStyle(el);
      out.frames.push({ inset: num(cs.left), w: lineWidth(el, 'borderTopWidth', num(cs.borderTopWidth)), ...partsOf(cs.borderTopColor) });
    });
    const svg = doc.querySelector('.pdf-security'), path = svg && svg.querySelector('path');
    if (path) {
      const lines = [...path.getAttribute('d').matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].map(m => m.slice(1).map(Number));
      out.hatch = { lines, w: num(path.getAttribute('stroke-width')), color: path.getAttribute('stroke').slice(1).toUpperCase(), alpha: num(path.getAttribute('stroke-opacity') || 1) };
    }
    const tint = doc.querySelector('.pdf-watermark .wm-tint');
    if (tint) { const cs = view.getComputedStyle(tint); out.mark = { src: tint.src, size: num(cs.width), opacity: num(cs.opacity) }; }
    return out;
  }

  /* ═════════════ Writing the Word document ═════════════ */
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"';
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

  function createWriter(model, meta) {
    const used = new Map(), styles = new Map(), abstracts = new Map(), nums = [], media = [];
    const useFont = font => {
      if (font.face) used.set(font.face, true);
      return font.name;
    };

    /* ── Character properties: a flat object, so a run only states what differs from its paragraph style ── */
    function runProps(font, form) {
      const exact = form.px * 1.5;   // half points; Word only has whole ones, the rest goes into the letter spacing
      const width = (exact - form.size) / 2 * 0.52;
      return {
        font: useFont(font), b: !!font.bold, i: !!font.italic, caps: !!form.caps, strike: !!form.strike, color: form.color,
        spacing: Math.round(form.spacing * TWIPS + width * 20), sz: form.size, raise: form.raise || 0, u: !!form.underline, vert: form.vert || '',
      };
    }
    const toggle = (tag, on) => on ? `<w:${tag}/>` : `<w:${tag} w:val="0"/>`;
    function runXml(p, base = {}) {
      const diff = k => p[k] !== base[k] && !(base[k] === undefined && !p[k]);
      let x = '';
      if (diff('font')) { const f = esc(p.font); x += `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`; }
      if (diff('b')) x += toggle('b', p.b) + toggle('bCs', p.b);
      if (diff('i')) x += toggle('i', p.i) + toggle('iCs', p.i);
      if (diff('caps')) x += toggle('caps', p.caps);
      if (diff('strike')) x += toggle('strike', p.strike);
      if (diff('color')) x += `<w:color w:val="${p.color}"/>`;
      if (diff('spacing')) x += `<w:spacing w:val="${p.spacing}"/>`;
      if (base.font === undefined) x += '<w:kern w:val="2"/>';
      if (diff('raise')) x += `<w:position w:val="${p.raise}"/>`;
      if (diff('sz')) x += `<w:sz w:val="${p.sz}"/><w:szCs w:val="${p.sz}"/>`;
      if (diff('u')) x += `<w:u w:val="${p.u ? 'single' : 'none'}"/>`;
      if (diff('vert')) x += `<w:vertAlign w:val="${p.vert || 'baseline'}"/>`;
      if (p.lang) x += `<w:lang w:val="${p.lang}" w:eastAsia="${p.lang}"/>`;
      return x;
    }

    /* ── Paragraph properties ── */
    function parXml(p, base = {}, style = '') {
      const diff = k => p[k] !== base[k] && !(base[k] === undefined && !p[k]);
      let x = style ? `<w:pStyle w:val="${style}"/>` : '';
      if (diff('keepNext')) x += toggle('keepNext', p.keepNext);
      if (diff('keepLines')) x += toggle('keepLines', p.keepLines);
      if (p.pageBreak) x += '<w:pageBreakBefore/>';
      if (!style) x += '<w:widowControl/>';
      if (p.num) x += `<w:numPr><w:ilvl w:val="${p.num.level}"/><w:numId w:val="${p.num.id}"/></w:numPr>`;
      if (p.border) x += `<w:pBdr>${p.border}</w:pBdr>`;
      if (p.tabs) x += `<w:tabs>${p.tabs}</w:tabs>`;
      const spacing = ['before', 'after'].filter(diff).map(k => `w:${k}="${p[k] || 0}"`);
      if (diff('line') || diff('rule')) spacing.push(`w:line="${p.line}" w:lineRule="${p.rule}"`);
      if (spacing.length) x += `<w:spacing ${spacing.join(' ')}/>`;
      if (diff('left') || diff('right') || diff('hanging') || p.num) x += `<w:ind w:left="${p.left || 0}" w:right="${p.right || 0}" w:hanging="${p.hanging || 0}"/>`;
      if (diff('jc')) x += `<w:jc w:val="${p.jc}"/>`;
      if (diff('outline')) x += `<w:outlineLvl w:val="${p.outline ?? 9}"/>`;
      return x;
    }

    // The first paragraph of a kind defines its Word style; the others only state what is different
    function styleFor(role, par, run) {
      if (!styles.has(role)) {
        const { pageBreak, num: _n, border, tabs, before, ...own } = par;
        styles.set(role, { id: 'ACNHS' + role.replace(/\W/g, ''), name: 'ACNHS ' + role, par: { ...own, before: 0, keepNext: role === 'Section Heading', keepLines: role === 'Section Heading' }, run: { ...run, lang: undefined } });
      }
      return styles.get(role);
    }

    const isArmenian = t => /[\u0530-\u058f\ufb13-\ufb17]/.test(t);
    function piecesXml(pieces, base) {
      return pieces.map(p => {
        if (p.tab) return '<w:r><w:tab/></w:r>';
        if (p.image) return `<w:r>${picture(p.image)}</w:r>`;
        const props = runProps(p.font, p.form);
        if (p.br) return `<w:r><w:rPr>${runXml(props, base)}</w:rPr><w:br/></w:r>`;
        if (p.field) {
          const rPr = `<w:rPr>${runXml(props, base)}</w:rPr>`;
          return `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr}<w:instrText xml:space="preserve"> ${p.field} </w:instrText></w:r><w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr}<w:t>${p.text}</w:t></w:r><w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
        }
        if (isArmenian(p.text)) props.lang = 'hy-AM';
        const rPr = runXml(props, base);
        const text = p.isWhole ? p.text.split('-').map(t => t && `<w:t xml:space="preserve">${esc(t)}</w:t>`).join('<w:noBreakHyphen/>') : `<w:t xml:space="preserve">${esc(p.text)}</w:t>`;
        return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${text}</w:r>`;
      }).join('');
    }

    /* ── Numbering ── */
    function numberingFor(b, own) {
      const n = b.number, m = n.marker, isArticle = n.kind === 'article';
      const run = runProps(m.font, m.form), key = JSON.stringify([m.format, m.text, m.tail, isArticle, run]);
      if (!abstracts.has(key)) abstracts.set(key, { id: abstracts.size, marker: m, run, isArticle, par: own });
      const abstract = abstracts.get(key);
      const list = isArticle ? (model.articles ||= { next: null }) : model.lists[n.list];
      if (isArticle ? list.next !== n.value || list.abstract !== abstract : !list.num) {
        nums.push({ id: nums.length + 1, abstract: abstract.id, start: isArticle ? n.value : list.start || 1, isBullet: m.format === 'bullet' });
        list.num = nums.length; list.abstract = abstract;
      }
      if (isArticle) list.next = n.value + 1;
      return { id: list.num, level: isArticle ? 0 : list.level || 0 };
    }

    /* ── Placing blocks: distances are taken from the preview, never guessed ── */
    const pictureOf = b => b.type === 'p' && b.pieces.length === 1 && b.pieces[0].image;
    const topOf = b => (b.t * TWIPS) - (b.type === 'p' && !pictureOf(b) ? b.shift * TWIPS : 0);
    const heightOf = b => pictureOf(b) ? pictureOf(b).h * TWIPS : b.type === 'p' && !b.pieces.some(p => p.image) ? b.lines * lineOf(b) : (b.b - b.t + (b.second ? b.underline.w + b.second.gap + b.second.w : 0)) * TWIPS;
    const lineOf = b => Math.round(b.lh * TWIPS);

    // blocks → XML. box: the text area they stand in; start: twips where the first one may begin
    function flowXml(blocks, box, start, opts = {}) {
      let at = start, x = '', afterTable = false;
      if (!blocks.length) return tiny();
      blocks.forEach((b, i) => {
        const next = blocks[i + 1], top = topOf(b);
        let before = 0;
        if (b.pageBreak) at = top;
        const gap = Math.max(0, Math.round(top - at));
        if (b.type === 'table') {
          if (i === 0 ? gap > 10 : afterTable) { x += tiny(Math.max(gap, 20)); at += Math.max(gap, 20); }
        } else if (i === 0 || afterTable) { before = gap; at += gap; }
        const end = Math.max(at, b.pageBreak ? top : at) + heightOf(b);
        let after = 0;
        if (next && b.type !== 'table' && !next.pageBreak) after = Math.max(0, Math.round(topOf(next) - end));
        if (b.type === 'table') { x += tableXml(b, box); } else x += b.type === 'rule' ? ruleXml(b, box, before, after) : paragraphXml(b, box, before, after);
        at = end + after;
        afterTable = b.type === 'table';
      });
      if (afterTable && !opts.noTail) x += tiny();
      return x;
    }
    const tiny = (height = 20, keepNext, inner = '') => `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${height}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr>${inner}</w:p>`;

    function paragraphXml(b, box, before, after) {
      const run = runProps(b.font, b.form), line = lineOf(b), isPicture = b.pieces.some(p => p.image);
      const par = {
        keepNext: !!b.keepNext, keepLines: !!b.keepLines, pageBreak: !!b.pageBreak, before, after,
        line: isPicture ? 240 : line, rule: isPicture ? 'auto' : b.exact ? 'exact' : 'atLeast',
        left: tw(b.l - box.l), right: tw(box.r - b.r), hanging: 0, jc: b.align, outline: b.outline,
      };
      if (Math.abs(par.left) < 8) par.left = 0;
      if (Math.abs(par.right) < 8) par.right = 0;
      if (b.hang) { par.left += tw(b.hang); par.hanging = tw(b.hang); }
      if (b.lines === 1 && !b.tabs?.length) {   // a line that just fits must not wrap because of a hair's breadth
        if (b.align === 'left') par.right -= 60; else if (b.align === 'right') par.left -= 60; else if (b.align === 'center') { par.left -= 60; par.right -= 60; }
      }
      if (b.tabs?.length) par.tabs = b.tabs.map(t => `<w:tab w:val="${t.kind}" w:pos="${tw(t.at) + tw(b.l - box.l)}"/>`).join('');
      if (b.number) {
        const n = b.number, m = n.marker;
        if (n.kind === 'article' && b.lines === 1) { par.left = tw(n.l - box.l); par.hanging = 0; m.isSpaced = true; }   // "9. " may become "10. " later
        else par.hanging = tw(m.hang || (m.isOutside ? 0.26 * m.form.px : b.l - n.l));
        par.num = numberingFor(b, par);
      }
      const style = styleFor(b.role, par, run);
      return `<w:p><w:pPr>${parXml(par, style.par, style.id)}<w:rPr>${runXml(run, style.run)}</w:rPr></w:pPr>${piecesXml(b.pieces, style.run)}</w:p>`;
    }

    const eighths = px => Math.max(2, Math.round(px * 6));   // border widths are eighths of a point
    const side = (name, s, space = 0) => s && s.w && s.color ? `<w:${name} w:val="single" w:sz="${eighths(s.w)}" w:space="${space}" w:color="${s.color}"/>` : `<w:${name} w:val="nil"/>`;

    function ruleXml(b, box, before, after) {
      return `<w:p><w:pPr><w:pStyle w:val="ACNHSRule"/>${b.keepNext ? '<w:keepNext/>' : ''}<w:pBdr>${side('top', b)}</w:pBdr><w:spacing w:before="${before}" w:after="${Math.max(0, after - 20)}" w:line="20" w:lineRule="exact"/><w:ind w:left="${tw(b.l - box.l) + OVERHANG}" w:right="${tw(box.r - b.r) + OVERHANG}"/></w:pPr></w:p>`;
    }

    function tableXml(b, box) {
      // Column borders: every edge of a cell, and the free room between two boxes, is a column of its own
      const edges = [];
      b.rows.forEach(r => r.cells.forEach(c => [c.l, c.r].forEach(x => { if (!edges.some(e => Math.abs(e - x) < 1.2)) edges.push(x); })));
      edges.sort((p, q) => p - q);
      const col = x => edges.findIndex(e => Math.abs(e - x) < 1.2);
      const marks = edges.map(e => tw(e - edges[0])), widths = marks.slice(1).map((m, i) => m - marks[i]);
      const open = new Map();   // cells that reach into the following rows
      let x = '';
      b.rows.forEach((r, ri) => {
        const cells = [];
        r.pad = rowPadding(b, r);
        let c = 0;
        const starts = new Map(r.cells.map(k => [col(k.l), k]));
        while (c < widths.length) {
          const span = open.get(c), own = starts.get(c);
          if (own) {
            const count = Math.max(1, col(own.r) - c);
            if (own.rowSpan > 1) open.set(c, { left: own.rowSpan - 1, count, own });
            cells.push(cellXml(own, widths, c, count, b, r, own.rowSpan > 1 ? 'restart' : ''));
            c += count;
          } else if (span) {
            cells.push(cellXml({ ...span.own, blocks: [] }, widths, c, span.count, b, r, 'continue'));
            c += span.count;
            if (!--span.left) open.delete(c - span.count);
          } else { cells.push(cellXml(null, widths, c, 1, b, r)); c++; }
        }
        // (Word counts the height of a row without the padding and the lines of its cells)
        const height = b.isGrid ? '' : `<w:trHeight w:val="${Math.max(20, tw((ri === b.rows.length - 1 ? b.b : b.rows[ri + 1].t) - r.t - r.pad.top - r.pad.bottom - ['top', 'bottom'].reduce((sum, s) => sum + Math.max(...r.cells.map(c => lineOn(c, s))), 0)))}" w:hRule="atLeast"/>`;
        x += `<w:tr><w:trPr>${r.keepLines ? '<w:cantSplit/>' : ''}${height}${r.isHead ? '<w:tblHeader/>' : ''}</w:trPr>${cells.join('')}</w:tr>`;
      });
      if (b.second) {   // the thin gold line under the letterhead
        x += `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${Math.max(10, tw(b.underline.w + b.second.gap))}" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${marks[marks.length - 1]}" w:type="dxa"/><w:gridSpan w:val="${widths.length}"/><w:tcBorders>${side('top', b.underline)}${side('bottom', b.second)}</w:tcBorders></w:tcPr>${tiny(2)}</w:tc></w:tr>`;
      }
      const first = b.isGrid && b.rows[0].cells[0].borders.top;
      const borders = first && first.w ? ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => side(s, first)).join('') : '';
      const inset = Math.max(0, ...[b.rows[0].cells[0]].map(c => c.content.l - c.l));   // the indent of a table counts from its text
      return `<w:tbl><w:tblPr>${b.isGrid ? '<w:tblStyle w:val="ACNHSTable"/>' : ''}<w:tblW w:w="${marks[marks.length - 1]}" w:type="dxa"/><w:tblInd w:w="${tw(edges[0] - box.l + inset)}" w:type="dxa"/>${borders ? `<w:tblBorders>${borders}</w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${x}</w:tbl>`;
    }

    const lineOn = (c, side) => c.borders[side].color ? c.borders[side].w : 0;
    const shiftOf = b => b && b.type === 'p' ? b.shift : 0;
    function paddingOf(table, c) {
      if (!table.isGrid) return { top: c.content.t - c.t - lineOn(c, 'top'), left: c.content.l - c.l, bottom: c.b - c.content.b - lineOn(c, 'bottom'), right: c.r - c.content.r };
      const cs = c.el.ownerDocument.defaultView.getComputedStyle(c.el);   // (half of a shared line belongs to each cell)
      return { top: num(cs.paddingTop), left: num(cs.paddingLeft), bottom: num(cs.paddingBottom), right: num(cs.paddingRight) + num(cs.borderRightWidth) };
    }
    // Word gives every cell of a row the largest padding found in it, so a row has one: what a cell needs more is space before its text.
    // The text of Word stands a little lower in its line than on the page, which the padding makes good.
    function rowPadding(table, row) {
      const cells = row.cells.filter(c => c.blocks.length);
      if (!cells.length) return { top: 0, bottom: 0 };
      return {
        top: Math.max(0, Math.min(...cells.map(c => paddingOf(table, c).top - shiftOf(c.blocks[0]) + (c.vAlign === 'middle' ? 0 : c.blocks[0].t - c.content.t)))),
        bottom: Math.max(0, Math[table.isGrid ? 'max' : 'min'](...cells.map(c => paddingOf(table, c).bottom + shiftOf(c.blocks[c.blocks.length - 1])))),
      };
    }

    function cellXml(c, widths, at, count, table, row, merge) {
      const width = widths.slice(at, at + count).reduce((p, q) => p + q, 0);
      let props = `<w:tcW w:w="${width}" w:type="dxa"/>${count > 1 ? `<w:gridSpan w:val="${count}"/>` : ''}`;
      if (merge) props += merge === 'restart' ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>';
      if (!c) return `<w:tc><w:tcPr>${props}</w:tcPr>${tiny(20, row.keepNext)}</w:tc>`;
      const isMiddle = c.vAlign === 'middle', blocks = c.blocks, first = blocks[0];
      const pad = { ...paddingOf(table, c), ...row.pad };
      const start = isMiddle && first ? topOf(first) : (c.content.t - paddingOf(table, c).top + pad.top) * TWIPS;
      if (!table.isGrid && (hasLines(c.borders))) props += `<w:tcBorders>${['top', 'left', 'bottom', 'right'].map(s => side(s, c.borders[s])).join('')}</w:tcBorders>`;
      else if (table.underline && table.rows[table.rows.length - 1] === row) props += `<w:tcBorders>${side('bottom', table.underline)}</w:tcBorders>`;
      if (c.fill) props += `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>`;
      props += `<w:tcMar>${['top', 'left', 'bottom', 'right'].map(s => `<w:${s} w:w="${Math.max(0, tw(pad[s]))}" w:type="dxa"/>`).join('')}</w:tcMar>`;
      if (isMiddle) props += '<w:vAlign w:val="center"/>'; else if (c.vAlign === 'bottom') props += '<w:vAlign w:val="bottom"/>';
      blocks.forEach(b => { if (row.keepNext) (b.type === 'table' ? b.rows : [b]).forEach(q => { q.keepNext = true; }); });
      return `<w:tc><w:tcPr>${props}</w:tcPr>${blocks.length ? flowXml(blocks, { l: c.content.l, r: c.content.r }, start) : tiny(20, row.keepNext)}</w:tc>`;
    }
    const hasLines = b => b && Object.values(b).some(s => s.w && s.color);

    /* ── Pictures and drawings ── */
    let drawingId = 1;
    function mediaFor(src) {
      let i = media.findIndex(m => m.src === src);
      if (i < 0) i = media.push({ src }) - 1;
      return `rIdImage${i + 1}`;
    }
    const picXml = (rel, w, h, name) => `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="${esc(name)}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    function picture(image) {
      const id = drawingId++;
      return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu(image.w)}" cy="${emu(image.h)}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(image.alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${picXml(mediaFor(image.src), image.w, image.h, 'Picture ' + id)}</wp:inline></w:drawing>`;
    }
    // Fixed to the page, behind the text
    function anchored(x, y, w, h, name, graphic) {
      const id = drawingId++;
      return `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="1" locked="1" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(y)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(w)}" cy="${emu(h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${esc(name)}"/><wp:cNvGraphicFramePr/>${graphic}</wp:anchor>`;
    }
    const shape = (w, h, geometry, line, x, y, name) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${anchored(x, y, w, h, name, `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>${geometry}<a:noFill/><a:ln w="${Math.round(line.w * EMU)}"><a:solidFill><a:srgbClr val="${line.color}"><a:alpha val="${Math.round(line.alpha * 100000)}"/></a:srgbClr></a:solidFill><a:miter lim="800000"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>`)}</w:drawing></mc:Choice></mc:AlternateContent></w:r>`;

    function decorationXml(decoration) {
      const W = 210 * MM, H = 297 * MM;
      let x = '';
      if (decoration.hatch) {
        // Only the part on the page, and nothing under the seal (on the page a white disc covers the lines there)
        const U = 100, R = decoration.mark ? decoration.mark.size / 2 / MM : 0;
        const seg = decoration.hatch.lines.flatMap(([x1, y1, x2, y2]) => {
          const s = (y2 - y1) / (x2 - x1), a = Math.max(0, x1), b = Math.min(210, x2), y = v => y1 + (v - x1) * s;
          if (b <= a) return [];
          const q = y(105) - 148.5, k = 1 + s * s, root = R * R * k - q * q;   // where the line meets the circle
          const cut = root > 0 ? [105 + (-q * s - Math.sqrt(root)) / k, 105 + (-q * s + Math.sqrt(root)) / k] : null;
          return (cut ? [[a, cut[0]], [cut[1], b]] : [[a, b]]).map(([m, n]) => [Math.max(a, m), Math.min(b, n)]).filter(([m, n]) => n > m).map(([m, n]) => [m, y(m), n, y(n)].map(v => Math.round(v * U)));
        });
        x += shape(W, H, `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${210 * U}" h="${297 * U}" fill="none">${seg.map(s => `<a:moveTo><a:pt x="${s[0]}" y="${s[1]}"/></a:moveTo><a:lnTo><a:pt x="${s[2]}" y="${s[3]}"/></a:lnTo>`).join('')}</a:path></a:pathLst></a:custGeom>`, { ...decoration.hatch, w: decoration.hatch.w * MM }, 0, 0, 'Security lines');
      }
      decoration.frames.forEach((f, i) => {
        const at = f.inset + f.w / 2;
        x += shape(W - 2 * at, H - 2 * at, '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', f, at, at, 'Page border ' + (i + 1));
      });
      if (decoration.mark) {
        const s = decoration.mark.size;
        x += `<w:r><w:drawing>${anchored((W - s) / 2, (H - s) / 2, s, s, 'Watermark', picXml(mediaFor('watermark:'), s, s, 'Watermark'))}</w:drawing></w:r>`;
      }
      return x;
    }

    /* ── Parts ── */
    function headerXml(first) {
      const art = decorationXml(model.decoration), { head, origin, width } = model;
      if (!first || !head.blocks.length) return `${XML}<w:hdr ${NS}>${tiny(20, false, art)}</w:hdr>`;
      const box = { l: origin.l, r: origin.l + width };
      const pictures = head.images.map(p => `<w:r><w:drawing>${anchored(p.x - origin.pageLeft, p.y - origin.t + PAGE.top, p.w, p.h, p.alt || 'Seal', picXml(mediaFor(p.src), p.w, p.h, 'Seal'))}</w:drawing></w:r>`).join('');
      const start = origin.t * TWIPS, lead = tw(PAGE.top - PAGE.header);
      const last = head.blocks[head.blocks.length - 1];
      const end = topOf(last) + heightOf(last);
      const rest = model.body.length ? Math.round(topOf(model.body[0]) - end) : 20;
      return `${XML}<w:hdr ${NS}>${tiny(lead, false, art + pictures)}${flowXml(head.blocks, box, start, { noTail: true })}${tiny(Math.max(20, rest))}</w:hdr>`;
    }

    // The same line the preview and the PDF print under every page (.page-footer in documents.html)
    function footerXml(faces) {
      const px = 12, find = (weight) => [{ ...SYSTEM.arial, bold: weight > 500, italic: false }, matchFace(faces, 'noto sans armenian', weight, false)].filter(Boolean);
      const grey = 'rgba(10,15,30,0.52)', dark = 'rgba(10,15,30,0.62)', form = c => ({ size: 18, px, spacing: 0, color: colorOf(c) });
      const pieces = [], put = (text, color = grey, weight = 400, field = '') => {
        for (const ch of text) {
          const font = find(weight).find(f => f.face ? f.face.chars.has(ch.codePointAt(0)) : isSystemChar(ch.codePointAt(0))) || find(weight)[0], last = pieces[pieces.length - 1];
          if (last && !field && !last.field && last.font.name === font.name && last.form.color === colorOf(color)) last.text += ch;
          else pieces.push({ text: ch, font, form: form(color), field });
        }
      };
      put('www.acnhs.am', dark, 700);
      const N = '\u00a0', dot = ` ${N}\u2022${N} `;
      put(`${dot}info@acnhs.am${dot}Ref:${N}${meta.refNo}`);
      if (meta.pageNumbers) { put(`${dot}${meta.labels.page}${N}`); pieces.push({ text: '1', font: find(400)[0], form: form(grey), field: 'PAGE' }); put(`${N}${meta.labels.of}${N}`); pieces.push({ text: String(meta.total || 1), font: find(400)[0], form: form(grey), field: 'NUMPAGES' }); }
      const base = runProps(find(400)[0], form(grey));
      return `${XML}<w:ftr ${NS}><w:p><w:pPr><w:pStyle w:val="Footer"/><w:pBdr>${side('top', { w: 1, color: colorOf('rgba(10,15,30,0.18)') }, 18)}</w:pBdr><w:spacing w:before="0" w:after="0" w:line="216" w:lineRule="exact"/><w:ind w:left="${OVERHANG}" w:right="${OVERHANG}"/><w:jc w:val="center"/></w:pPr>${piecesXml(pieces, {})}</w:p></w:ftr>`;
    }

    function stylesXml(base) {
      const own = [...styles.values()].map(s => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${s.id}"><w:name w:val="${s.name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${parXml(s.par, { line: 0 })}</w:pPr><w:rPr>${runXml(s.run, {}).replace('<w:kern w:val="2"/>', '')}</w:rPr></w:style>`).join('');
      return `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${runXml(base, {})}<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
        + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
        + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>'
        + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
        + '<w:style w:type="table" w:customStyle="1" w:styleId="ACNHSTable"><w:name w:val="ACNHS Table"/><w:basedOn w:val="TableNormal"/><w:qFormat/><w:tblPr><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="6" w:space="0" w:color="777777"/>`).join('') + '</w:tblBorders></w:tblPr></w:style>'
        + '<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/></w:style>'
        + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="ACNHSRule"><w:name w:val="ACNHS Rule"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:style>'
        + own + '</w:styles>';
    }

    function numberingXml() {
      const levels = a => Array.from({ length: 9 }, (_, i) => {
        const m = a.marker, isBullet = m.format === 'bullet', left = (a.par.left || 0) + i * 510;
        return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${m.format}"/>${m.isSpaced ? '<w:suff w:val="space"/>' : ''}<w:lvlText w:val="${isBullet ? esc(m.text) : '%' + (i + 1) + esc(m.tail)}"/><w:lvlJc w:val="${m.isOutside ? 'right' : 'left'}"/><w:pPr><w:ind w:left="${left}" w:hanging="${a.par.hanging}"/></w:pPr><w:rPr>${runXml(a.run, {})}</w:rPr></w:lvl>`;
      }).join('');
      return `${XML}<w:numbering ${NS}>${[...abstracts.values()].map(a => `<w:abstractNum w:abstractNumId="${a.id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels(a)}</w:abstractNum>`).join('')}${nums.map(n => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.abstract}"/>${n.isBullet ? '' : Array.from({ length: 9 }, (_, i) => `<w:lvlOverride w:ilvl="${i}"><w:startOverride w:val="${i ? 1 : n.start}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`;
    }

    /* ── The height of the text area ──
       Word divides the pages by the same rules as the preview, but a page that begins with a table has two points more room, and
       lines are rounded to the printer. Where a page is full to a hair's breadth, one line would change sides. So the pages are
       counted here for both, and the lower margin is set (within 2pt) to the middle of the range that gives the same cuts. */
    function fitBottom(first, bodyShift) {
      const items = [];
      model.body.forEach(b => {
        if (b.type !== 'table') { items.push({ t: b.t, b: b.b, lh: (b.b - b.t) / (b.lines || 1), ...b, shift: b.type === 'p' && !pictureOf(b) ? b.shift : 0, isTable: false }); return; }
        const head = b.rows.filter(r => r.isHead), headHeight = head.length ? head[head.length - 1].b - head[0].t : 0;
        b.rows.forEach((r, i) => items.push({ t: r.t, b: r.b, keepLines: true, keepNext: r.keepNext, pageBreak: !i && b.pageBreak, shift: 0, isTable: true, head: r.isHead ? 0 : headHeight }));
      });
      const area = 250 * MM;
      const cut = extra => {   // extra: null for the preview, else px taken from the text area in Word
        const breaks = [];
        let i = 0, line = 0, top = first;
        for (let page = 0; page < 1000 && i < items.length; page++) {
          const start = items[i], isWord = extra !== null, from = line ? start.t + line * start.lh : start.t;
          const offset = page ? from - (start.isTable && !line ? start.head : 0) : top;
          const room = area - (isWord ? extra + bodyShift - (page && start.isTable ? bodyShift : 0) : 0);
          let rows = start.isTable ? 1 : 0;   // (a table row is 0.08px higher in Word)
          const fits = (y, item) => y - offset + (isWord ? rows * 0.08 - item.shift : 0) <= room + 0.05;
          let j = i, k = 0;
          while (j < items.length && fits(items[j].b, items[j]) && !(items[j].pageBreak && j > i)) { rows += items[j].isTable ? 1 : 0; j++; }
          if (j >= items.length) break;
          if (!items[j].pageBreak || j === i) {
            const item = items[j], begin = j === i ? line : 0;
            if (!item.keepLines && item.lines >= 4) { k = item.lines; while (k > begin && !fits(item.t + k * item.lh, item)) k--; if (item.lines - k === 1) k--; if (k < begin + 2) k = 0; }
            if (!k) {
              while (j > i && items[j - 1].keepNext) {
                j--;
                if (!items[j].keepLines && items[j].lines >= 5) { k = items[j].lines - 3; break; }
              }
              if (j === i && !k) { while (j < items.length && (j === i || items[j - 1].keepNext)) j++; if (j >= items.length) break; }   // higher than a page: it runs on
            }
          }
          breaks.push(j + ':' + k);
          i = j; line = k;
        }
        return breaks.join(' ');
      };
      const wanted = cut(null), good = [];
      for (let e = -2.6; e <= 2.7; e += 0.1) if (cut(e) === wanted) good.push(e);
      if (!good.length) return 0;
      const runs = [[good[0], good[0]]];
      good.forEach(e => { const last = runs[runs.length - 1]; if (e - last[1] < 0.15) last[1] = e; else runs.push([e, e]); });
      const [low, high] = runs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      return low < -0.6 && high > 0.6 ? 0 : (low + high) / 2;
    }

    return { fitBottom, flowXml, headerXml, footerXml, stylesXml, numberingXml, runProps, useFont, used, media, nums };
  }

  /* ── Pictures ── */
  async function loadPicture(src) {
    const img = new Image();
    if (!/^(data|blob):/.test(src)) img.crossOrigin = 'anonymous';
    img.src = src;
    await img.decode();
    return img;
  }
  async function pngOf(img, w, h, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    draw(c);
    const blob = await new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('A picture could not be read')), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }
  // A canvas loses the colours of nearly transparent pixels when it is saved, so the faint seal is written directly
  async function encodePng(rgba, w, h) {
    const rows = new Uint8Array((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) rows.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
    const data = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const head = new Uint8Array(13), v = new DataView(head.buffer);
    v.setUint32(0, w); v.setUint32(4, h); head.set([8, 6], 8);
    const chunk = (name, body) => {
      const out = new Uint8Array(body.length + 12), o = new DataView(out.buffer);
      o.setUint32(0, body.length); out.set([...name].map(c => c.charCodeAt(0)), 4); out.set(body, 8);
      o.setUint32(body.length + 8, crc32(out.subarray(4, body.length + 8)));
      return out;
    };
    return new Uint8Array(await new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', data), chunk('IEND', new Uint8Array())]).arrayBuffer());
  }
  async function pictureBytes(src, mark) {
    if (src === 'watermark:') {
      const img = await loadPicture(mark.src), w = img.naturalWidth, h = img.naturalHeight, canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0);
      const { data: pixels } = c.getImageData(0, 0, w, h);
      c.globalAlpha = 1; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      c.globalAlpha = mark.opacity; c.drawImage(img, 0, 0);
      const { data: seen } = c.getImageData(0, 0, w, h);   // the tints the page shows: a transparent colour that gives just these on white
      for (let i = 0; i < pixels.length; i += 4) {
        const alpha = Math.ceil(pixels[i + 3] * mark.opacity);
        pixels[i + 3] = alpha;
        for (let k = 0; k < 3; k++) pixels[i + k] = alpha ? Math.max(0, Math.round(255 - (255 - seen[i + k]) * 255 / alpha)) : 255;
      }
      return { ext: 'png', bytes: await encodePng(pixels, w, h) };
    }
    const data = src.match(/^data:image\/(png|jpe?g);base64,(.*)$/s);
    if (data) return { ext: data[1] === 'png' ? 'png' : 'jpeg', bytes: Uint8Array.from(atob(data[2]), c => c.charCodeAt(0)) };
    const img = await loadPicture(src);
    return { ext: 'png', bytes: await pngOf(img, img.naturalWidth, img.naturalHeight, c => c.drawImage(img, 0, 0)) };
  }

  /* ── Package ── */
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  async function zip(files) {
    const encoder = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const [name, content] of files) {
      const raw = typeof content === 'string' ? encoder.encode(content) : content, path = encoder.encode(name), crc = crc32(raw);
      const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
      const isPacked = packed.length < raw.length, data = isPacked ? packed : raw;
      const head = new DataView(new ArrayBuffer(46));   // the central entry; the local one is a part of it
      head.setUint32(0, 0x02014b50, true); head.setUint16(4, 20, true); head.setUint16(6, 20, true); head.setUint16(8, 0x0800, true); head.setUint16(10, isPacked ? 8 : 0, true);
      head.setUint16(14, (46 << 9) | (1 << 5) | 1, true); head.setUint32(16, crc, true); head.setUint32(20, data.length, true); head.setUint32(24, raw.length, true); head.setUint16(28, path.length, true); head.setUint32(42, offset, true);
      const local = new Uint8Array(30);
      new DataView(local.buffer).setUint32(0, 0x04034b50, true);
      local.set(new Uint8Array(head.buffer, 6, 26), 4);
      parts.push(local, path, data);
      central.push(new Uint8Array(head.buffer), path);
      offset += 30 + path.length + data.length;
    }
    const end = new DataView(new ArrayBuffer(22)), size = central.reduce((n, p) => n + p.length, 0);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  // Embedded fonts are stored with their first 32 bytes mixed with a key (ECMA-376 part 4, font embedding)
  function embedFont(font, i) {
    const crc = hex(crc32(font), 8), key = `${crc}-ACA5-4E55-8153-${hex(i, 4)}${crc}`;
    const k = key.replace(/-/g, '').match(/../g).map(h => parseInt(h, 16)).reverse(), bytes = font.slice();
    for (let n = 0; n < 32; n++) bytes[n] ^= k[n % 16];
    return { key: `{${key}}`, bytes };
  }
  function fontTable(faces, bodyFamily) {
    const families = new Map(), files = [], rels = [];
    const add = (name, face, bytes) => {
      const id = files.length + 1, { key, bytes: mixed } = embedFont(bytes, id), kind = (face.isBold ? 'Bold' : '') + (face.isItalic ? 'Italic' : '') || 'Regular';
      files.push([`word/fonts/font${id}.odttf`, mixed]);
      rels.push(`<Relationship Id="rId${id}" Type="${REL}font" Target="fonts/font${id}.odttf"/>`);
      if (!families.has(name)) families.set(name, { face, embeds: {} });
      families.get(name).embeds[kind] = `<w:embed${kind} r:id="rId${id}" w:fontKey="${key}"/>`;
    };
    faces.forEach(face => add(face.name, face, face.ownBytes));
    bodyFamily.forEach(face => { if (face.isBold || !faces.includes(face)) add(face.family, face, face.bytes); });   // for text made bold in Word later
    const xml = [...families].map(([name, { face: f, embeds }]) => `<w:font w:name="${esc(name)}"><w:panose1 w:val="${f.panose}"/><w:charset w:val="00"/><w:family w:val="${/serif|playfair|garamond/.test(f.css) ? 'roman' : 'swiss'}"/><w:pitch w:val="variable"/><w:sig ${['usb0', 'usb1', 'usb2', 'usb3', 'csb0', 'csb1'].map((k, i) => `w:${k}="${f.sig[i]}"`).join(' ')}/>${['Regular', 'Bold', 'Italic', 'BoldItalic'].map(k => embeds[k] || '').join('')}</w:font>`).join('');
    return { files, rels: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`, xml: `${XML}<w:fonts ${NS}>${xml}</w:fonts>` };
  }

  /* content: the laid-out print content (one column), doc: the print page it stands in.
     This part must run without interruption: the live page cuts use the same frame. */
  function read(doc, content, faces) {
    const model = createReader(doc.defaultView, faces).read(content);
    model.decoration = readDecoration(doc);
    return model;
  }

  // meta: { refNo, pageNumbers, labels: { page, of }, total }
  async function build(model, faces, meta) {
    const w = createWriter(model, meta), { origin, width } = model;
    const bodyFont = matchFace(faces, 'noto serif armenian', 400, false), base = w.runProps(bodyFont, { px: 14.66, size: 22, spacing: 0, color: '000000' });

    // The usual line of the document decides where the text area begins, so that its letters stand exactly as on the preview
    const texts = model.body.filter(b => b.type === 'p'), weight = new Map();
    texts.forEach(b => { const s = b.shift.toFixed(2); weight.set(s, (weight.get(s) || 0) + b.lines); });
    const shift = Number(([...weight].sort((a, b) => b[1] - a[1])[0] || ['0'])[0]);
    const extra = model.body.length ? w.fitBottom(origin.t, shift) : 0;
    const top = tw(PAGE.top - shift), bottom = tw(PAGE.bottom + shift + extra);

    const firstTop = model.body.length && !model.head.blocks.length ? (origin.t - shift) * TWIPS : model.body.length ? Math.round(topRaw(model.body[0])) : 0;
    const bodyXml = w.flowXml(model.body, { l: origin.l, r: origin.l + width }, firstTop);
    const header1 = w.headerXml(true), header2 = w.headerXml(false), footer = w.footerXml(faces);
    const document = `${XML}<w:document ${NS}><w:body>${bodyXml}<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader2"/><w:headerReference w:type="first" r:id="rIdHeader1"/><w:footerReference w:type="default" r:id="rIdFooter2"/><w:footerReference w:type="first" r:id="rIdFooter1"/><w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/><w:pgMar w:top="${top}" w:right="${PAGE.side}" w:bottom="${bottom}" w:left="${PAGE.side}" w:header="${tw(PAGE.header)}" w:footer="${FOOTER_DISTANCE}" w:gutter="0"/><w:cols w:space="720"/><w:titlePg/></w:sectPr></w:body></w:document>`;
    const styles = w.stylesXml(base), fonts = fontTable([...w.used.keys()], [400, 700].map(weight => matchFace(faces, 'noto serif armenian', weight, false).face));

    const pictures = [];
    for (const [i, m] of w.media.entries()) {
      const { ext, bytes } = await pictureBytes(m.src, model.decoration.mark);
      pictures.push({ id: `rIdImage${i + 1}`, path: `media/image${i + 1}.${ext}`, bytes });
    }
    const rels = (list, xml) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join('')}${pictures.filter(p => xml.includes(`"${p.id}"`)).map(p => `<Relationship Id="${p.id}" Type="${REL}image" Target="${p.path}"/>`).join('')}</Relationships>`;
    const part = (id, type, target) => `<Relationship Id="${id}" Type="${REL}${type}" Target="${target}"/>`;
    const T = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
    const now = new Date().toISOString().replace(/\.\d+Z/, 'Z');

    const files = [
      ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/document.xml" ContentType="${T}document.main+xml"/>${['styles', 'settings', 'numbering', 'fontTable'].map(n => `<Override PartName="/word/${n}.xml" ContentType="${T}${n}+xml"/>`).join('')}${['header1', 'header2', 'footer1', 'footer2'].map(n => `<Override PartName="/word/${n}.xml" ContentType="${T}${n.slice(0, -1)}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`],
      ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${part('rId1', 'officeDocument', 'word/document.xml')}<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>${part('rId3', 'extended-properties', 'docProps/app.xml')}</Relationships>`],
      ['docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(meta.refNo)}</dc:title><dc:creator>Armenian College of Nursing &amp; Health Sciences</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`],
      ['docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><AppVersion>16.0000</AppVersion></Properties>`],
      ['word/document.xml', document],
      ['word/_rels/document.xml.rels', rels([part('rIdStyles', 'styles', 'styles.xml'), part('rIdSettings', 'settings', 'settings.xml'), part('rIdNumbering', 'numbering', 'numbering.xml'), part('rIdFonts', 'fontTable', 'fontTable.xml'), part('rIdHeader1', 'header', 'header1.xml'), part('rIdHeader2', 'header', 'header2.xml'), part('rIdFooter1', 'footer', 'footer1.xml'), part('rIdFooter2', 'footer', 'footer2.xml')], document)],
      ['word/styles.xml', styles],
      ['word/settings.xml', `${XML}<w:settings ${NS}><w:embedTrueTypeFonts/><w:hideSpellingErrors/><w:hideGrammaticalErrors/><w:defaultTabStop w:val="720"/><w:autoHyphenation w:val="0"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:doNotExpandShiftReturn/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="14"/><w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/><w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/><w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat><w:themeFontLang w:val="en-US"/><w:decimalSymbol w:val="."/><w:listSeparator w:val=","/></w:settings>`],
      ['word/numbering.xml', w.numberingXml()],
      ['word/fontTable.xml', fonts.xml],
      ['word/_rels/fontTable.xml.rels', fonts.rels],
      ['word/header1.xml', header1], ['word/_rels/header1.xml.rels', rels([], header1)],
      ['word/header2.xml', header2], ['word/_rels/header2.xml.rels', rels([], header2)],
      ['word/footer1.xml', footer], ['word/footer2.xml', footer],
      ...pictures.map(p => ['word/' + p.path, p.bytes]),
      ...fonts.files,
    ];
    return zip(files);
  }
  const topRaw = b => b.t * TWIPS - (b.type === 'p' ? b.shift * TWIPS : 0);
  const OVERHANG = 14;   // Word draws the line of a paragraph a little beyond its text
  const FOOTER_DISTANCE = 729;   // from the lower edge of the page to the lower edge of the footer line, in twips

  window.ACNHSWord = { loadFaces, read, build };
})();
