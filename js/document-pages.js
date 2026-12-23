/*
 * A4 page layout for application documents (pdf.html, the admin "Print Application" PDF and the enrollment questionnaire).
 *
 * paginate(cfg)  lays blocks out on fixed A4 sheets by measuring them: nothing is cut, and the number of pages follows from the
 *                content. Breaks fall between table rows, between lines of a text, or between rows of a grid; section headings
 *                stay with their content and are repeated on the next page, table column headers too.
 * toPdf(cfg)     turns the sheets into a PDF, one high-resolution image per page at the exact paper size.
 *
 * The page furniture (letterhead, running header, footer, frame, watermark) belongs to each document: cfg.createPage(index)
 * returns { sheet, body }, where body is the box the content must stay inside (its height is the printable area of that page).
 *
 * cfg: {
 *   host        element the sheets are added to (it must be laid out, not display:none)
 *   blocks      elements in reading order; they are moved into the sheets
 *   createPage  function (index) -> { sheet, body }
 *   finishPage  function (page, number, total)            page numbering
 *   closing     { block, pinned, carry, carryMax, tightClass }  last block; pinned is placed right after the body of the same page
 *   rules       { section, heading, grid, atomic, keepNext, keepWhole, splitRowOver }
 *   markContinued function (headingClone)                 label of a repeated section heading
 * }
 */
(function (root) {
  'use strict';

  var A4 = { w: 794, h: 1123 };
  var DEFAULT_RULES = {
    section: '.gov-section',
    heading: '.gov-section__header',
    grid: '.gov-documents-grid',
    atomic: 'img,svg,canvas,tr,.gov-signatures,.gov-seal',
    keepNext: 'h1,h2,h3,h4,h5,h6',
    groupRow: null,      // title rows inside a table
    keepWhole: 190,      // a section lower than this is not divided
    splitRowOver: 150    // a table row higher than this may be divided between two lines of its text
  };

  function list(nodes) { return Array.prototype.slice.call(nodes); }

  function paginate(cfg) {
    var doc = cfg.host.ownerDocument;
    var win = doc.defaultView;
    var rules = Object.assign({}, DEFAULT_RULES, cfg.rules || {});
    var pages = [];
    var page = null;

    function css(el) { return win.getComputedStyle(el); }
    function box(el) { return el.getBoundingClientRect(); }
    function matches(el, selector) { return !!selector && el.matches(selector); }
    function hidden(el) { return css(el).display === 'none'; }

    function newPage() {
      page = cfg.createPage(pages.length);
      if (!page.sheet.isConnected) cfg.host.appendChild(page.sheet);
      pages.push(page);
    }

    function limit() { return box(page.body).bottom; }
    function fits() {
      var last = page.body.lastElementChild;
      return !last || box(last).bottom <= limit() + 0.5;
    }

    // Space taken below a text by the padding and borders of the boxes around it
    function chromeBelow(el) {
      var sum = 0;
      for (var n = el; n && n !== page.body; n = n.parentElement) {
        var c = css(n);
        sum += (parseFloat(c.paddingBottom) || 0) + (parseFloat(c.borderBottomWidth) || 0);
      }
      return sum;
    }

    // ── Text: divided between two lines ──────────────────────────────────

    function isText(el) {
      return !!el.textContent.trim() && list(el.children).every(function (c) { return css(c).display.indexOf('inline') === 0 && !c.querySelector('img,svg,canvas'); });
    }

    function linesOf(el) {
      var range = doc.createRange();
      range.selectNodeContents(el);
      var lines = [];
      list(range.getClientRects()).filter(function (r) { return r.height > 0; }).sort(function (a, b) { return a.top - b.top; }).forEach(function (r) {
        var mid = (r.top + r.bottom) / 2;
        var line = lines[lines.length - 1];
        if (line && mid < line.bottom) { line.bottom = Math.max(line.bottom, r.bottom); line.top = Math.min(line.top, r.top); }
        else lines.push({ top: r.top, bottom: r.bottom });
      });
      return lines;
    }

    // Where to divide so that the first part ends above maxBottom, with at least two lines on each side; null when impossible
    function findBreak(el, maxBottom) {
      var lines = linesOf(el);
      if (!lines.length) return null;
      // The measured boxes are those of the letters: half of the extra line spacing comes below them
      var spacing = Math.max(0, ((parseFloat(css(el).lineHeight) || 0) - (lines[0].bottom - lines[0].top)) / 2);
      var kept = lines.filter(function (l) { return l.bottom + spacing <= maxBottom; }).length;
      if (lines.length - kept < 2) kept = lines.length - 2;

      var texts = [], total = 0;
      var walker = doc.createTreeWalker(el, 4 /* text nodes */);
      while (walker.nextNode()) { texts.push({ node: walker.currentNode, start: total }); total += walker.currentNode.length; }
      function at(index) {
        for (var i = texts.length - 1; i >= 0; i--) if (index >= texts[i].start) return { node: texts[i].node, offset: index - texts[i].start };
      }
      var range = doc.createRange();
      function startOfLine(number) {
        var top = lines[number].top;
        function reached(index) {
          for (; index < total; index++) { // characters without a box (collapsed spaces) take the position of the next one
            var p = at(index);
            range.setStart(p.node, p.offset);
            range.setEnd(p.node, p.offset + 1);
            var rects = range.getClientRects();
            if (rects.length) { var r = rects[rects.length - 1]; return (r.top + r.bottom) / 2 >= top; }
          }
          return true;
        }
        var lo = 0, hi = total;
        while (lo < hi) { var mid = (lo + hi) >> 1; if (reached(mid)) hi = mid; else lo = mid + 1; }
        return lo;
      }
      var all = texts.map(function (t) { return t.node.data; }).join('');
      var keepsLineBreaks = /^(pre|break-spaces)/.test(css(el).whiteSpace);
      function startsParagraph(number) {
        return number >= lines.length || number === 0 || (keepsLineBreaks && /\n[ \t]*$/.test(all.slice(0, startOfLine(number))));
      }
      // Neither the first nor the last line of a paragraph is left alone on a page
      while (kept >= 2 && !startsParagraph(kept) && (startsParagraph(kept + 1) || startsParagraph(kept - 1))) kept--;
      if (kept < 2) return null;
      var index = startOfLine(kept);
      return index > 0 && index < total ? at(index) : null;
    }

    function divideText(el, where) {
      var range = doc.createRange();
      range.setStart(where.node, where.offset);
      range.setEnd(el, el.childNodes.length);
      var tail = el.cloneNode(false);
      tail.appendChild(range.extractContents());

      var headEnd = lastText(el), tailStart = firstText(tail);
      var insideParagraph = !/\n\s*$/.test(headEnd ? headEnd.data : '') && !/^\s*\n/.test(tailStart ? tailStart.data : '') &&
        !(el.lastElementChild && el.lastElementChild.tagName === 'BR' && !(el.lastChild.nodeType === 3 && el.lastChild.data.trim()));
      if (headEnd) headEnd.data = headEnd.data.replace(/\s+$/, '');
      if (tailStart) tailStart.data = tailStart.data.replace(/^\s+/, '');

      // The last line on the page is not the end of the paragraph: it stays justified like the others
      if (insideParagraph && css(el).textAlign === 'justify') {
        el.style.height = box(el).height + 'px';
        var filler = doc.createElement('span');
        filler.style.cssText = 'display:inline-block;width:100%;height:0';
        el.appendChild(filler);
      }
      return tail;
    }
    function lastText(el) { var w = doc.createTreeWalker(el, 4), n = null; while (w.nextNode()) if (w.currentNode.length) n = w.currentNode; return n; }
    function firstText(el) { var w = doc.createTreeWalker(el, 4); while (w.nextNode()) if (w.currentNode.length) return w.currentNode; return null; }

    function splitText(el) {
      var where = findBreak(el, limit() - chromeBelow(el));
      return where ? divideText(el, where) : null;
    }

    // ── Tables: divided between rows, a very high row between its lines ──

    function splitRow(row) {
      var below = chromeBelow(row.parentElement);
      var cells = list(row.cells);
      var plan = cells.map(function (cell) {
        var c = css(cell);
        var top = box(cell).top + parseFloat(c.paddingTop) + parseFloat(c.borderTopWidth);
        var bottom = limit() - below - parseFloat(c.paddingBottom) - parseFloat(c.borderBottomWidth) - 1;
        var lines = linesOf(cell);
        if (!lines.length || lines[lines.length - 1].bottom - lines[0].top <= bottom - top) return { whole: true };
        if (!isText(cell)) return null;
        // Vertically centred cells: compare with where the text starts once the row is divided
        return { where: findBreak(cell, bottom + (lines[0].top - top)) };
      });
      if (plan.some(function (p) { return !p || (!p.whole && !p.where); })) return null;
      var tail = row.cloneNode(false);
      cells.forEach(function (cell, i) {
        if (!plan[i].whole) { tail.appendChild(divideText(cell, plan[i].where)); return; }
        var copy = cell.cloneNode(i === 0);
        if (i === 0 && copy.textContent.trim() && !copy.hasAttribute('data-continued')) {
          copy.setAttribute('data-continued', '');
          copy.appendChild(doc.createTextNode(' (continued)'));
        }
        tail.appendChild(copy);
      });
      return tail;
    }

    function isColumnHeader(row) { return row.cells.length > 1 && list(row.cells).every(function (c) { return c.tagName === 'TH'; }); }

    // The rows of a continued table keep the column widths of the first part
    function columnWidths(table) {
      var columns = table.querySelector(':scope > colgroup');
      if (columns) return columns.cloneNode(true);
      var row = list(table.rows).find(function (r) { return list(r.cells).every(function (c) { return c.colSpan === 1; }); });
      if (!row) return null;
      var group = doc.createElement('colgroup');
      var width = box(table).width;
      list(row.cells).forEach(function (c) {
        var col = doc.createElement('col');
        col.style.width = (box(c).width / width * 100).toFixed(3) + '%';
        group.appendChild(col);
      });
      return group;
    }

    function splitTable(table, force) {
      var body = table.tBodies[0];
      if (!body) return null;
      var widths = columnWidths(table);
      var all = list(body.rows);
      var header = table.tHead ? [] : all.filter(function (r, i) { return i === 0 && isColumnHeader(r); });
      var rows = all.slice(header.length);
      var heights = rows.map(function (r) { return box(r).height; });
      rows.forEach(function (r) { r.remove(); });

      var rest = null, divided = false, placed = 0;
      for (var i = 0; i < rows.length; i++) {
        body.appendChild(rows[i]);
        if (fits()) { placed++; continue; }
        var part = heights[i] > rules.splitRowOver || (force && i === 0) ? splitRow(rows[i]) : null;
        if (part) { divided = true; rest = [part].concat(rows.slice(i + 1)); }
        else { rows[i].remove(); rest = rows.slice(i); }
        break;
      }
      if (!rest) return null;

      if (!divided) {
        // No single short row left behind or sent on alone
        if (rest.length === 1 && placed >= 3 && heights[placed] < 80) rest.unshift(body.removeChild(body.lastElementChild));
        else if (placed === 1 && !force && heights[0] < 80) placed = 0;
        // A title row stays with the rows it introduces
        while (rules.groupRow && placed && body.lastElementChild && matches(body.lastElementChild, rules.groupRow)) { rest.unshift(body.removeChild(body.lastElementChild)); placed--; }
        if (!placed) { rows.forEach(function (r) { body.appendChild(r); }); return null; }
      }

      var tail = table.cloneNode(false);
      if (widths) tail.appendChild(widths);
      if (table.tHead) tail.appendChild(table.tHead.cloneNode(true));
      var tailBody = body.cloneNode(false);
      header.forEach(function (r) { tailBody.appendChild(r.cloneNode(true)); });
      rest.forEach(function (r) { tailBody.appendChild(r); });
      tail.appendChild(tailBody);
      return tail;
    }

    // ── Containers ───────────────────────────────────────────────────────

    function splitGrid(grid) {
      var items = list(grid.children);
      var tops = items.map(function (el) { return Math.round(box(el).top); });
      items.forEach(function (el) { el.remove(); });
      var i = 0;
      for (; i < items.length; i++) { grid.appendChild(items[i]); if (!fits()) break; }
      while (i > 0 && tops[i - 1] === tops[i]) i--; // the whole row moves on
      items.slice(i).forEach(function (el) { el.remove(); });
      if (i === 0) { items.forEach(function (el) { grid.appendChild(el); }); return null; }
      var tail = grid.cloneNode(false);
      items.slice(i).forEach(function (el) { tail.appendChild(el); });
      return tail;
    }

    function splitBlock(node, force) {
      var kids = list(node.children);
      kids.forEach(function (k) { k.remove(); });
      var rest = null, moved = null;
      for (var i = 0; i < kids.length; i++) {
        var rem = place(kids[i], node, force);
        if (rem) { rest = [rem].concat(kids.slice(i + 1)); moved = rem === kids[i]; break; }
      }
      if (!rest) return null;
      var isHeading = function (el) { return matches(el, rules.heading) || matches(el, rules.keepNext); };
      if (moved) while (node.lastElementChild && isHeading(node.lastElementChild)) rest.unshift(node.removeChild(node.lastElementChild));
      if (!node.children.length) { rest.forEach(function (k) { node.appendChild(k); }); return null; }
      var tail = node.cloneNode(false);
      rest.forEach(function (k) { tail.appendChild(k); });
      return tail;
    }

    function splitSection(section, force) {
      if (!force && box(section).height < rules.keepWhole) return null;
      var headings = list(section.children).filter(function (c) { return matches(c, rules.heading); });
      var tail = splitBlock(section, force);
      if (!tail) return null;
      headings.slice().reverse().forEach(function (h) {
        var copy = h.cloneNode(true);
        if (!copy.hasAttribute('data-continued')) {
          copy.setAttribute('data-continued', '');
          (cfg.markContinued || function (el) { el.appendChild(doc.createTextNode(' (CONTINUED)')); })(copy);
        }
        tail.insertBefore(copy, tail.firstChild);
      });
      return tail;
    }

    function split(node, force) {
      if (node.tagName === 'TABLE') return splitTable(node, force);
      if (matches(node, rules.grid)) return splitGrid(node);
      if (matches(node, rules.atomic)) return null;
      var holdsPicture = node.querySelector('img,svg,canvas') && !(rules.grid && node.querySelector(rules.grid));
      if (holdsPicture) return null;
      if (matches(node, rules.section)) return splitSection(node, force);
      if (isText(node)) return splitText(node);
      var display = css(node).display;
      if (display !== 'block' && display !== 'flow-root') return null;
      return node.children.length ? splitBlock(node, force) : null;
    }

    // Puts node in parent on the current page; returns null, or what has to go on the next page (node itself, or its second part)
    function place(node, parent, force) {
      parent.appendChild(node);
      if (fits()) return null;
      var tail = split(node, force);
      if (tail) return tail;
      node.remove();
      return node;
    }

    // ── Flow ─────────────────────────────────────────────────────────────

    newPage();
    var queue = cfg.blocks.slice();
    while (queue.length) {
      var node = queue.shift();
      var rem = place(node, page.body, false);
      if (rem && !page.body.children.length) {
        // Higher than a whole page: divided even where that is normally avoided
        rem = place(rem, page.body, true);
        if (rem && !page.body.children.length) {
          console.warn('Document pages: a block is higher than one page', rem);
          page.body.appendChild(rem);
          rem = null;
        }
      }
      if (!rem) {
        if (page.body.lastElementChild === node && hidden(node)) node.remove();
        continue;
      }
      var carried = [];
      if (rem === node) {
        while (page.body.children.length > 1 && matches(page.body.lastElementChild, rules.keepNext)) carried.unshift(page.body.removeChild(page.body.lastElementChild));
      }
      newPage();
      queue = carried.concat([rem], queue);
    }

    if (cfg.closing) {
      var closing = cfg.closing;
      var addClosing = function () {
        if (closing.pinned) page.body.after(closing.pinned);
        page.body.appendChild(closing.block);
      };
      addClosing();
      // A few pixels short: slightly smaller gaps on this page rather than a page for the signatures alone
      if (!fits() && closing.tightClass) page.sheet.classList.add(closing.tightClass);
      if (!fits()) {
        if (closing.tightClass) page.sheet.classList.remove(closing.tightClass);
        closing.block.remove();
        if (closing.pinned) closing.pinned.remove();
        var along = [];
        while (page.body.children.length > 1 && along.length < (closing.carryMax || 10) && matches(page.body.lastElementChild, closing.carry)) {
          along.unshift(page.body.removeChild(page.body.lastElementChild));
        }
        newPage();
        along.forEach(function (el) { page.body.appendChild(el); });
        addClosing();
      }
    }

    if (cfg.finishPage) pages.forEach(function (p, i) { cfg.finishPage(p, i + 1, pages.length); });
    return pages.map(function (p) { return p.sheet; });
  }

  // ── PDF ────────────────────────────────────────────────────────────────

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('The PDF library could not be loaded')); };
      document.head.appendChild(s);
    });
  }

  function imagesReady(container) {
    return Promise.all(list(container.querySelectorAll('img')).map(function (img) {
      if (img.complete) return null;
      return new Promise(function (resolve) { img.onload = img.onerror = resolve; setTimeout(resolve, 8000); });
    }));
  }

  // The canvas renderer ignores object-fit (pictures would be stretched) and grayscale(), and in Safari it draws SVG pictures at
  // the wrong size: all three are settled in the picture itself. drawn: SVG results, reused on the following pages
  function prepareImages(sheet, scale, drawn) {
    list(sheet.querySelectorAll('img')).forEach(function (img) {
      var c = getComputedStyle(img);
      var fit = c.objectFit, gray = c.filter.indexOf('grayscale') !== -1;
      var w = img.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
      var h = img.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom);
      var vector = /^data:image\/svg/.test(img.src);
      if ((fit !== 'cover' && fit !== 'contain' && !gray && !vector) || !img.naturalWidth || w <= 0 || h <= 0) return;
      var key = vector && [w, h, fit, c.objectPosition, gray, img.src].join('|');
      if (key && drawn[key]) { img.src = drawn[key]; return; }
      var k = fit === 'cover' ? Math.max(w / img.naturalWidth, h / img.naturalHeight)
        : fit === 'contain' ? Math.min(w / img.naturalWidth, h / img.naturalHeight) : 0;
      var dw = k ? img.naturalWidth * k : w, dh = k ? img.naturalHeight * k : h;
      var at = c.objectPosition.split(' ').map(function (v) { return /%$/.test(v) ? parseFloat(v) / 100 : 0.5; });
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.scale(scale, scale);
      if (gray && 'filter' in ctx) ctx.filter = 'grayscale(100%)';
      try {
        ctx.drawImage(img, (w - dw) * at[0], (h - dh) * at[1], dw, dh);
        var url = canvas.toDataURL('image/png');
        img.style.width = img.offsetWidth + 'px';
        img.style.height = img.offsetHeight + 'px';
        img.style.objectFit = 'fill';
        img.style.filter = 'none';
        img.src = url;
        if (key) drawn[key] = url;
      } catch (error) {
        console.warn('Document pages: picture kept as it is', error);
      }
    });
  }

  // cfg: { sheets, scale, quality (JPEG, 0-1), background, properties: {title, subject, keywords}, onProgress(done, total) } -> Blob
  async function toPdf(cfg) {
    if (typeof root.html2pdf === 'undefined') await loadScript('js/html2pdf.bundle.min.js');
    var scale = cfg.scale || 3; // 288 dpi on A4
    var format = { unit: 'pt', format: 'a4', orientation: 'portrait', compress: true };
    var options = {
      margin: 0,
      pagebreak: { mode: [] },
      html2canvas: { scale: scale, useCORS: true, backgroundColor: cfg.background || '#ffffff', scrollX: 0, scrollY: 0, logging: false },
      jsPDF: format
    };
    var drawn = {};
    for (var s = 0; s < cfg.sheets.length; s++) { await imagesReady(cfg.sheets[s]); prepareImages(cfg.sheets[s], scale, drawn); }

    var pdf = await root.html2pdf().set({ margin: 0, jsPDF: format }).from('<div style="width:4px;height:4px"></div>', 'string').toPdf().get('pdf');
    var w = pdf.internal.pageSize.getWidth(), h = pdf.internal.pageSize.getHeight();
    for (var i = 0; i < cfg.sheets.length; i++) {
      await imagesReady(cfg.sheets[i]);
      var canvas = await root.html2pdf().set(options).from(cfg.sheets[i]).toCanvas().get('canvas');
      pdf.addPage('a4', 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', cfg.quality || 0.93), 'JPEG', 0, 0, w, h, undefined, 'FAST');
      canvas.width = canvas.height = 0; // long documents: give the memory back at once
      if (cfg.onProgress) cfg.onProgress(i + 1, cfg.sheets.length);
    }
    pdf.deletePage(1);
    pdf.setProperties(Object.assign({ author: 'Armenian College of Nursing & Health Sciences', creator: 'ACNHS Admissions' }, cfg.properties || {}));
    return pdf.output('blob');
  }

  function save(blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  // First and last name of an applicant. The separate fields are only used while they match the full name: admins can edit
  // the full name, and older applications do not have them
  function shortName(data) {
    var full = String(data.applicantName || '').trim().replace(/\s+/g, ' ');
    var first = String(data.firstName || '').trim().replace(/\s+/g, ' ');
    var last = String(data.lastName || '').trim().replace(/\s+/g, ' ');
    if (first && last && full.indexOf(first + ' ') === 0 && full.slice(-last.length - 1) === ' ' + last) return first + ' ' + last;
    var words = full.split(' ');
    return words.length > 2 ? words[0] + ' ' + words[words.length - 1] : full;
  }

  root.ACNHS_PAGES = { A4: A4, paginate: paginate, toPdf: toPdf, save: save, shortName: shortName };
})(window);
