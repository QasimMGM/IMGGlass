// Tools: Selection and Patch (heal / clone / content-aware)
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const T = PV.tools;
  const ui = () => PV.ui;
  const doc = () => PV.state.cur;

  // ======================= Selection =======================
  const sel = { main: 'shape', shape: 'rect', edge: false, sub: 'rect', op: 'new', tol: 25, contiguous: true, brush: 40, quickTol: 30, drag: null, cache: null };
  // tool bar: Shape (rectangle / oval / lasso), Brush (optionally following colour edges), Colour range, Smart
  const MAIN = [['shape', 'select', 'subl_shape'], ['brush', 'selbrush', 'subl_brush'], ['wand', 'wand', 'subl_wand'], ['smart', 'ai', 'subl_smart']];
  const SHAPES = [['rect', 'select', 'subl_rect'], ['ellipse', 'circlesel', 'subl_ellipse'], ['lasso', 'lasso', 'subl_lasso']];
  // the engine still works on one effective sub-tool
  const syncSub = () => { sel.sub = sel.main === 'shape' ? sel.shape : (sel.main === 'brush' ? (sel.edge ? 'quick' : 'brush') : sel.main); };

  const opOf = (e) => (e && e.altKey ? 'sub' : e && e.shiftKey ? 'add' : sel.op);

  function cacheImage(d) {
    if (!sel.cache || sel.cache.base !== d.base || sel.cache.w !== d.w) {
      const comp = d.composite();
      sel.cache = { base: d.base, w: d.w, img: comp.getContext('2d').getImageData(0, 0, d.w, d.h) };
    }
    return sel.cache.img;
  }

  // flood inside a circle around (cx,cy) for "quick select"
  function growInCircle(img, cx, cy, r, tol, out) {
    const { data: d, width: w, height: h } = img;
    cx = Math.round(cx); cy = Math.round(cy);
    if (cx < 0 || cy < 0 || cx >= w || cy >= h) return;
    const si = (cy * w + cx) * 4;
    const tr = d[si], tg = d[si + 1], tb = d[si + 2];
    const lim = tol * 2.55 * 2.2;
    const seen = new Set();
    const stack = [cy * w + cx];
    seen.add(stack[0]);
    while (stack.length) {
      const p = stack.pop();
      const x = p % w, y = (p / w) | 0;
      const i = p * 4;
      if (Math.sqrt((d[i] - tr) ** 2 + (d[i + 1] - tg) ** 2 + (d[i + 2] - tb) ** 2) > lim) continue;
      out[p] = 255;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        if ((xx - cx) ** 2 + (yy - cy) ** 2 > r * r) continue;
        const q = yy * w + xx;
        if (!seen.has(q)) { seen.add(q); stack.push(q); }
      }
    }
  }

  function shapeFill(kind, a, b, shift) {
    let x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
    if (shift) { const k = Math.max(w, hh); w = hh = k; x = b.x < a.x ? a.x - k : a.x; y = b.y < a.y ? a.y - k : a.y; }
    return { x, y, w, h: hh, kind };
  }

  function paintShape(ctx, s) {
    ctx.beginPath();
    if (s.kind === 'ellipse') ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2); else ctx.rect(s.x, s.y, s.w, s.h);
    ctx.fill();
  }

  async function runSubject(op) {
    const d = doc();
    let arr = null, used = '';
    const M = PV.models;
    if (PV.api.inTauri && M) {
      // best installed model first; offer the small one if none is installed yet
      let id = null;
      if (await M.has(M.byId('bg_high'))) id = 'bg_high'; else if (await M.has(M.byId('bg_fast'))) id = 'bg_fast';
      else if (await PV.ui.confirm(t('subject_dl_ask'), t('subject_dl_yes'), t('subject_dl_no'))) id = 'bg_fast';
      if (id) {
        const comp = d.composite();
        const alpha = await M.work(t('sel_subject'), (prog, ctl) => M.bgAlpha(comp, id).catch((e) => { PV.ui.message(String(e.message || e)); return null; }));
        if (alpha) { arr = alpha; used = 'ai'; }
      }
    }
    if (!arr) {
      PV.ui.toast(t('working'));
      await new Promise((r) => setTimeout(r, 30));
      arr = PV.seg.subjectMask(d.composite());
    }
    d.setMaskFromArray(arr, op);
    d.commitMask('select subject');
    PV.ui.toast(used ? t('subject_note_ai') : t('subject_note'), 4000);
  }

  // Smart select (SAM): prompts = clicked points (+ include / - exclude) and an optional box
  // smart select: every click / box makes a NEW object that is combined with the selection by the mode (new / add / subtract);
  // Ctrl+click refines the last object (green = include, Ctrl+Alt = exclude, points shown only while refining)
  const sam = { doc: null, prompts: null, op: 'new', hi0: 0, hiAfter: -1, levels: null, level: 1, refine: false, keep: false };
  const samReset = () => { sam.doc = null; sam.prompts = null; sam.levels = null; sam.refine = false; sam.hiAfter = -1; };
  const samValid = (d) => sam.doc === d && sam.hiAfter === d.hi && !!d.mask;
  const samKey = (d) => (d.base.__sid || (d.base.__sid = String(Math.random()))) + ':' + ((d.objects && d.objects.length) || 0);
  async function runSmart(d) {
    if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return; }
    if (sel.busy) return;
    sel.busy = true;
    const prompts = [], P = sam.prompts;
    if (P.box) { prompts.push({ x: P.box.x0, y: P.box.y0, label: 2 }, { x: P.box.x1, y: P.box.y1, label: 3 }); }
    P.points.forEach((p) => prompts.push({ x: p.x, y: p.y, label: p.label }));
    const comp = d.composite();
    let arr;
    try { arr = await PV.models.work(t('sel_smart'), (prog, ctl) => PV.models.samSelect(comp, samKey(d), prompts, prog, ctl, { level: sam.level })); }
    finally { sel.busy = false; }
    if (!arr) { samReset(); return; }
    if (!arr.some((v) => v)) { PV.ui.toast(t('smart_select_none')); samReset(); return; }
    sam.levels = (!P.box && P.points.length === 1 && arr.levels) ? arr.levels : null;
    d.setMaskFromArray(arr, sam.op);
    d.commitMask('smart select');
    sam.hiAfter = d.hi;
    PV.viewer.requestRender(); T.renderPanel();
  }
  function samLevel(d, i) {
    if (!samValid(d) || !sam.levels || !sam.levels[i]) { samReset(); T.renderPanel(); return; }
    sam.level = i;
    sam.keep = true; d.restore(sam.hi0); sam.keep = false;
    d.setMaskFromArray(sam.levels[i], sam.op);
    d.commitMask('smart select');
    sam.hiAfter = d.hi;
    PV.viewer.requestRender(); T.renderPanel();
  }
  function samStart(d, pt, e, op) {
    sel.drag = { kind: 'sam', a: pt, b: pt, op, ctrl: !!(e && (e.ctrlKey || e.metaKey)), alt: !!(e && e.altKey) };
  }
  function samFinish(d, dr) {
    if (sel.busy) return;
    const tiny = Math.hypot(dr.b.x - dr.a.x, dr.b.y - dr.a.y) * d.zoom < 5;
    if (dr.ctrl && tiny && samValid(d) && sam.prompts) { // refine the last object
      sam.prompts.points.push({ x: dr.a.x, y: dr.a.y, label: dr.alt ? 0 : 1 });
      sam.refine = true; sam.levels = null;
      sam.keep = true; d.restore(sam.hi0); sam.keep = false;
      runSmart(d); return;
    }
    sam.doc = d; sam.op = dr.op; sam.hi0 = d.hi; sam.hiAfter = -1; sam.refine = false; sam.level = 1; sam.levels = null;
    sam.prompts = tiny ? { box: null, points: [{ x: dr.a.x, y: dr.a.y, label: 1 }] } : { box: { x0: Math.min(dr.a.x, dr.b.x), y0: Math.min(dr.a.y, dr.b.y), x1: Math.max(dr.a.x, dr.b.x), y1: Math.max(dr.a.y, dr.b.y) }, points: [] };
    runSmart(d);
  }


  T.register({
    id: 'select', icon: 'select', title: 'tool_select', cursor: 'crosshair',
    activate() { sel.drag = null; if (!sam.keep) samReset(); },
    panel(body) {
      const d = doc();
      body.appendChild(h('div', { class: 'psec modetabs' }, h('div', { class: 'ptitle' }, t('selection_tools')), ui().seg({
        value: sel.main, onChange: (v) => { sel.main = v; syncSub(); T.renderPanel(); }, cls: 'tabrow',
        items: MAIN.map(([v, icon, title]) => ({ v, icon, label: t(title) })),
      }).el));
      // everything of the chosen tool lives in one box the tool tab opens into
      const inner = h('div', { class: 'secbody' });
      body.appendChild(inner);
      inner.appendChild(ui().section(t('sel_mode'), ui().seg({
        value: sel.op, onChange: (v) => { sel.op = v; },
        items: [{ v: 'new', icon: 'select', label: t('sel_new') }, { v: 'add', icon: 'mergeunion', label: t('sel_add') }, { v: 'sub', icon: 'mergesubtract', label: t('sel_sub') }],
      }).el, h('div', { class: 'hint' }, t('sel_mode_hint'))));
      const opts = h('div');
      if (sel.main === 'shape') opts.appendChild(ui().seg({ value: sel.shape, onChange: (v) => { sel.shape = v; syncSub(); T.renderPanel(); }, items: SHAPES.map(([v, icon, title]) => ({ v, icon, label: t(title) })) }).el);
      if (sel.main === 'brush') opts.appendChild(ui().check({ label: t('sel_edge_follow'), value: sel.edge, onChange: (v) => { sel.edge = v; syncSub(); T.renderPanel(); } }).el);
      if (sel.sub === 'wand') {
        opts.appendChild(ui().slider({ label: t('tolerance'), min: 0, max: 100, value: sel.tol, onInput: (v) => { sel.tol = v; } }).el);
        opts.appendChild(ui().check({ label: t('contiguous'), value: sel.contiguous, onChange: (v) => { sel.contiguous = v; } }).el);
      }
      if (sel.sub === 'brush' || sel.sub === 'quick') opts.appendChild(ui().slider({ label: t('brush_size'), min: 4, max: 300, value: sel.brush, onInput: (v) => { sel.brush = v; } }).el);
      if (sel.sub === 'quick') opts.appendChild(ui().slider({ label: t('tolerance'), min: 5, max: 80, value: sel.quickTol, onInput: (v) => { sel.quickTol = v; } }).el);
      if (sel.sub === 'smart') {
        opts.appendChild(h('div', { class: 'hint' }, t('smart_select_hint')));
        opts.appendChild(h('div', { class: 'applyrow' }, ui().btn({ label: t('select_subject_auto'), icon: 'ai', onClick: () => runSubject(sel.op) })));
        if (samValid(d) && sam.levels && !sam.refine) opts.appendChild(ui().seg({ value: sam.level, onChange: (v) => samLevel(d, v), items: [{ v: 0, label: t('sam_lv_small') }, { v: 1, label: t('sam_lv_mid') }, { v: 2, label: t('sam_lv_large') }] }).el);
      }
      if (opts.childNodes.length) inner.appendChild(ui().section(t('options'), opts));
      const row = (...b) => h('div', { class: 'btnrow wrap' }, b);
      inner.appendChild(ui().section(t('selection'),
        h('div', { class: 'btnrow' }, ui().btn({ label: t('sel_all_s'), icon: 'select', title: t('select_all'), onClick: () => { d.selectAll(); } }), ui().btn({ label: t('sel_none_s'), icon: 'close', title: t('select_none'), onClick: () => d.clearMask() }), ui().btn({ label: t('sel_inv_s'), icon: 'mergeexclude', title: t('select_invert'), onClick: () => d.invertMask() }))));
      inner.appendChild(ui().section(t('selection_actions'), h('div', { class: 'btnrow' },
        ui().btn({
          label: t('fill_selection'), icon: 'palette', onClick: () => {
            if (!d.mask) { PV.ui.toast(t('no_selection')); return; }
            d.flatten();
            const tmp = U.makeCanvas(d.w, d.h); const g = tmp.getContext('2d');
            g.fillStyle = PV.state.style.fill; g.fillRect(0, 0, d.w, d.h); g.globalCompositeOperation = 'destination-in'; g.drawImage(d.mask, 0, 0);
            d.base.getContext('2d').drawImage(tmp, 0, 0); d.commit('fill'); PV.viewer.requestRender();
          },
        }),
        ui().btn({
          label: t('delete_selection'), icon: 'trash', onClick: () => {
            if (!d.mask) { PV.ui.toast(t('no_selection')); return; }
            d.flatten(); const g = d.base.getContext('2d'); g.save(); g.globalCompositeOperation = 'destination-out'; g.drawImage(d.mask, 0, 0); g.restore();
            d.commit('clear'); PV.viewer.requestRender();
          },
        })),
      h('div', { class: 'btnrow' },
        ui().btn({
          label: t('copy_selection_new'), cls: 'ell', onClick: () => {
            const r = PV.edit.maskBounds(d);
            if (!r) { PV.ui.toast(t('no_selection')); return; }
            const full = d.composite();
            const tmp = U.makeCanvas(d.w, d.h); const g = tmp.getContext('2d'); g.drawImage(full, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(d.mask, 0, 0);
            const out = U.makeCanvas(r.w, r.h); out.getContext('2d').drawImage(tmp, -r.x, -r.y);
            PV.app.openCanvas(out, t('selection_copy_name'));
          },
        }),
        ui().btn({
          label: t('crop_to_selection'), cls: 'ell', onClick: () => { const r = PV.edit.maskBounds(d); if (!r) { PV.ui.toast(t('no_selection')); return; } PV.edit.crop(d, r, 'transparent'); PV.viewer.fitToWindow(d); },
        }))));
      inner.appendChild(h('div', { class: 'hint' }, t('selection_keep_hint')));
    },
    pointerDown(pt, e) {
      const d = doc();
      const op = opOf(e);
      const s = sel.sub;
      if (s === 'smart') { samStart(d, pt, e, op); return true; }
      if (s === 'wand') {
        const img = cacheImage(d);
        const arr = PV.px.wandMask(img, pt.x, pt.y, sel.tol, sel.contiguous);
        d.setMaskFromArray(arr, op);
        d.commitMask('wand');
        return false;
      }
      if (s === 'rect' || s === 'ellipse') { sel.drag = { kind: s, a: pt, b: pt, op, shift: e.shiftKey && op === 'new' }; return true; }
      if (s === 'lasso') { sel.drag = { kind: 'lasso', pts: [pt], op }; return true; }
      if (s === 'brush') {
        const c = U.makeCanvas(d.w, d.h);
        sel.drag = { kind: 'brush', canvas: c, last: pt, op };
        brushDab(c, pt, pt);
        return true;
      }
      if (s === 'quick') {
        const img = cacheImage(d);
        sel.drag = { kind: 'quick', img, arr: new Uint8ClampedArray(d.w * d.h), last: null, op, baseMask: d.mask };
        quickDab(pt);
        return true;
      }
      return false;
    },
    pointerMove(pt, e) {
      const dr = sel.drag;
      if (!dr) return;
      if (dr.kind === 'rect' || dr.kind === 'ellipse') { dr.b = pt; dr.shift = e.shiftKey; }
      else if (dr.kind === 'sam') dr.b = pt;
      else if (dr.kind === 'lasso') dr.pts.push(pt);
      else if (dr.kind === 'brush') { brushDab(dr.canvas, dr.last, pt); dr.last = pt; }
      else if (dr.kind === 'quick') quickDab(pt);
      PV.viewer.requestRender();
    },
    pointerUp(pt) {
      const dr = sel.drag;
      sel.drag = null;
      if (!dr) return;
      const d = doc();
      if (dr.kind === 'sam') { samFinish(d, dr); return; }
      if (dr.kind === 'rect' || dr.kind === 'ellipse') {
        const s = shapeFill(dr.kind, dr.a, dr.b, dr.shift);
        if (s.w * d.zoom < 3 && s.h * d.zoom < 3) { if (dr.op === 'new') d.clearMask(); return; }
        d.editMask(dr.op, (ctx) => paintShape(ctx, s));
      } else if (dr.kind === 'lasso') {
        if (dr.pts.length < 3) return;
        d.editMask(dr.op, (ctx) => { ctx.beginPath(); dr.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fill(); });
      } else if (dr.kind === 'brush') {
        d.editMask(dr.op, (ctx) => ctx.drawImage(dr.canvas, 0, 0));
      } else if (dr.kind === 'quick') { /* already applied live */ }
      d.commitMask('selection');
      PV.viewer.requestRender();
    },
    wheel(e) {
      if (PV.settings.mouseIs('selTolerance', e, 'Wheel')) {
        const dir = e.deltaY < 0 ? 1 : -1;
        if (sel.sub === 'quick') sel.quickTol = U.clamp(sel.quickTol + dir * 2, 5, 80); else sel.tol = U.clamp(sel.tol + dir * 2, 0, 100);
        PV.ui.toast(`${PV.t('tolerance')}: ${sel.sub === 'quick' ? sel.quickTol : sel.tol}`);
        T.renderPanel(); PV.viewer.requestRender();
        return true;
      }
      if ((sel.sub === 'brush' || sel.sub === 'quick') && PV.settings.mouseIs('brushSize', e, 'Wheel')) {
        const dir = e.deltaY < 0 ? 1 : -1;
        sel.brush = U.clamp(Math.round(sel.brush * (dir > 0 ? 1.08 : 1 / 1.08)) + dir, 4, 300);
        T.renderPanel(); PV.viewer.requestRender();
        return true;
      }
      return false;
    },
    hover(pt) { PV.viewer.canvas.style.cursor = 'crosshair'; sel.hoverPt = pt; if (sel.sub === 'brush' || sel.sub === 'quick') PV.viewer.requestRender(); },
    drawOverlay(ctx, d, z) {
      const dr = sel.drag;
      ctx.save();
      ctx.lineWidth = 1.5 / z;
      ctx.setLineDash([6 / z, 4 / z]);
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = 'rgba(47,125,246,0.2)';
      if (sam.doc === d && !sel.busy && !samValid(d)) samReset();
      if (sel.sub === 'smart' && sam.doc === d && sam.refine && sam.prompts) { // refinement points only while refining
        ctx.setLineDash([]);
        sam.prompts.points.forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 5 / z, 0, Math.PI * 2); ctx.fillStyle = p.label ? '#2ecc71' : '#e5484d'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6 / z; ctx.stroke(); });
        ctx.fillStyle = 'rgba(47,125,246,0.2)'; ctx.lineWidth = 1.5 / z; ctx.setLineDash([6 / z, 4 / z]); ctx.strokeStyle = '#ffffff';
      }
      if (dr && dr.kind === 'sam' && Math.hypot(dr.b.x - dr.a.x, dr.b.y - dr.a.y) * d.zoom >= 5) {
        ctx.strokeRect(Math.min(dr.a.x, dr.b.x), Math.min(dr.a.y, dr.b.y), Math.abs(dr.b.x - dr.a.x), Math.abs(dr.b.y - dr.a.y));
      }
      if (dr && (dr.kind === 'rect' || dr.kind === 'ellipse')) {
        const s = shapeFill(dr.kind, dr.a, dr.b, dr.shift);
        ctx.beginPath();
        if (s.kind === 'ellipse') ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2); else ctx.rect(s.x, s.y, s.w, s.h);
        ctx.fill(); ctx.stroke();
      } else if (dr && dr.kind === 'lasso') {
        ctx.beginPath(); dr.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.fill(); ctx.stroke();
      } else if (dr && dr.kind === 'brush') {
        ctx.globalAlpha = 0.45; ctx.drawImage(dr.canvas, 0, 0);
      }
      if ((sel.sub === 'brush' || sel.sub === 'quick') && sel.hoverPt) {
        ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.strokeStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sel.hoverPt.x, sel.hoverPt.y, sel.brush / 2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    },
  });

  function brushDab(canvas, a, b) {
    const g = canvas.getContext('2d');
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = sel.brush; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.beginPath(); g.arc(b.x, b.y, sel.brush / 2, 0, Math.PI * 2); g.fill();
  }

  function quickDab(pt) {
    const dr = sel.drag;
    const d = doc();
    if (dr.last && Math.hypot(pt.x - dr.last.x, pt.y - dr.last.y) < sel.brush / 4) return;
    dr.last = pt;
    growInCircle(dr.img, pt.x, pt.y, sel.brush / 2, sel.quickTol, dr.arr);
    d.mask = dr.baseMask;
    d.setMaskFromArray(dr.arr, dr.op);
  }

  // ======================= Patch =======================
  const patch = { mode: 'heal', size: 60, hardness: 50, shape: 'circle', aligned: true, opacity: 100, src: null, off: null, setSrc: false, drag: null, hover: null, busy: false };

  function brushAlpha(size, hardness, shape) {
    const n = Math.max(2, Math.round(size));
    const a = new Float32Array(n * n);
    const r = n / 2;
    const hard = hardness / 100;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let dd;
      if (shape === 'square') dd = Math.max(Math.abs(x + 0.5 - r), Math.abs(y + 0.5 - r)) / r;
      else dd = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r;
      let v;
      if (dd >= 1) v = 0; else if (dd <= hard) v = 1; else v = 1 - (dd - hard) / Math.max(0.001, 1 - hard);
      a[y * n + x] = v;
    }
    return { a, n };
  }

  function ringMean(data, n, r) {
    // mean colour of pixels in an annulus around the centre of an n x n block
    let sr = 0, sg = 0, sb = 0, c = 0;
    const cx = n / 2, cy = n / 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dd = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dd < r * 0.95 || dd > r * 1.4) continue;
      const i = (y * n + x) * 4;
      if (data[i + 3] === 0) continue;
      sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; c++;
    }
    return c ? [sr / c, sg / c, sb / c] : null;
  }

  // compute the result of one stamp without touching the picture
  function stampData(d, p, maskArr, off) {
    const ox = off.x, oy = off.y;
    const { a, n } = patch.brush;
    const r = n / 2;
    const x0 = Math.round(p.x - r), y0 = Math.round(p.y - r);
    const ctx = d.base.getContext('2d');
    const dst = ctx.getImageData(x0, y0, n, n);
    const src = ctx.getImageData(x0 + ox, y0 + oy, n, n);
    let shift = [0, 0, 0];
    if (patch.mode === 'heal') {
      const m = Math.ceil(n * 1.45), mo = Math.round((m - n) / 2);
      const bd = ctx.getImageData(x0 - mo, y0 - mo, m, m), bs = ctx.getImageData(x0 + ox - mo, y0 + oy - mo, m, m);
      const rd = ringMean(bd.data, m, r), rs = ringMean(bs.data, m, r);
      if (rd && rs) shift = [rd[0] - rs[0], rd[1] - rs[1], rd[2] - rs[2]];
    }
    const flow = patch.opacity / 100;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const ax = x0 + x, ay = y0 + y;
      if (ax < 0 || ay < 0 || ax >= d.w || ay >= d.h) continue;
      let al = a[y * n + x] * flow;
      if (maskArr) al *= maskArr[ay * d.w + ax] / 255;
      if (al <= 0) continue;
      const i = (y * n + x) * 4;
      if (src.data[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const v = src.data[i + c] + shift[c];
        dst.data[i + c] = dst.data[i + c] + (Math.max(0, Math.min(255, v)) - dst.data[i + c]) * al;
      }
      dst.data[i + 3] = Math.max(dst.data[i + 3], src.data[i + 3] * al);
    }
    return { dst, x0, y0 };
  }

  function stamp(d, p, maskArr) {
    const { dst, x0, y0 } = stampData(d, p, maskArr, patch.off);
    d.base.getContext('2d').putImageData(dst, x0, y0);
  }

  // live preview of the stamp inside the brush outline
  let prevCache = { key: '', cv: null, x0: 0, y0: 0 };
  function healPreview(d, p) {
    if (isFill() || !patch.src || !patch.brush) return null;
    const off = patch.off && patch.aligned ? patch.off : { x: Math.round(patch.src.x - p.x), y: Math.round(patch.src.y - p.y) };
    const key = [Math.round(p.x), Math.round(p.y), off.x, off.y, patch.size, patch.hardness, patch.shape, patch.opacity, patch.mode, d.hi, d.history.length].join(',');
    if (prevCache.key === key) return prevCache;
    try {
      d.flatten();
      const { dst, x0, y0 } = stampData(d, p, d.mask ? d.maskArray() : null, off);
      const cv = U.makeCanvas(dst.width, dst.height);
      cv.getContext('2d').putImageData(dst, 0, 0);
      prevCache = { key, cv, x0, y0 };
    } catch (e) { prevCache = { key, cv: null, x0: 0, y0: 0 }; }
    return prevCache;
  }

  const isFill = () => patch.mode === 'fill';
  // areas painted with the brush in "Fill" mode (red) until one of the fill buttons is pressed
  const markCanvas = (d) => {
    if (!patch.mark || patch.mark.doc !== d || patch.mark.c.width !== d.w || patch.mark.c.height !== d.h) patch.mark = { doc: d, c: U.makeCanvas(d.w, d.h) };
    return patch.mark.c;
  };
  const markDab = (d, a, b) => {
    const g = markCanvas(d).getContext('2d');
    g.save(); g.lineCap = g.lineJoin = patch.shape === 'square' ? 'butt' : 'round'; g.lineWidth = patch.size; g.strokeStyle = g.fillStyle = '#ff3030';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    if (patch.shape === 'square') g.fillRect(b.x - patch.size / 2, b.y - patch.size / 2, patch.size, patch.size); else { g.beginPath(); g.arc(b.x, b.y, patch.size / 2, 0, Math.PI * 2); g.fill(); }
    g.restore();
  };
  // marked area + the active selection, as one mask canvas (null when nothing is marked)
  const fillMaskCanvas = (d) => {
    const c = U.makeCanvas(d.w, d.h), g = c.getContext('2d');
    let any = false;
    if (patch.mark && patch.mark.doc === d) { const m = markCanvas(d).getContext('2d').getImageData(0, 0, d.w, d.h).data; for (let i = 3; i < m.length; i += 4) if (m[i] > 40) { any = true; break; } if (any) g.drawImage(markCanvas(d), 0, 0); }
    if (d.mask) { g.drawImage(d.mask, 0, 0); any = true; }
    return any ? c : null;
  };

  async function contentAware(d, maskCanvas, kind) {
    patch.busy = true;
    const prog = PV.ui.progress();
    const wrap = h('div', null, h('div', null, t('working')), prog.el);
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' }, h('div', { class: 'mbody' }, wrap)));
    document.body.appendChild(overlay);
    await new Promise((r) => setTimeout(r, 30));
    try {
      d.flatten();
      const mask = PV.px.maskFromCanvas(maskCanvas);
      if (kind === 'ai') {
        overlay.remove();
        const ok = await PV.models.work(t('smart_fill'), (pg, ctl) => PV.models.inpaint(d.base, mask, pg, ctl));
        if (ok) d.commit('AI fill');
        patch.busy = false; PV.viewer.requestRender();
        return ok;
      }
      await PV.seg.inpaint(d.base, mask, (f) => prog.set(f, Math.round(f * 100) + '%'));
      d.commit('content aware');
    } catch (e) { PV.ui.message(String(e.message || e)); overlay.remove(); patch.busy = false; return false; }
    overlay.remove();
    patch.busy = false;
    PV.viewer.requestRender();
    return true;
  }

  T.register({
    id: 'patch', icon: 'patch', title: 'tool_patch', cursor: 'crosshair',
    activate() { patch.drag = null; patch.brush = brushAlpha(patch.size, patch.hardness, patch.shape); },
    panel(body) {
      const rebuild = () => { patch.brush = brushAlpha(patch.size, patch.hardness, patch.shape); PV.viewer.requestRender(); };
      body.appendChild(h('div', { class: 'psec modetabs' }, h('div', { class: 'ptitle' }, t('patch_mode')), ui().seg({
        value: patch.mode, onChange: (v) => { patch.mode = v; T.renderPanel(); }, cls: 'tabrow',
        items: [{ v: 'heal', icon: 'heal', label: t('heal') }, { v: 'clone', icon: 'clone', label: t('clone') }, { v: 'fill', icon: 'ai', label: t('patch_fill') }],
      }).el));
      // everything of the chosen mode lives in one box the mode tab opens into
      const inner = h('div', { class: 'secbody' });
      body.appendChild(inner);
      inner.appendChild(h('div', { class: 'psec hintsec' }, h('div', { class: 'hint' }, isFill() ? t('patch_fill_hint') : t('patch_hint'))));
      inner.appendChild(ui().section(t('brush'),
        ui().slider({ label: t('size'), min: 5, max: 400, value: patch.size, onInput: (v) => { patch.size = v; rebuild(); } }).el,
        ui().slider({ label: t('hardness'), min: 0, max: 100, value: patch.hardness, unit: '%', onInput: (v) => { patch.hardness = v; rebuild(); } }).el,
        ui().slider({ label: t('flow'), min: 5, max: 100, value: patch.opacity, unit: '%', onInput: (v) => { patch.opacity = v; } }).el,
        ui().seg({ value: patch.shape, onChange: (v) => { patch.shape = v; rebuild(); }, items: [{ v: 'circle', icon: 'circlesel', label: t('round') }, { v: 'square', icon: 'select', label: t('square') }] }).el));
      if (!isFill()) {
        inner.appendChild(ui().section(t('source'),
          ui().check({ label: t('aligned'), value: patch.aligned, onChange: (v) => { patch.aligned = v; } }).el,
          h('div', { class: 'btnrow' }, ui().btn({ icon: 'eyedrop', label: t('set_source'), onClick: () => { patch.setSrc = true; PV.ui.toast(t('click_source')); } }), T.restoreBtn('compact tight')),
          h('div', { class: 'hint' }, patch.src ? t('source_set') : t('source_not_set'))));
      } else {
        const d = doc();
        const run = async (kind) => {
          const mc = fillMaskCanvas(d);
          if (!mc) { PV.ui.toast(t('fix_paint_first')); return; }
          const ok = await contentAware(d, mc, kind);
          if (ok) { markCanvas(d).getContext('2d').clearRect(0, 0, d.w, d.h); d.clearMask(); T.renderPanel(); }
        };
        inner.appendChild(ui().section(t('selection'),
          h('div', { class: 'btnrow' },
            ui().btn({ label: t('fill_sel'), icon: 'ai', cls: 'primary compact tight', onClick: () => run('content') }),
            ui().btn({ label: t('fill_smart_btn'), icon: 'ai', cls: 'primary compact tight', onClick: () => run('ai') })),
          h('div', { class: 'btnrow' },
            ui().btn({ label: t('clear_marks'), icon: 'trash', cls: 'compact tight', onClick: () => { markCanvas(d).getContext('2d').clearRect(0, 0, d.w, d.h); PV.viewer.requestRender(); } }),
            T.restoreBtn('compact tight'))));
      }
    },
    pointerDown(pt, e) {
      const d = doc();
      if (patch.busy) return false;
      if (!isFill() && (PV.settings.mouseIs('healSource', e, 'Click') || patch.setSrc)) {
        patch.src = { x: Math.round(pt.x), y: Math.round(pt.y) }; patch.setSrc = false; patch.off = null;
        PV.ui.toast(t('source_set')); T.renderPanel(); PV.viewer.requestRender();
        return false;
      }
      d.flatten();
      if (isFill()) {
        patch.drag = { kind: 'mark', last: pt };
        markDab(d, pt, pt); PV.viewer.requestRender();
        return true;
      }
      if (!patch.src) { PV.ui.toast(t('source_not_set')); return false; }
      if (!patch.off || !patch.aligned) patch.off = { x: Math.round(patch.src.x - pt.x), y: Math.round(patch.src.y - pt.y) };
      patch.drag = { kind: 'stamp', last: pt, maskArr: d.mask ? d.maskArray() : null, acc: 0 };
      stamp(d, pt, patch.drag.maskArr);
      PV.viewer.requestRender();
      return true;
    },
    pointerMove(pt) {
      const dr = patch.drag;
      const d = doc();
      patch.hover = pt;
      if (!dr) return;
      if (dr.kind === 'mark') {
        markDab(d, dr.last, pt); dr.last = pt;
      } else {
        const dist = Math.hypot(pt.x - dr.last.x, pt.y - dr.last.y);
        const spacing = Math.max(1.5, patch.size * 0.12);
        const steps = Math.floor(dist / spacing);
        for (let i = 1; i <= steps; i++) {
          const f = (i * spacing) / dist;
          stamp(d, { x: dr.last.x + (pt.x - dr.last.x) * f, y: dr.last.y + (pt.y - dr.last.y) * f }, dr.maskArr);
        }
        if (steps) dr.last = { x: dr.last.x + ((pt.x - dr.last.x) * steps * spacing) / dist, y: dr.last.y + ((pt.y - dr.last.y) * steps * spacing) / dist };
      }
      PV.viewer.requestRender();
    },
    pointerUp() {
      const dr = patch.drag;
      patch.drag = null;
      const d = doc();
      if (!dr) return;
      if (dr.kind === 'mark') { /* marks stay until a fill button is pressed */ }
      else d.commit('patch');
      PV.viewer.requestRender();
    },
    hover(pt) { patch.hover = pt; PV.viewer.canvas.style.cursor = 'none'; PV.viewer.requestRender(); },
    wheel(e) {
      const S = PV.settings, dir = e.deltaY < 0 ? 1 : -1;
      const rebuild = () => { patch.brush = brushAlpha(patch.size, patch.hardness, patch.shape); T.renderPanel(); PV.viewer.requestRender(); };
      if (S.mouseIs('brushSize', e, 'Wheel')) { patch.size = U.clamp(Math.round(patch.size * (dir > 0 ? 1.08 : 1 / 1.08)) + dir, 5, 400); rebuild(); return true; }
      if (S.mouseIs('brushHardness', e, 'Wheel')) { patch.hardness = U.clamp(patch.hardness + dir * 5, 0, 100); rebuild(); return true; }
      if (S.mouseIs('brushFlow', e, 'Wheel')) { patch.opacity = U.clamp(patch.opacity + dir * 5, 5, 100); rebuild(); return true; }
      return false;
    },
    drawOverlay(ctx, d, z) {
      ctx.save();
      ctx.lineWidth = 1.5 / z;
      const r = patch.size / 2;
      const p = patch.hover;
      if (patch.src && !isFill()) {
        const s = patch.drag && patch.off ? { x: patch.drag.last.x + patch.off.x, y: patch.drag.last.y + patch.off.y } : (p && patch.off && patch.aligned ? { x: p.x + patch.off.x, y: p.y + patch.off.y } : patch.src);
        ctx.strokeStyle = '#ffd43b'; ctx.setLineDash([4 / z, 3 / z]);
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s.x - 6 / z, s.y); ctx.lineTo(s.x + 6 / z, s.y); ctx.moveTo(s.x, s.y - 6 / z); ctx.lineTo(s.x, s.y + 6 / z); ctx.stroke();
      }
      if (isFill() && patch.mark && patch.mark.doc === d) { ctx.globalAlpha = 0.5; ctx.drawImage(patch.mark.c, 0, 0); ctx.globalAlpha = 1; }
      if (p && !patch.drag) {
        const pv = healPreview(d, p);
        if (pv && pv.cv) { ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(pv.cv, pv.x0, pv.y0); ctx.restore(); }
      }
      if (p) {
        ctx.setLineDash([]); ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        if (patch.shape === 'square') ctx.rect(p.x - r, p.y - r, patch.size, patch.size); else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },
  });
})();
