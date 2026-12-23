/*
 * Official transcript pages: lays a transcript template out on fixed-size sheets (US Letter or A4), each with the template's
 * security frame and watermark, consistent margins, a continuation header from page 2 and a "Page X of Y" footer, and exports
 * the sheets to a PDF with one image per page at the exact paper size.
 *
 * Page breaks only fall between table rows or between blocks: table header rows are repeated on the next page, headings
 * never end a page, and blocks holding the signature, seal or verification QR are never split.
 *
 * Runs inside the transcript window written by Student-page.html (viewTranscript / downloadTranscript):
 *   <div id="txSource">…template…</div> <div id="txPages"></div>   +   ACNHS_TX.run(config)
 *
 * config: { size: 'letter'|'a4', margins: {top,right,bottom,left}, footerBottom, bilingual, student: {name,id}, code,
 *           fingerprint, title, filename, download, scale, compact }
 */
(function (root) {
  'use strict';

  var PAPER = {
    letter: { w: 816, h: 1056, name: 'letter', label: 'US Letter (8.5 × 11 in)' },
    // 297 mm is 1122.5 px: rounded up, Safari prints every page on two sheets
    a4: { w: 794, h: 1122, name: 'a4', label: 'A4 (210 × 297 mm)' }
  };
  var ATOMIC = 'tr,thead,tfoot,img,svg,canvas,p,h1,h2,h3,h4,h5,h6,li,.keep,[data-keep]';
  var UNSPLITTABLE_CONTENT = '.tx-signature,img[id^="qrcode"],img[data-acnhs-logo]';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function meaningfulChildren(node) {
    return Array.prototype.filter.call(node.childNodes, function (n) {
      return n.nodeType === 1 ? n.tagName !== 'STYLE' && n.tagName !== 'SCRIPT' : n.nodeType === 3 && n.textContent.trim();
    });
  }

  function isHeaderRow(tr) {
    if (!tr || tr.tagName !== 'TR') return false;
    var cells = tr.children;
    if (!cells.length) return false;
    for (var i = 0; i < cells.length; i++) if (cells[i].tagName !== 'TH') return false;
    return true;
  }

  function isTabular(n) {
    return !!(n && n.nodeType === 1 && (n.tagName === 'TABLE' || n.tagName === 'TBODY' || n.tagName === 'TR' || n.querySelector('table')));
  }

  // A short title that belongs with what follows it (must not be the last thing on a page)
  function headingLike(el, next) {
    if (!el || el.nodeType !== 1) return false;
    if (/^H[1-6]$/.test(el.tagName)) return true;
    if (el.tagName === 'THEAD' || el.tagName === 'CAPTION') return true;
    if (el.tagName === 'TR') return el.classList.contains('term') || isHeaderRow(el);
    if (el.classList.contains('sec-title') || el.classList.contains('term-title')) return true;
    return isTabular(next) && !el.querySelector('table') && el.getBoundingClientRect().height < 56;
  }

  // The closing line of the record ("*** END OF … ***") never starts a page on its own: it goes with the block it closes
  function keepWithPrevious(el) {
    if (!el || el.nodeType !== 1 || el.querySelector('table')) return false;
    return /\bEND OF (ACADEMIC RECORD|TRANSCRIPT|RECORD)\b/i.test(el.textContent || '') && (el.textContent || '').length < 220;
  }

  function markRepeat(el) { el.setAttribute('data-tx-repeat', ''); return el; }

  function isDataRow(tr) {
    return tr && tr.tagName === 'TR' && !isHeaderRow(tr) && !tr.classList.contains('term') && !tr.hasAttribute('data-tx-repeat');
  }

  // Term totals / GPA lines: they belong to the course rows above them
  function isSummaryRow(tr) {
    if (tr.classList.contains('sub')) return true;
    var first = tr.firstElementChild;
    var labelled = tr.querySelector('td[colspan]') || (first && !first.textContent.trim());
    return !!labelled && /\b(TOTALS?|GPA|CREDITS (EARNED|IN PROGRESS)|CUMULATIVE)\b/i.test(tr.textContent || '');
  }
  function isCourseRow(tr) { return isDataRow(tr) && !isSummaryRow(tr); }

  // Orphan/widow control for a tbody split into `shell` (stays) and `rest` (moves on): each side of the break
  // keeps at least two course rows of the term being split, and totals never go over without course rows.
  function balanceRows(shell, rest) {
    var rows = Array.prototype.slice.call(shell.children);
    var start = 0;
    for (var i = rows.length - 1; i >= 0; i--) if (rows[i].classList.contains('term')) { start = i; break; }
    var kept = rows.slice(start).filter(isCourseRow).length;
    var moving = 0, movingRows = 0;
    for (var j = 0; j < rest.length && !(rest[j].classList && rest[j].classList.contains('term')); j++) {
      if (isDataRow(rest[j])) movingRows++;
      if (isCourseRow(rest[j])) moving++;
    }
    if (!movingRows) return;
    if (kept < 2 || (moving === 0 && kept <= 2)) {
      for (var k = rows.length - 1; k >= start; k--) {
        if (rows[k].hasAttribute('data-tx-repeat') || isHeaderRow(rows[k])) break;
        rest.unshift(shell.removeChild(rows[k]));
      }
      return;
    }
    while (moving < 2 && kept > 2 && isDataRow(shell.lastElementChild)) {
      var r = shell.removeChild(shell.lastElementChild);
      if (isCourseRow(r)) { moving++; kept--; }
      rest.unshift(r);
    }
  }

  // Title of the section a table belongs to, used to label its continuation on the next page
  function continuationCaption(table, shell) {
    var prev = shell.previousElementSibling, title = '';
    if (prev && !prev.querySelector('table') && prev.getBoundingClientRect().height < 56) {
      var h = prev.querySelector('h1,h2,h3,h4,h5,h6');
      var first = prev.firstChild;
      title = (h ? h.textContent : first && first.nodeType === 3 ? first.textContent : prev.firstElementChild ? prev.firstElementChild.textContent : prev.textContent).trim();
    }
    if (!title || title.length > 120) return null;
    var src = h || prev, cs = getComputedStyle(src);
    var cap = document.createElement('caption');
    cap.style.cssText = 'caption-side:top;text-align:left;padding:0 0 4px 0;font-family:' + cs.fontFamily + ';font-size:' + cs.fontSize +
      ';font-weight:' + cs.fontWeight + ';letter-spacing:' + cs.letterSpacing + ';text-transform:' + cs.textTransform + ';color:' + cs.color;
    cap.textContent = title + ' (continued)';
    return markRepeat(cap);
  }

  // Anything other than a repeated table header counts as content on a page
  function hasContent(shell) {
    return Array.prototype.some.call(shell.children, function (c) {
      return !(c.tagName === 'THEAD' || isHeaderRow(c) || c.hasAttribute('data-tx-repeat') || c.hasAttribute('data-tx-running-header'));
    }) || Array.prototype.some.call(shell.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); });
  }

  function paginate(sourceRoot, pagesHost, cfg) {
    var paper = PAPER[cfg.size] || PAPER.letter;
    var m = cfg.margins;
    var docRoot = Array.prototype.find.call(sourceRoot.children, function (c) { return c.tagName === 'DIV'; });
    if (!docRoot) throw new Error('Transcript layout not found');

    var decorations = [], content = null;
    Array.prototype.forEach.call(docRoot.children, function (c) {
      if (c.tagName === 'STYLE') return;
      var pos = getComputedStyle(c).position;
      if (pos === 'absolute' || pos === 'fixed') decorations.push(c);
      else if (c.tagName === 'DIV') content = c;
    });
    if (!content) throw new Error('Transcript content not found');
    var fontFamily = getComputedStyle(docRoot).fontFamily;

    var pages = [];
    var page = null;

    function runningHeader() {
      var h = document.createElement('div');
      h.setAttribute('data-tx-running-header', '');
      h.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:1px solid #0f172a;' +
        'padding-bottom:5px;margin:0 0 12px 0;font-family:' + fontFamily + ';color:#0f172a;line-height:1.35';
      h.innerHTML =
        '<div style="font-size:8.5px;letter-spacing:.4px">' +
          (cfg.bilingual ? '<div style="font-family:\'Noto Serif Armenian\',serif;font-weight:700;font-size:8.5px">ՀԱՅԱՍՏԱՆԻ ԲՈՒԺՔՈՒՅՐԱԿԱՆ ԵՎ ԱՌՈՂՋԱՊԱՀԱԿԱՆ ԳԻՏՈՒԹՅՈՒՆՆԵՐԻ ՔՈԼԵՋ</div>' : '') +
          '<div style="font-weight:700;font-size:9.5px;letter-spacing:.8px">ARMENIAN COLLEGE OF NURSING &amp; HEALTH SCIENCES</div>' +
          '<div style="color:#334155">' + (cfg.bilingual ? '<span style="font-family:\'Noto Serif Armenian\',serif">Ակադեմիական տեղեկանք (շարունակություն)</span> · ' : '') +
          'Official Academic Transcript — continued</div>' +
        '</div>' +
        '<div style="text-align:right;font-size:8.5px">' +
          '<div style="font-weight:700">' + esc(cfg.student.name) + ' · ' + esc(cfg.student.id) + '</div>' +
          '<div style="font-family:\'Courier New\',Courier,monospace;font-size:8px;color:#334155">' + esc(cfg.code) + '</div>' +
        '</div>';
      return h;
    }

    function newPage() {
      var sheet = docRoot.cloneNode(false);
      sheet.removeAttribute('id');
      sheet.setAttribute('data-tx-sheet', '');
      // On the sheet itself: the PDF renderer takes the sheets out of their host
      if (pagesHost.hasAttribute('data-tx-density')) sheet.setAttribute('data-tx-density', pagesHost.getAttribute('data-tx-density'));
      var st = sheet.style;
      st.width = paper.w + 'px'; st.maxWidth = paper.w + 'px';
      st.height = paper.h + 'px'; st.minHeight = paper.h + 'px'; st.maxHeight = paper.h + 'px';
      st.padding = m.top + 'px ' + m.right + 'px ' + m.bottom + 'px ' + m.left + 'px';
      st.margin = '0'; st.boxSizing = 'border-box'; st.overflow = 'hidden'; st.position = 'relative';
      decorations.forEach(function (d) { sheet.appendChild(d.cloneNode(true)); });
      var body = content.cloneNode(false);
      sheet.appendChild(body);
      pagesHost.appendChild(sheet);
      if (pages.length) body.appendChild(runningHeader());
      var p = { sheet: sheet, body: body };
      pages.push(p);
      return p;
    }

    var reserve = 0;
    function limit() { return page.sheet.getBoundingClientRect().top + paper.h - m.bottom - reserve; }
    function fits() { return page.body.getBoundingClientRect().bottom <= limit() + 0.5; }

    function splittable(node, force) {
      if (node.nodeType !== 1) return false;
      if (node.tagName === 'TABLE' || node.tagName === 'TBODY') return true;
      if (node.matches('tr,thead,tfoot,img,svg,canvas,p,h1,h2,h3,h4,h5,h6,li')) return false;
      if (!force && (node.matches(ATOMIC) || node.querySelector(UNSPLITTABLE_CONTENT))) return false;
      var d = getComputedStyle(node).display;
      if (d !== 'block' && d !== 'flow-root' && !(force && d === 'flex' && getComputedStyle(node).flexDirection === 'column')) return false;
      var kids = meaningfulChildren(node);
      // A wrapper around a single splittable block (e.g. the continuation of a table) is split through to that block
      return kids.length > 1 || (kids.length === 1 && splittable(kids[0], force));
    }

    // The closing line goes over together with the end of the block before it: that block is laid out again with
    // room left for the closing line, and whatever no longer fits (usually its last rows) is returned
    function splitBeforeClosing(container, closing) {
      container.appendChild(closing);
      var cs = getComputedStyle(closing);
      var need = closing.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
      container.removeChild(closing);
      var prev = container.removeChild(container.lastElementChild);
      var saved = reserve;
      reserve = saved + need;
      var r = place(prev, container, false);
      reserve = saved;
      return r || container.removeChild(container.lastElementChild);
    }

    // Places node into target on the current page; returns what did not fit (null when everything fitted)
    function place(node, target, force) {
      if (node.nodeType === 1 && node.hasAttribute('data-tx-break')) { node.removeAttribute('data-tx-break'); return node; }
      target.appendChild(node);
      var canSplit = splittable(node, force);
      // A block that fits is still opened when it holds a requested break
      if (fits() && !(canSplit && node.querySelector('[data-tx-break]'))) return null;
      target.removeChild(node);
      if (!canSplit) return node;

      var shell = node.cloneNode(false);
      target.appendChild(shell);
      if (!fits()) { target.removeChild(shell); return node; }
      var kids = meaningfulChildren(node);
      for (var i = 0; i < kids.length; i++) {
        var rem = place(kids[i], shell, force);
        if (!rem) continue;
        var rest = [rem].concat(kids.slice(i + 1));
        // Keep titles with the rows or block that follow them, and the end-of-record line with the block before it
        if (rest[0] === kids[i] && keepWithPrevious(rest[0]) && shell.lastElementChild && shell.children.length > 1) {
          rest.unshift(splitBeforeClosing(shell, rest[0]));
        }
        while (shell.lastElementChild && rest[0] === kids[i] && headingLike(shell.lastElementChild, rest[0])) {
          rest.unshift(shell.removeChild(shell.lastElementChild));
        }
        if (node.tagName === 'TBODY') balanceRows(shell, rest);
        if (!hasContent(shell)) {
          // Nothing worth keeping on this page: the block is put back together whole and moves to the next page
          target.removeChild(shell);
          Array.prototype.slice.call(shell.childNodes).concat(rest).forEach(function (k) { node.appendChild(k); });
          return node;
        }
        var tail = node.cloneNode(false);
        if (node.tagName === 'TABLE') {
          var cap = shell.querySelector(':scope > caption') || continuationCaption(node, shell);
          if (cap) tail.appendChild(cap.parentNode ? cap.cloneNode(true) : cap);
          var thead = shell.querySelector(':scope > thead');
          if (thead && rest[0].tagName !== 'THEAD') tail.appendChild(markRepeat(thead.cloneNode(true)));
        } else if (node.tagName === 'TBODY') {
          var hr = shell.firstElementChild;
          if (isHeaderRow(hr) && rest[0] !== hr) tail.appendChild(markRepeat(hr.cloneNode(true)));
          var terms = shell.querySelectorAll(':scope > tr.term');
          var lastTerm = terms[terms.length - 1];
          if (lastTerm && !(rest[0].classList && rest[0].classList.contains('term'))) {
            var cont = markRepeat(lastTerm.cloneNode(true));
            var cell = cont.lastElementChild || cont;
            cell.appendChild(document.createTextNode(cfg.bilingual ? ' — continued · շարունակություն' : ' — continued'));
            tail.appendChild(cont);
          }
        }
        rest.forEach(function (k) { tail.appendChild(k); });
        return tail;
      }
      return null;
    }

    function pageIsEmpty() { return !hasContent(page.body); }
    function hasContentBefore(el) {
      for (var n = el.previousElementSibling; n; n = n.previousElementSibling) if (!n.hasAttribute('data-tx-running-header')) return true;
      return false;
    }

    page = newPage();
    var queue = meaningfulChildren(content);
    var guard = 0;
    while (queue.length && guard++ < 2000) {
      var node = queue.shift();
      var rem = place(node, page.body, false);
      if (!rem) continue;
      if (pageIsEmpty()) {
        // Taller than a whole page: split it even though it is normally kept together; failing that, place it as is
        rem = place(rem, page.body, true);
        if (rem && pageIsEmpty()) { page.body.appendChild(rem); rem = null; }
        if (!rem) continue;
      }
      var carried = [];
      if (rem === node && keepWithPrevious(node) && page.body.lastElementChild && hasContentBefore(page.body.lastElementChild)) {
        carried.unshift(splitBeforeClosing(page.body, node));
      }
      if (rem === node) {
        // A title left at the foot of the page goes over with the block it introduces
        while (page.body.lastElementChild && headingLike(page.body.lastElementChild, carried[0] || node) && hasContentBefore(page.body.lastElementChild)) {
          carried.unshift(page.body.removeChild(page.body.lastElementChild));
        }
      }
      queue.unshift.apply(queue, carried.concat([rem]));
      page = newPage();
    }

    var total = pages.length;
    pages.forEach(function (p, i) {
      var f = document.createElement('div');
      f.setAttribute('data-tx-running-footer', '');
      f.style.cssText = 'position:absolute;left:' + m.left + 'px;right:' + m.right + 'px;bottom:' + cfg.footerBottom + 'px;z-index:3;' +
        'display:flex;justify-content:space-between;align-items:baseline;gap:12px;border-top:.6px solid #94a3b8;padding-top:3px;' +
        'font-family:' + fontFamily + ';font-size:7.5px;line-height:1.3;color:#475569;white-space:nowrap';
      var pageLabel = (cfg.bilingual ? '<span style="font-family:\'Noto Serif Armenian\',serif">Էջ ' + (i + 1) + ' / ' + total + '</span> · ' : '') +
        'Page ' + (i + 1) + ' of ' + total;
      f.innerHTML =
        '<span>' + esc(cfg.student.name) + ' · ' + esc(cfg.student.id) + '</span>' +
        '<span style="font-family:\'Courier New\',Courier,monospace">' + esc(cfg.code) + (cfg.fingerprint ? ' · SHA-256 ' + esc(cfg.fingerprint.slice(0, 16)) : '') + '</span>' +
        '<span style="font-weight:700;color:#0f172a">' + pageLabel + '</span>';
      p.sheet.appendChild(f);
      p.sheet.setAttribute('data-page', String(i + 1));
    });
    return pages.map(function (p) { return p.sheet; });
  }

  // ── PDF ──────────────────────────────────────────────────────────────
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }

  // Canvas-renderer workarounds, on the sheets only (appearance unchanged)
  function prepareForCanvas(sheets, scale) {
    sheets.forEach(function (sheet) {
      Array.prototype.forEach.call(sheet.querySelectorAll('[style*="filter"]'), function (el) { el.style.filter = 'none'; });
      Array.prototype.forEach.call(sheet.querySelectorAll('img'), function (img) {
        var box = img.parentElement;
        // An image inside an inline-block box is skipped by the renderer (the QR codes)
        if (box && box !== sheet && getComputedStyle(box).display === 'inline-block') {
          box.style.display = 'block'; box.style.width = 'fit-content'; box.style.marginLeft = 'auto'; box.style.marginRight = 'auto';
        }
        // Nested opacity (watermark box + image) is not multiplied by the renderer
        var own = parseFloat(img.style.opacity);
        if (own < 1 && box && box !== sheet && parseFloat(box.style.opacity) < 1) {
          box.style.opacity = String(parseFloat(box.style.opacity) * own); img.style.opacity = '1';
        }
      });
      // Text in a framed inline-block box is lost by the renderer (the registration number)
      Array.prototype.forEach.call(sheet.querySelectorAll('div'), function (box) {
        if (!/^inline-block$/.test(getComputedStyle(box).display) || !box.querySelector('p')) return;
        var align = getComputedStyle(box.parentElement).textAlign, width = box.getBoundingClientRect().width;
        box.style.display = 'block'; box.style.boxSizing = 'border-box'; box.style.width = Math.ceil(width) + 'px';
        box.style.marginLeft = align === 'right' || align === 'center' ? 'auto' : '0';
        box.style.marginRight = align === 'center' ? 'auto' : '0';
      });
      // Script-font glyphs are placed off their baseline by the renderer: the signature is drawn at its measured baseline
      Array.prototype.forEach.call(sheet.querySelectorAll('.tx-signature'), function (el) {
        var box = el.getBoundingClientRect(), cs = getComputedStyle(el), text = el.textContent.trim();
        if (!box.width || !text) return;
        var probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        el.appendChild(probe);
        var baseline = probe.getBoundingClientRect().top - box.top;
        probe.remove();
        var range = document.createRange(); range.selectNodeContents(el);
        var tr = range.getBoundingClientRect();
        var pad = parseFloat(cs.fontSize) * 0.6;
        var c = document.createElement('canvas');
        c.width = Math.ceil((box.width + pad * 2) * scale); c.height = Math.ceil((box.height + pad * 2) * scale);
        var x = c.getContext('2d');
        x.scale(scale, scale);
        x.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        x.fillStyle = cs.color; x.textBaseline = 'alphabetic';
        x.fillText(text, pad + (tr.left - box.left), pad + baseline);
        var img = new Image();
        img.src = c.toDataURL('image/png');
        img.alt = el.getAttribute('aria-label') || text;
        img.style.cssText = 'position:absolute;left:' + (-pad) + 'px;top:' + (-pad) + 'px;width:' + (box.width + pad * 2) + 'px;height:' + (box.height + pad * 2) + 'px;max-width:none';
        el.style.position = 'relative'; el.style.height = box.height + 'px'; el.style.width = box.width + 'px';
        el.textContent = ''; el.appendChild(img);
      });
    });
  }

  async function toPdf(sheets, cfg) {
    if (typeof html2pdf === 'undefined') await loadScript('js/html2pdf.bundle.min.js');
    var paper = PAPER[cfg.size] || PAPER.letter;
    var scale = cfg.scale || 3;
    fitToWindow(1);
    window.scrollTo(0, 0);
    prepareForCanvas(sheets, scale);
    await Promise.all(Array.prototype.map.call(document.images, function (img) {
      return img.complete ? null : new Promise(function (r) { img.onload = img.onerror = r; setTimeout(r, 4000); });
    }));

    var pdf = await html2pdf().set({ margin: 0, jsPDF: { unit: 'pt', format: paper.name, orientation: 'portrait', compress: true } })
      .from('<div style="width:4px;height:4px"></div>', 'string').toPdf().get('pdf');
    var w = pdf.internal.pageSize.getWidth(), h = pdf.internal.pageSize.getHeight();
    for (var i = 0; i < sheets.length; i++) {
      var canvas = await html2pdf().set({
        margin: 0,
        html2canvas: { scale: scale, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0, logging: false },
        jsPDF: { unit: 'pt', format: paper.name, orientation: 'portrait' }
      }).from(sheets[i]).toCanvas().get('canvas');
      pdf.addPage(paper.name, 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, w, h, undefined, 'FAST');
    }
    pdf.deletePage(1);
    pdf.setProperties({
      title: cfg.title || 'Official Academic Transcript',
      subject: 'Official academic transcript · ' + (cfg.student.name || '') + ' · ' + (cfg.student.id || ''),
      author: 'Armenian College of Nursing & Health Sciences',
      creator: 'ACNHS Student Portal',
      keywords: [cfg.code, cfg.fingerprint].filter(Boolean).join(' ')
    });
    return pdf.output('blob');
  }

  function save(blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  function status(text) {
    var el = document.getElementById('txStatus');
    if (el) el.textContent = text || '';
  }

  async function fontsReady() {
    if (!document.fonts) return;
    var faces = ["400 12px 'Noto Serif Armenian'", "700 12px 'Noto Serif Armenian'", "400 32px 'Mrs Saint Delafield'", "400 12px Inter", "700 12px Inter"];
    await Promise.race([
      Promise.all(faces.map(function (f) { return document.fonts.load(f).catch(function () {}); })).then(function () { return document.fonts.ready; }),
      new Promise(function (r) { setTimeout(r, 4000); })
    ]);
  }

  var state = { sheets: null, cfg: null, busy: false };

  async function downloadPdf() {
    if (state.busy || !state.sheets) return;
    state.busy = true;
    status('Preparing PDF…');
    try {
      save(await toPdf(state.sheets, state.cfg), state.cfg.filename);
      status('');
    } catch (err) {
      console.error('Transcript PDF failed:', err);
      status('The PDF could not be created. Use Print → Save as PDF instead.');
    } finally {
      state.busy = false;
      fitToWindow();
    }
  }

  // Phones and narrow windows: the pages are scaled down to the window instead of being cut off at the left
  function fitToWindow(zoom) {
    var host = document.getElementById('txPages');
    if (!host || !state.sheets) return;
    var paper = PAPER[state.cfg.size] || PAPER.letter;
    host.style.setProperty('--tx-zoom', zoom || Math.min(1, (document.documentElement.clientWidth - 16) / paper.w));
  }

  // The last page always carries part of the record. When only closing matter (certification, fine print) is left for it, the
  // rows are set slightly tighter to bring it back (cfg.compact); if that is not enough the totals go over with it.
  function layOut(source, host, cfg) {
    var original = source.innerHTML;
    var sheets = paginate(source, host, cfg);
    var attempts = [cfg.compact && 'compact', 'totals'].filter(Boolean);
    while (sheets.length > 1 && !sheets[sheets.length - 1].querySelector('table,[data-tx-summary]') && attempts.length) {
      var attempt = attempts.shift();
      host.innerHTML = '';
      source.innerHTML = original;
      host.setAttribute('data-tx-density', attempt);
      if (attempt === 'totals') Array.prototype.forEach.call(source.querySelectorAll('[data-tx-summary]'), function (el) { el.setAttribute('data-tx-break', ''); });
      sheets = paginate(source, host, cfg);
    }
    return sheets;
  }

  async function run(cfg) {
    state.cfg = cfg;
    status('Preparing document…');
    await fontsReady();
    var source = document.getElementById('txSource');
    var host = document.getElementById('txPages');
    state.sheets = layOut(source, host, cfg);
    source.style.display = 'none';
    fitToWindow();
    window.addEventListener('resize', function () { if (!state.busy) fitToWindow(); });
    document.documentElement.setAttribute('data-pages', String(state.sheets.length));
    status('');
    if (cfg.download) await downloadPdf();
    return state.sheets;
  }

  root.ACNHS_TX = { run: run, paginate: paginate, toPdf: toPdf, downloadPdf: downloadPdf, PAPER: PAPER };
})(window);
