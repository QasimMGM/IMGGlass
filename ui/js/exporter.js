// Export panels: single export, batch export, merge several images into one file
(function () {
  const U = PV.util;
  const E = PV.enc;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const ui = () => PV.ui;
  const X = {};

  // ---------- shared: format options + resize ----------
  X.newState = (fmt = 'jpeg') => ({ fmt, opts: E.defaults(), resize: { mode: 'none', value: 100 } });

  // finds a file name that does not exist yet in dir
  X.uniquePath = async (dir, stem, ext) => {
    const used = new Set();
    try { (await PV.api.listDir(dir)).forEach((e) => used.add(e.name.toLowerCase())); } catch (e) { /* new folder */ }
    let name = stem + '.' + ext, n = 1;
    while (used.has(name.toLowerCase())) { n++; name = `${stem} (${n}).${ext}`; }
    return U.join(dir, name);
  };

  X.optionsUI = (state, onChange) => {
    const root = h('div');
    const box = h('div', { class: 'fmtopts' });
    const changed = () => onChange && onChange();
    const build = () => {
      box.innerHTML = '';
      const o = state.opts;
      const f = state.fmt;
      // background colour: for every format. Off = transparent. Formats without transparency always use it.
      const opq = PV.enc.opaque(f, o);
      box.appendChild(ui().colorRow({ label: t('background'), checked: opq || o.bgOn, locked: opq, value: o.bg, onToggle: (v) => { o.bgOn = v; changed(); }, onInput: (v) => { o.bg = v; changed(); } }).el);
      if (opq) box.appendChild(h('div', { class: 'hint' }, t('bg_opaque_hint')));
      if (f === 'jpg' || f === 'jpeg') {
        box.appendChild(ui().slider({ label: t('quality'), min: 1, max: 100, value: o.quality, unit: '%', onInput: (v) => { o.quality = v; changed(); } }).el);
      } else if (f === 'png') {
        box.appendChild(h('div', { class: 'hint' }, t('png_hint')));
      } else if (f === 'bmp') box.appendChild(ui().select({ label: t('bit_depth'), value: o.bmpBits, options: [{ v: 24, l: '24 bit' }, { v: 32, l: '32 bit (' + t('with_alpha') + ')' }], onChange: (v) => { o.bmpBits = +v; build(); changed(); } }).el);
      else if (f === 'gif') {
        box.appendChild(ui().slider({ label: t('colors'), min: 2, max: 256, value: o.gifColors, onInput: (v) => { o.gifColors = v; changed(); } }).el);
        box.appendChild(h('div', { class: 'hint' }, t('gif_hint')));
      } else if (f === 'webp') box.appendChild(ui().slider({ label: t('quality'), min: 1, max: 100, value: o.webpQuality, unit: '%', onInput: (v) => { o.webpQuality = v; changed(); } }).el);
      else if (f === 'tiff') {
        box.appendChild(ui().select({ label: t('tiff_compression'), value: o.tiffCompression, options: [{ v: 'deflate', l: t('tiff_deflate') }, { v: 'none', l: t('tiff_none') }], onChange: (v) => { o.tiffCompression = v; changed(); } }).el);
        box.appendChild(h('div', { class: 'hint' }, t('tiff_hint')));
      } else if (f === 'avif') box.appendChild(ui().slider({ label: t('quality'), min: 1, max: 100, value: o.avifQuality, unit: '%', onInput: (v) => { o.avifQuality = v; changed(); } }).el);
      else if (f === 'ico') {
        const sizes = [256, 128, 64, 48, 32, 24, 16];
        box.appendChild(h('div', { class: 'flabel' }, t('ico_sizes')));
        box.appendChild(h('div', { class: 'checkgrid' }, sizes.map((s) => ui().check({
          label: s + '×' + s, value: o.icoSizes.includes(s),
          onChange: (v) => { o.icoSizes = v ? [...new Set(o.icoSizes.concat(s))] : o.icoSizes.filter((x) => x !== s); if (!o.icoSizes.length) o.icoSizes = [32]; changed(); },
        }).el)));
      } else if (f === 'pdf') {
        box.appendChild(ui().select({ label: t('page_size'), value: o.pdfPage, options: [{ v: 'fit', l: t('fit_image') }, { v: 'a3', l: 'A3' }, { v: 'a4', l: 'A4' }, { v: 'a5', l: 'A5' }, { v: 'letter', l: 'Letter' }, { v: 'custom', l: t('size_custom') }], onChange: (v) => { o.pdfPage = v; customPage.style.display = v === 'custom' ? '' : 'none'; changed(); } }).el);
        const customPage = h('div', { class: 'row2', style: { display: o.pdfPage === 'custom' ? '' : 'none' } },
          ui().num({ label: t('width') + ' (mm)', value: o.pdfW, min: 20, max: 5000, onChange: (v) => { o.pdfW = v || 210; changed(); } }).el,
          ui().num({ label: t('height') + ' (mm)', value: o.pdfH, min: 20, max: 5000, onChange: (v) => { o.pdfH = v || 297; changed(); } }).el);
        box.appendChild(customPage);
        box.appendChild(ui().select({ label: t('orientation'), value: o.pdfOrient, options: [{ v: 'auto', l: t('auto') }, { v: 'portrait', l: t('portrait') }, { v: 'landscape', l: t('landscape') }], onChange: (v) => { o.pdfOrient = v; changed(); } }).el);
        box.appendChild(ui().slider({ label: t('margin_mm'), min: 0, max: 40, value: o.pdfMargin, unit: 'mm', onInput: (v) => { o.pdfMargin = v; changed(); } }).el);
        box.appendChild(ui().slider({ label: t('quality'), min: 40, max: 100, value: o.quality, unit: '%', onInput: (v) => { o.quality = v; changed(); } }).el);
      }
      if (PV.enc.alphaFormats.includes(f)) {
        const tol = ui().slider({ label: t('tolerance'), min: 0, max: 60, value: o.pngTol, unit: '%', onInput: (v) => { o.pngTol = v; changed(); } }).el;
        const edge = ui().check({ label: t('from_edges'), value: !!o.pngEdge, onChange: (v) => { o.pngEdge = v; changed(); } }).el;
        tol.style.display = edge.style.display = o.pngRemove ? '' : 'none';
        box.appendChild(ui().colorRow({ label: t('png_remove_color'), checked: o.pngRemove, value: o.pngColor, onToggle: (v) => { o.pngRemove = v; tol.style.display = edge.style.display = v ? '' : 'none'; changed(); }, onInput: (v) => { o.pngColor = v; changed(); } }).el);
        box.appendChild(edge);
        box.appendChild(tol);
      }
    };
    const fmtSel = ui().select({
      label: t('format'), value: state.fmt, options: E.FORMATS.map((f) => ({ v: f.id, l: f.label })),
      onChange: (v) => { state.fmt = v; build(); changed(); },
    });
    root.appendChild(fmtSel.el); root.appendChild(box);
    build();
    return { el: root, setFormat: (f) => { state.fmt = f; fmtSel.set(f); build(); } };
  };

  // --- units for the export resize option ---
  const UNIT_LIST = ['px', 'mm', 'cm', 'in'];
  const defaultUnit = () => { const u = PV.settings.data.units; return UNIT_LIST.includes(u) ? u : 'px'; };
  const toPx = (v, unit, dpi) => (unit === 'px' ? v : unit === 'in' ? v * dpi : unit === 'cm' ? (v / 2.54) * dpi : (v / 25.4) * dpi);
  const fromPx = (v, unit, dpi) => (unit === 'px' ? v : unit === 'in' ? v / dpi : unit === 'cm' ? (v / dpi) * 2.54 : (v / dpi) * 25.4);

  X.resizeUI = (state, onChange) => {
    const r = state.resize;
    if (!r.unit) { r.unit = defaultUnit(); r.dpi = 300; r.px = 1920; }
    const val = ui().num({ value: r.mode === 'percent' ? r.value : +fromPx(r.px, r.unit, r.dpi).toFixed(2), min: 0.01, max: 100000, step: 'any', onChange: (v) => { if (r.mode === 'percent') r.value = v; else r.px = Math.max(1, toPx(v, r.unit, r.dpi)); onChange && onChange(); } });
    const unitOpts = [r.unit].concat(UNIT_LIST.filter((u) => u !== r.unit));
    const unitSel = ui().select({
      label: t('unit'), value: r.unit, options: unitOpts.map((u) => ({ v: u, l: t('u_' + u) })),
      onChange: (v) => { r.unit = v; sync(); onChange && onChange(); },
    });
    const dpiIn = ui().num({ label: 'DPI', value: r.dpi, min: 30, max: 1200, onChange: (v) => { r.dpi = v || 300; sync(); onChange && onChange(); } });
    const unitLbl = h('span', { class: 'unitlbl' });
    const sync = () => {
      const pct = r.mode === 'percent', none = r.mode === 'none';
      val.el.style.display = none ? 'none' : '';
      unitSel.el.style.display = none || pct ? 'none' : '';
      dpiIn.el.style.display = none || pct || r.unit === 'px' ? 'none' : '';
      unitLbl.textContent = none ? '' : pct ? '%' : t('u_' + r.unit);
      val.set(pct ? r.value : +fromPx(r.px, r.unit, r.dpi).toFixed(2));
    };
    const sel = ui().select({
      label: t('resize'), value: r.mode, onChange: (v) => { r.mode = v; if (v === 'percent' && r.value > 400) r.value = 50; sync(); onChange && onChange(); },
      options: [{ v: 'none', l: t('keep_size') }, { v: 'percent', l: t('by_percent') }, { v: 'long', l: t('long_side') }, { v: 'width', l: t('fixed_width') }, { v: 'height', l: t('fixed_height') }],
    });
    sync();
    return h('div', null, sel.el, unitSel.el, dpiIn.el, h('div', { class: 'row' }, val.el, unitLbl));
  };

  X.applyResize = (canvas, r) => {
    if (!r || r.mode === 'none') return canvas;
    const target = r.mode === 'percent' ? r.value : r.px || r.value;
    let k = 1;
    if (r.mode === 'percent') k = target / 100;
    else if (r.mode === 'long') k = target / Math.max(canvas.width, canvas.height);
    else if (r.mode === 'width') k = target / canvas.width;
    else if (r.mode === 'height') k = target / canvas.height;
    if (!(k > 0) || Math.abs(k - 1) < 0.001) return canvas;
    return U.resizeCanvas(canvas, canvas.width * k, canvas.height * k);
  };

  X.encode = async (canvas, state) => E.encode(X.applyResize(canvas, state.resize), state.fmt, state.opts);

  // ---------- image list (batch / merge / print) ----------
  X.imageList = (initial, onChange, onSelect) => {
    let items = initial.slice();
    const root = h('div', { class: 'imglist' });
    const listEl = h('div', { class: 'imglistbody' });
    const api = {
      el: root, get items() { return items; },
      set(list) { items = list.slice(); render(); onChange && onChange(); },
      add(list) { const have = new Set(items.map((i) => i.path || i.id)); items = items.concat(list.filter((i) => !have.has(i.path || i.id))); render(); onChange && onChange(); },
    };
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; render(); onChange && onChange(); };
    function render() {
      listEl.innerHTML = '';
      count.textContent = t('n_items', items.length);
      if (!items.length) listEl.appendChild(h('div', { class: 'hint pad' }, t('list_empty')));
      items.forEach((it, i) => {
        let pic;
        if (it.path) pic = U.pathImg(it.path, { class: 'lthumb', loading: 'lazy' });
        else if (it.canvas) { pic = U.resizeCanvas(it.canvas, 56, Math.max(1, Math.round((56 * it.canvas.height) / it.canvas.width))); pic.className = 'lthumb'; }
        const row = h('div', { class: 'limg' + (api.sel === it ? ' sel' : ''), onclick: () => { api.sel = it; listEl.querySelectorAll('.limg').forEach((r) => r.classList.remove('sel')); row.classList.add('sel'); onSelect && onSelect(it); } },
          h('span', { class: 'drag' }, '⋮⋮'), pic, h('span', { class: 'lname', title: it.path || it.name }, it.name || U.basename(it.path)),
          ui().btn({ icon: 'moveup', cls: 'icononly', onClick: () => move(i, -1) }), ui().btn({ icon: 'movedown', cls: 'icononly', onClick: () => move(i, 1) }),
          ui().btn({ icon: 'close', cls: 'icononly', onClick: () => { items.splice(i, 1); render(); onChange && onChange(); } }));
        // re-order with the grip: pointer based (the web view's own drag and drop is taken over by file dropping)
        const grip = row.querySelector('.drag');
        grip.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          grip.setPointerCapture(e.pointerId);
          row.classList.add('dragging');
          const rows = [...listEl.querySelectorAll('.limg')];
          let to = i;
          const mark = (y) => {
            to = y < rows[0].getBoundingClientRect().top ? 0 : rows.length - 1;
            for (let k = 0; k < rows.length; k++) { const r = rows[k].getBoundingClientRect(); if (y >= r.top && y < r.bottom) { to = k; break; } }
            rows.forEach((r, k) => { r.classList.toggle('dropbefore', k === to && to < i); r.classList.toggle('dropafter', k === to && to > i); });
          };
          const move2 = (ev) => mark(ev.clientY);
          const up = () => {
            grip.removeEventListener('pointermove', move2); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
            rows.forEach((r) => r.classList.remove('dragging', 'dropbefore', 'dropafter'));
            if (to !== i) { const [m] = items.splice(i, 1); items.splice(to, 0, m); render(); onChange && onChange(); }
          };
          grip.addEventListener('pointermove', move2); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
        });
        listEl.appendChild(row);
      });
    }
    const count = h('span', { class: 'cnt' });
    const bar = h('div', { class: 'btnrow wrap' },
      ui().btn({ icon: 'plus', label: t('add_files'), onClick: async () => { const f = await PV.api.pickFiles({ multiple: true }); api.add(f.map((p) => ({ path: p, name: U.basename(p) }))); } }),
      ui().btn({
        icon: 'folder', label: t('add_folder'), onClick: async () => {
          const d = await PV.api.pickFolder(); if (!d) return;
          const list = (await PV.api.listDir(d)).filter((e) => !e.is_dir && U.isImageExt(e.ext)).sort((a, b) => U.naturalCompare(a.name, b.name));
          api.add(list.map((e) => ({ path: e.path, name: e.name })));
        },
      }),
      ui().btn({ icon: 'trash', label: t('clear_list'), onClick: () => api.set([]) }), count);
    root.appendChild(bar); root.appendChild(listEl);
    render();
    return api;
  };

  async function loadItem(it) {
    if (it.canvas) return it.canvas;
    return (await PV.api.loadCanvas(it.path)).canvas;
  }
  X.loadItem = loadItem;

  async function pickFolder(key, fallback) {
    const start = PV.settings.data.exportDirs[key] || fallback || '';
    const d = await PV.api.pickFolder(start);
    return d;
  }

  // Output folder chooser for one export panel. It starts from the default folder in Settings,
  // but changing it here only affects this panel (the Settings value is never modified).
  const folderRow = (key, getVal, setVal) => {
    const show = () => getVal() || t('ask_each_time');
    const lab = h('div', { class: 'folderlbl', dir: 'ltr' }, show());
    return h('div', { class: 'folderrow' }, lab,
      ui().btn({ icon: 'folder', label: t('choose_folder'), onClick: async () => { const d = await pickFolder(key, getVal()); if (d) { setVal(d); lab.textContent = show(); } } }),
      ui().btn({ icon: 'close', cls: 'icononly', title: t('clear'), onClick: () => { setVal(''); lab.textContent = show(); } }));
  };

  // "Open folder" button; the folder is resolved when clicked
  const openFolderBtn = (getDir) => ui().btn({
    icon: 'folder', label: t('open_folder'), onClick: async () => {
      const d = getDir();
      if (!d) { PV.ui.toast(t('no_folder_yet')); return; }
      try { await PV.api.openFolder(d); } catch (e) { PV.ui.message(String(e.message || e)); }
    },
  });

  // ---------- merge ----------
  X.layoutMerge = (dims, o) => {
    const n = dims.length;
    // vertical: `count` columns, each filled from top to bottom; horizontal: `count` rows, each filled from left to right
    const cnt = Math.max(1, Math.min(Math.round(o.count) || 1, n));
    const vert = o.layout === 'vertical';
    const cols = vert ? cnt : Math.ceil(n / cnt);
    const rows = vert ? Math.ceil(n / cnt) : cnt;
    const pos = (i) => (vert ? { cx: Math.floor(i / rows), cy: i % rows } : { cx: i % cols, cy: Math.floor(i / cols) });
    const maxW = Math.max(...dims.map((d) => d.w)), maxH = Math.max(...dims.map((d) => d.h));
    const cell = dims.map((d) => (o.size === 'original' ? { w: d.w, h: d.h } : o.size === 'equal' ? { w: maxW, h: maxH } : { w: o.cw, h: o.ch }));
    const colW = new Array(cols).fill(0), rowH = new Array(rows).fill(0);
    cell.forEach((c, i) => { const { cx, cy } = pos(i); colW[cx] = Math.max(colW[cx], c.w); rowH[cy] = Math.max(rowH[cy], c.h); });
    const xs = [], ys = [];
    let x = o.margin, y = o.margin;
    colW.forEach((w) => { xs.push(x); x += w + o.gap; });
    rowH.forEach((hh) => { ys.push(y); y += hh + o.gap; });
    const W = x - o.gap + o.margin, H = y - o.gap + o.margin;
    const cells = cell.map((c, i) => { const { cx, cy } = pos(i); return { x: xs[cx], y: ys[cy], w: colW[cx], h: rowH[cy], cw: c.w, ch: c.h }; });
    return { W, H, cells };
  };

  X.drawMerge = (ctx, imgs, lay, o, k = 1) => {
    imgs.forEach((im, i) => {
      const c = lay.cells[i];
      // content box inside the cell (centered)
      const bx = c.x + (c.w - c.cw) / 2, by = c.y + (c.h - c.ch) / 2;
      let dw = c.cw, dh = c.ch, dx = bx, dy = by;
      const r = im.width / im.height;
      if (o.fit === 'contain') { if (dw / dh > r) { const nw = dh * r; dx += (dw - nw) / 2; dw = nw; } else { const nh = dw / r; dy += (dh - nh) / 2; dh = nh; } }
      ctx.imageSmoothingQuality = 'high';
      if (o.fit === 'cover') {
        ctx.save(); ctx.beginPath(); ctx.rect(bx * k, by * k, dw * k, dh * k); ctx.clip();
        const s = Math.max(dw / im.width, dh / im.height);
        ctx.drawImage(im, (bx + (dw - im.width * s) / 2) * k, (by + (dh - im.height * s) / 2) * k, im.width * s * k, im.height * s * k);
        ctx.restore();
      } else ctx.drawImage(im, dx * k, dy * k, dw * k, dh * k);
      if (o.border > 0) { ctx.strokeStyle = o.borderColor; ctx.lineWidth = o.border * k; ctx.strokeRect((dx - o.border / 2) * k, (dy - o.border / 2) * k, (dw + o.border) * k, (dh + o.border) * k); }
    });
  };

  // mouse wheel = zoom around the pointer, drag = move, double click = back to the whole picture
  X.zoomPan = (box, cv) => {
    const v = { z: 1, x: 0, y: 0 };
    cv.style.transformOrigin = '0 0';
    const apply = () => { cv.style.transform = v.z === 1 && !v.x && !v.y ? '' : `translate(${v.x}px, ${v.y}px) scale(${v.z})`; box.classList.toggle('zoomed', v.z !== 1); };
    box.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = box.getBoundingClientRect();
      const cx = e.clientX - r.left, cy = e.clientY - r.top;
      const z2 = Math.min(16, Math.max(1, v.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      const L = cv.offsetLeft, T = cv.offsetTop;
      const px = (cx - L - v.x) / v.z, py = (cy - T - v.y) / v.z;
      v.z = z2; v.x = cx - L - z2 * px; v.y = cy - T - z2 * py;
      if (z2 === 1) { v.x = 0; v.y = 0; }
      apply();
    }, { passive: false });
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || v.z === 1) return;
      drag = { x: e.clientX - v.x, y: e.clientY - v.y };
      box.setPointerCapture(e.pointerId); box.classList.add('panning');
    });
    box.addEventListener('pointermove', (e) => { if (drag) { v.x = e.clientX - drag.x; v.y = e.clientY - drag.y; apply(); } });
    const end = () => { drag = null; box.classList.remove('panning'); };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('dblclick', () => { v.z = 1; v.x = 0; v.y = 0; apply(); });
  };

  // ---------- unified export window: files + optional merge + output ----------
  // opts: { paths: [..] files to add, merge: true to start with merging enabled }
  X.exportWindow = (opts = {}) => {
    const root = h('div', { class: 'exportwin' });
    const left = h('div', { class: 'exleft' });
    const right = h('div', { class: 'exright' });
    root.appendChild(left); root.appendChild(right);
    const state = X.newState('jpeg');
    const o = { layout: 'vertical', count: 1, size: 'original', cw: 800, ch: 600, fit: 'contain', gap: 0, margin: 0, border: 0, borderColor: '#ffffff', maxSide: 16000 };
    const cfg = { merge: !!opts.merge, dirBatch: PV.settings.data.exportDirs.batch || '', dirMerge: PV.settings.data.exportDirs.merge || '', last: '', naming: 'same', text: '', start: 1, onePdf: false };
    const cache = new Map();
    const preview = h('canvas', { class: 'mergeprev' });
    let rawPrev = null;
    ui().pickSource = { el: preview, raw: () => rawPrev };
    const info = h('div', { class: 'estimate' });
    const pvHint = h('div', { class: 'hint pad' });
    right.appendChild(h('div', { class: 'ptitle' }, t('preview'))); const prevBox = h('div', { class: 'exprev' }, preview, pvHint);
    right.appendChild(prevBox);
    X.zoomPan(prevBox, preview); right.appendChild(info);

    // open documents are added automatically
    const docs = PV.state.docs.map((d, i) => ({ canvas: d.composite(), name: d.name, id: 'doc:' + i }));
    const initial = docs.concat((opts.paths || []).map((p) => ({ path: p, name: U.basename(p) })));
    let tk = 0;
    const drawBox = (cv, w, hgt, draw) => {
      const k = Math.min(1, 1600 / w, 1200 / hgt);
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(hgt * k));
      const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); draw(g, k);
      // "remove colour" for PNG is shown live on the preview; rawPrev keeps the untouched picture for the eyedropper
      rawPrev = U.copyCanvas(cv);
      const fx = PV.enc.prepare(rawPrev, state.fmt, state.opts, true);
      if (fx !== rawPrev) { g.clearRect(0, 0, cv.width, cv.height); g.drawImage(fx, 0, 0); }
    };
    const getImgs = async () => { const out = []; for (const it of list.items) { const key = it.path || it.id; if (!cache.has(key)) cache.set(key, await loadItem(it)); out.push(cache.get(key)); } return out; };
    const refresh = U.debounce(async () => {
      const my = ++tk;
      pvHint.textContent = '';
      if (!list.items.length) { preview.width = preview.height = 1; info.textContent = ''; pvHint.textContent = t('list_empty'); return; }
      try {
        if (cfg.merge) {
          const imgs = await getImgs(); if (my !== tk) return;
          const lay = X.layoutMerge(imgs.map((i) => ({ w: i.width, h: i.height })), o);
          drawBox(preview, lay.W, lay.H, (g, k) => X.drawMerge(g, imgs, lay, o, k));
          info.textContent = t('output_size') + ': ' + lay.W + ' × ' + lay.H + ' px';
        } else {
          const it = list.sel && list.items.includes(list.sel) ? list.sel : list.items[0];
          const key = it.path || it.id; if (!cache.has(key)) cache.set(key, await loadItem(it)); if (my !== tk) return;
          const im = cache.get(key);
          drawBox(preview, im.width, im.height, (g, k) => g.drawImage(im, 0, 0, im.width * k, im.height * k));
          info.textContent = (it.name || U.basename(it.path)) + ' — ' + im.width + ' × ' + im.height + ' px';
        }
      } catch (e) { info.textContent = String(e.message || e); }
    }, 120);
    const re = () => refresh();
    const list = X.imageList(initial, re, re);

    left.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('files_to_export')), list.el));

    // ----- merge section -----
    const mergeBody = h('div', { class: 'mergebody' });
    const lay = ui().select({
      label: t('layout'), value: o.layout, onChange: (v) => { o.layout = v; re(); },
      options: [{ v: 'vertical', l: t('lay_vertical') }, { v: 'horizontal', l: t('lay_horizontal') }],
    });
    const cntNum = ui().num({ label: t('lay_count'), value: o.count, min: 1, max: 50, onChange: (v) => { o.count = v || 1; re(); } });
    const layRow = ui().row(lay.el, cntNum.el);
    const customBox = h('div', { style: { display: 'none' } }, ui().row(ui().num({ label: t('width'), value: o.cw, min: 16, onChange: (v) => { o.cw = v || 16; re(); } }).el, ui().num({ label: t('height'), value: o.ch, min: 16, onChange: (v) => { o.ch = v || 16; re(); } }).el));
    const fitSel = ui().select({ label: t('fit_mode'), value: o.fit, onChange: (v) => { o.fit = v; re(); }, options: [{ v: 'contain', l: t('fit_contain') }, { v: 'cover', l: t('fit_cover') }, { v: 'stretch', l: t('fit_stretch') }] });
    fitSel.el.style.display = 'none';
    const size = ui().select({
      label: t('image_size'), value: o.size, onChange: (v) => { o.size = v; customBox.style.display = v === 'custom' ? '' : 'none'; fitSel.el.style.display = v === 'original' ? 'none' : ''; re(); },
      options: [{ v: 'original', l: t('size_original') }, { v: 'equal', l: t('size_equal') }, { v: 'custom', l: t('size_custom') }],
    });
    mergeBody.appendChild(layRow); mergeBody.appendChild(size.el); mergeBody.appendChild(customBox); mergeBody.appendChild(fitSel.el);
    mergeBody.appendChild(ui().slider({ label: t('spacing'), min: 0, max: 200, value: o.gap, unit: 'px', onInput: (v) => { o.gap = v; re(); } }).el);
    mergeBody.appendChild(ui().slider({ label: t('outer_margin'), min: 0, max: 200, value: o.margin, unit: 'px', onInput: (v) => { o.margin = v; re(); } }).el);
    let lastBorder = o.border || 4;
    const frameSl = ui().slider({ label: t('frame_width'), min: 0, max: 40, value: o.border, unit: 'px', onInput: (v) => { o.border = v; if (v > 0) lastBorder = v; re(); } });
    frameSl.el.style.display = o.border > 0 ? '' : 'none';
    const frameRow = ui().colorRow({ label: t('frame'), checked: o.border > 0, value: o.borderColor,
      onToggle: (v) => { o.border = v ? lastBorder : 0; frameSl.set(o.border); frameSl.el.style.display = v ? '' : 'none'; re(); },
      onInput: (v) => { o.borderColor = v; re(); } });
    mergeBody.appendChild(frameRow.el); mergeBody.appendChild(frameSl.el);
    const mergeChk = ui().check({ label: t('merge_enable'), value: cfg.merge, onChange: (v) => { cfg.merge = v; syncMerge(); re(); } });
    left.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('merge_images')), mergeChk.el, mergeBody));

    // ----- output section -----
    const optsUI = X.optionsUI(state, () => { syncPdf(); re(); });
    const pdfChk = ui().check({ label: t('one_pdf'), value: cfg.onePdf, onChange: (v) => { cfg.onePdf = v; } });
    const syncPdf = () => { pdfChk.el.style.display = state.fmt === 'pdf' && !cfg.merge ? '' : 'none'; };
    const naming = ui().select({
      label: t('naming'), value: cfg.naming, onChange: (v) => { cfg.naming = v; txt.el.style.display = v === 'same' ? 'none' : ''; },
      options: [{ v: 'same', l: t('name_same') }, { v: 'prefix', l: t('name_prefix') }, { v: 'suffix', l: t('name_suffix') }, { v: 'numbered', l: t('name_numbered') }],
    });
    const txt = ui().text({ label: t('naming_text'), value: cfg.text, onInput: (v) => { cfg.text = v; } });
    txt.el.style.display = 'none';
    const dirKey = () => (cfg.merge ? 'merge' : 'batch');
    const dirHolder = h('div');
    const renderDir = () => { dirHolder.innerHTML = ''; dirHolder.appendChild(folderRow(dirKey(), () => (cfg.merge ? cfg.dirMerge : cfg.dirBatch), (v) => { if (cfg.merge) cfg.dirMerge = v; else cfg.dirBatch = v; })); };
    renderDir();
    const syncMerge = () => { mergeBody.style.display = cfg.merge ? '' : 'none'; naming.el.style.display = cfg.merge ? 'none' : ''; if (cfg.merge) txt.el.style.display = 'none'; else txt.el.style.display = cfg.naming === 'same' ? 'none' : ''; syncPdf(); renderDir(); };
    left.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('output')), optsUI.el, pdfChk.el, naming.el, txt.el,
      h('div', { class: 'flabel' }, t('output_folder')), dirHolder));

    const prog = ui().progress();
    const result = h('div', { class: 'hint' });
    let running = false, cancel = false;
    const runBtn = ui().btn({ label: t('export'), icon: 'export', cls: 'primary', onClick: run });
    const cancelBtn = ui().btn({ label: t('cancel'), onClick: () => { cancel = true; } });
    cancelBtn.style.display = 'none';
    left.appendChild(h('div', { class: 'psec' }, prog.el, result, h('div', { class: 'applyrow' }, runBtn, openFolderBtn(() => (cfg.merge ? cfg.dirMerge : cfg.dirBatch) || cfg.last), cancelBtn)));

    async function buildMerge() {
      const imgs = await getImgs();
      const lay2 = X.layoutMerge(imgs.map((i) => ({ w: i.width, h: i.height })), o);
      const k = Math.min(1, o.maxSide / Math.max(lay2.W, lay2.H));
      const c = U.makeCanvas(lay2.W * k, lay2.H * k);
      X.drawMerge(c.getContext('2d'), imgs, lay2, o, k);
      return X.applyResize(c, state.resize); // output size applies to the merged picture
    }

    async function run() {
      if (running) return;
      const items = list.items;
      if (!items.length) { PV.ui.toast(t('list_empty')); return; }
      const f = E.format(state.fmt);
      running = true; cancel = false; runBtn.disabled = true;
      try {
        if (cfg.merge) {
          if (items.length < 2) { PV.ui.toast(t('need_two')); return; }
          let path;
          if (cfg.dirMerge) path = await X.uniquePath(cfg.dirMerge, 'merged', f.ext);
          else { path = await PV.api.saveDialog({ defaultPath: 'merged.' + f.ext, ext: f.ext }); if (!path) return; }
          try {
            await PV.api.writeBytes(path, await E.encode(await buildMerge(), state.fmt, state.opts));
            cfg.last = U.dirname(path);
            PV.ui.toast(t('exported_to', U.basename(path)), 3500);
          } catch (e) { PV.ui.message(t('export_failed') + '\n' + String(e.message || e)); }
          return;
        }
        let dir = cfg.dirBatch;
        if (items.length === 1 && !dir && state.fmt !== 'pdf' || (items.length === 1 && !dir)) {
          const it = items[0], stem = U.stem(it.name || U.basename(it.path));
          const dir0 = it.path ? U.dirname(it.path) : '';
          const path = await PV.api.saveDialog({ defaultPath: dir0 ? U.join(dir0, stem + '.' + f.ext) : stem + '.' + f.ext, ext: f.ext });
          if (!path) return;
          try {
            await PV.api.writeBytes(path, await X.encode(await loadItem(it), state));
            cfg.last = U.dirname(path);
            PV.ui.toast(t('exported_to', U.basename(path)), 3500);
          } catch (e) { PV.ui.message(t('export_failed') + '\n' + String(e.message || e)); }
          return;
        }
        if (!dir) { dir = await PV.api.pickFolder(); if (!dir) return; cfg.dirBatch = dir; renderDir(); }
        cancelBtn.style.display = '';
        const used = new Set();
        try { (await PV.api.listDir(dir)).forEach((e) => used.add(e.name.toLowerCase())); } catch (e) { /* new folder */ }
        const uniqueName = (stem) => {
          let name = stem + '.' + f.ext, n = 1;
          while (used.has(name.toLowerCase())) { n++; name = `${stem} (${n}).${f.ext}`; }
          used.add(name.toLowerCase());
          return name;
        };
        let ok = 0, fail = 0;
        const pdfPages = [];
        for (let i = 0; i < items.length && !cancel; i++) {
          prog.set(i / items.length, `${i + 1} / ${items.length}  —  ${items[i].name}`);
          await new Promise((r) => setTimeout(r, 5));
          try {
            const cv = X.applyResize(await loadItem(items[i]), state.resize);
            if (state.fmt === 'pdf' && cfg.onePdf) { pdfPages.push(cv); ok++; continue; }
            const stem0 = U.stem(items[i].name || U.basename(items[i].path));
            const stem = cfg.naming === 'prefix' ? cfg.text + stem0 : cfg.naming === 'suffix' ? stem0 + cfg.text : cfg.naming === 'numbered' ? (cfg.text || 'image') + '_' + String(cfg.start + i).padStart(3, '0') : stem0;
            await PV.api.writeBytes(U.join(dir, uniqueName(stem)), await E.encode(cv, state.fmt, state.opts));
            ok++;
          } catch (e) { fail++; console.warn(e); }
        }
        if (pdfPages.length && !cancel) {
          try { await PV.api.writeBytes(U.join(dir, uniqueName(U.stem(items[0].name || 'images') + '_all')), await E.pdf(pdfPages, state.opts)); } catch (e) { fail++; ok = 0; }
        }
        cfg.last = dir;
        prog.set(1, '');
        result.textContent = (cancel ? t('cancelled') + ' — ' : '') + t('batch_done', ok, fail);
      } finally { running = false; runBtn.disabled = false; cancelBtn.style.display = 'none'; }
    }
    syncMerge();
    refresh();
    return root;
  };

  PV.exporter = X;
})();
