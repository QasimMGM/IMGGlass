// Tools: Properties, Size, Crop
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const T = PV.tools;
  const ui = () => PV.ui;
  const doc = () => PV.state.cur;

  // ======================= Properties =======================
  const stripQuotes = (s) => String(s).replace(/^"+|"+$/g, '').replace(/",\s*"/g, ', ');
  const TYPE_NAMES = { jpg: 'JPEG', jpeg: 'JPEG', jpe: 'JPEG', jfif: 'JPEG', png: 'PNG', gif: 'GIF', bmp: 'BMP', webp: 'WEBP', ico: 'ICO', avif: 'AVIF', tif: 'TIFF', tiff: 'TIFF', svg: 'SVG', heic: 'HEIC', heif: 'HEIF', hif: 'HEIF' };

  T.propsBody = function (body, d) {
    {
      if (!d) { body.appendChild(h('div', { class: 'empty' }, t('no_image'))); return; }
      const thumb = U.makeCanvas(1, 1);
      const sc = Math.min(260 / d.w, 160 / d.h, 1);
      const tc = U.resizeCanvas(d.composite(), d.w * sc, d.h * sc);
      tc.className = 'propthumb';
      body.appendChild(tc);
      const row = (k, v) => h('div', { class: 'kv' }, h('div', { class: 'k' }, t(k) + ':'), h('div', { class: 'v' }, v == null || v === '' ? '—' : String(v)));
      const ext = d.path ? U.extname(d.path) : '';
      const box = h('div', { class: 'psec' });
      box.appendChild(row('file_name', d.name));
      box.appendChild(row('file_size', d.fileSize ? U.fmtSize(d.fileSize) : ''));
      const dateRow = row('file_date', '');
      box.appendChild(dateRow);
      box.appendChild(row('file_type', TYPE_NAMES[ext] || ext.toUpperCase()));
      body.appendChild(box);
      body.appendChild(ui().section(t('image_dims'), h('div', { class: 'kv' }, h('div', { class: 'v big' }, `${d.w} × ${d.h}`))));
      const exifBox = h('div', { class: 'psec' });
      body.appendChild(exifBox);
      exifBox.appendChild(h('div', { class: 'ptitle' }, h('span', null, 'EXIF ' + t('data')), PV.ui.icon('camera', 18)));
      if (d.path && PV.api.inTauri) {
        PV.api.fileInfo(d.path).then((fi) => { dateRow.querySelector('.v').textContent = U.fmtDate(fi.modified); }).catch(() => {});
        const show = (list) => {
          const m = {};
          list.forEach((e) => { m[e.tag] = stripQuotes(e.value); });
          const pick = (...keys) => { for (const k of keys) if (m[k]) return m[k]; return ''; };
          const cam = [pick('Make'), pick('Model')].filter(Boolean).join(' ');
          const rows = [
            ['exif_camera', cam.replace(/^(.+) \1/, '$1')], ['exif_lens', pick('LensModel')], ['exif_aperture', pick('FNumber')],
            ['exif_iso', pick('PhotographicSensitivity', 'ISOSpeedRatings')], ['exif_shutter', pick('ExposureTime')],
            ['exif_focal', pick('FocalLength')], ['exif_taken', pick('DateTimeOriginal')],
          ];
          const any = rows.some((r) => r[1]);
          if (!any) { exifBox.appendChild(h('div', { class: 'hint' }, t('no_exif'))); return; }
          rows.forEach(([k, v]) => { if (v) exifBox.appendChild(row(k, v)); });
          const det = h('details', { class: 'exifall' }, h('summary', null, t('exif_all')),
            list.map((e) => h('div', { class: 'kv small' }, h('div', { class: 'k' }, e.tag), h('div', { class: 'v' }, stripQuotes(e.value)))));
          exifBox.appendChild(det);
        };
        if (d.exif) show(d.exif); else PV.api.readExif(d.path).then((l) => { d.exif = l; if (body.isConnected) show(l); });
      } else exifBox.appendChild(h('div', { class: 'hint' }, t('no_exif')));
    }
  };

  // ======================= Size =======================
  const PRESETS = [
    ['A4 (300 dpi) — @P', 2480, 3508], ['A4 (300 dpi) — @L', 3508, 2480], ['A5 (300 dpi) — @P', 1748, 2480], ['A5 (300 dpi) — @L', 2480, 1748], ['10×15 cm (300 dpi)', 1181, 1772],
    ['Instagram 1080×1080', 1080, 1080], ['Instagram 1080×1350', 1080, 1350], ['Story / Reels / WhatsApp 1080×1920', 1080, 1920],
    ['Facebook cover 820×312', 820, 312], ['Facebook post 1200×630', 1200, 630], ['X / Twitter header 1500×500', 1500, 500],
    ['YouTube thumbnail 1280×720', 1280, 720], ['LinkedIn banner 1584×396', 1584, 396], ['HD 1280×720', 1280, 720],
    ['Full HD 1920×1080', 1920, 1080], ['4K 3840×2160', 3840, 2160],
  ];
  const presetLabel = (p) => p[0].replace('@P', t('orient_portrait')).replace('@L', t('orient_landscape'));
  let straightenLine = null;

  // ----- state of the Size tool (kept while the panel is re-drawn) -----
  const sz = {
    unit: null, dpi: 300, link: true, clink: false, qual: 'smooth',
    w: 0, h: 0,                                  // pending image size (px)
    pad: { t: 0, b: 0, l: 0, r: 0 }, cbg: '#ffffff', // pending canvas growth (px) per side
    m: [1, 0, 0, 1], angle: 0, rfill: 'transparent',   // pending rotate / flip (matrix) + free angle
    active: null,                                // which group is shown as live preview: 'size' | 'canvas' | 'rotate'
    key: null, base: null, compo: null, compoKey: null, mode: null,
  };
  const UNITS = ['px', '%', 'mm', 'cm', 'in'];
  const defUnit = () => (UNITS.includes(PV.settings.data.units) ? PV.settings.data.units : 'px');
  const toUnit = (px, unit, dpi, ref) => (unit === 'px' ? px : unit === '%' ? (px / ref) * 100 : unit === 'in' ? px / dpi : unit === 'cm' ? (px / dpi) * 2.54 : (px / dpi) * 25.4);
  const fromUnit = (v, unit, dpi, ref) => (unit === 'px' ? v : unit === '%' ? (v / 100) * ref : unit === 'in' ? v * dpi : unit === 'cm' ? (v / 2.54) * dpi : (v / 25.4) * dpi);
  const fmt = (v, unit) => (unit === 'px' ? Math.round(v) : Math.round(v * 100) / 100);
  PV.bus.on('settings', (k) => { if (k === 'units') sz.unit = null; });

  const mulM = (o, m) => [o[0] * m[0] + o[2] * m[1], o[1] * m[0] + o[3] * m[1], o[0] * m[2] + o[2] * m[3], o[1] * m[2] + o[3] * m[3]];
  const identM = (m) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;
  const swapsAxes = (m) => m[0] === 0;

  function pendingState(d) {
    // forget pending values when the picture itself changed
    const snap = d.history[d.hi];
    if (sz.key !== snap) {
      sz.key = snap; sz.w = d.w; sz.h = d.h; sz.pad = { t: 0, b: 0, l: 0, r: 0 }; sz.m = [1, 0, 0, 1]; sz.angle = 0; sz.active = null; sz.compo = null;
    }
  }
  const hasPending = (d) => {
    if (sz.active === 'size') return sz.w !== d.w || sz.h !== d.h;
    if (sz.active === 'canvas') return sz.pad.t || sz.pad.b || sz.pad.l || sz.pad.r;
    if (sz.active === 'rotate') return !identM(sz.m) || !!sz.angle;
    return false;
  };
  const sizeCompo = (d) => {
    const snap = d.history[d.hi];
    if (!sz.compo || sz.compoKey !== snap) { sz.compo = d.composite(); sz.compoKey = snap; }
    return sz.compo;
  };
  const rotatedBox = (d) => {
    let w = d.w, h = d.h;
    if (swapsAxes(sz.m)) [w, h] = [h, w];
    const a = U.rad(sz.angle), cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    return { w: Math.round(w * cs + h * sn), h: Math.round(w * sn + h * cs), bw: w, bh: h };
  };

  async function applyGroup(d, group) {
    if (group === 'size' && sz.qual === 'ai') {
      const ok = await PV.edit.resizeAI(d, sz.w, sz.h);
      if (ok) { PV.ui.toast(t('done')); T.renderPanel(); }
      return;
    }
    if (group === 'size') PV.edit.resize(d, sz.w, sz.h, sz.qual);
    else if (group === 'canvas') PV.edit.canvasPad(d, sz.pad, T.fillVal(sz.cbg));
    else PV.edit.orient(d, { m: sz.m, angle: sz.angle, fill: T.fillVal(sz.rfill) });
    PV.ui.toast(t('done'));
  }

  function restoreAll(d) {
    sz.key = null;
    const idx = sz.base ? d.history.indexOf(sz.base) : -1;
    if (idx >= 0 && idx !== d.hi) { d.restore(idx); PV.viewer.fitToWindow(d); }
    else { pendingState(d); sz.w = d.w; sz.h = d.h; }
    PV.ui.toast(t('restored'));
    T.renderPanel(); PV.viewer.requestRender();
  }

  T.register({
    id: 'size', icon: 'resize', title: 'tool_size', cursor: 'crosshair',
    activate(isNew) {
      sz.mode = null; straightenLine = null;
      const d = doc();
      if (d && (isNew || !sz.base)) { sz.base = d.history[d.hi]; sz.key = null; }
    },
    deactivate(isNew) { if (isNew) { sz.active = null; sz.key = null; sz.compo = null; } },
    previewActive(d) { pendingState(d); return hasPending(d); },
    panel(body) {
      const d = doc();
      pendingState(d);
      if (!sz.unit) sz.unit = defUnit();
      const rerender = () => { PV.viewer.requestRender(); };
      const bar = (group) => h('div', { class: 'applyrow' },
        ui().btn({ label: t('apply'), icon: 'check', cls: 'primary', onClick: () => { if (!hasPending(d) || sz.active !== group) { PV.ui.toast(t('nothing_to_apply')); return; } applyGroup(d, group); } }),
        ui().btn({ label: t('restore_changes'), icon: 'undo', onClick: () => restoreAll(d) }));
      const mark = (g) => { sz.active = g; rerender(); };

      // ---- unit (shared by the image and canvas sizes) ----
      const refreshers = [];
      const dpiIn = ui().num({ label: 'DPI', value: sz.dpi, min: 30, max: 1200, onChange: (v) => { sz.dpi = v || 300; refreshers.forEach((f) => f()); } });
      const dpiRow = h('div', { style: { display: sz.unit === 'px' || sz.unit === '%' ? 'none' : '' } }, dpiIn.el);
      const unitSel = ui().select({
        label: t('unit'), value: sz.unit,
        options: [sz.unit].concat(UNITS.filter((u) => u !== sz.unit)).map((u) => ({ v: u, l: t(u === '%' ? 'u_percent' : 'u_' + u) })),
        onChange: (v) => { sz.unit = v; dpiRow.style.display = v === 'px' || v === '%' ? 'none' : ''; refreshers.forEach((f) => f()); },
      });
      body.appendChild(ui().section(t('units'), unitSel.el, dpiRow));

      // ---- image size ----
      const wIn = ui().num({ label: t('width'), value: 0, min: 0.01, step: 'any' });
      const hIn = ui().num({ label: t('height'), value: 0, min: 0.01, step: 'any' });
      const showSize = () => { wIn.set(fmt(toUnit(sz.w, sz.unit, sz.dpi, d.w), sz.unit)); hIn.set(fmt(toUnit(sz.h, sz.unit, sz.dpi, d.h), sz.unit)); };
      refreshers.push(showSize);
      showSize();
      wIn.inp.addEventListener('input', () => {
        const v = Number(wIn.inp.value); if (!(v > 0)) return;
        sz.w = Math.max(1, Math.round(fromUnit(v, sz.unit, sz.dpi, d.w)));
        if (sz.link) { sz.h = Math.max(1, Math.round((sz.w * d.h) / d.w)); hIn.set(fmt(toUnit(sz.h, sz.unit, sz.dpi, d.h), sz.unit)); }
        mark('size');
      });
      hIn.inp.addEventListener('input', () => {
        const v = Number(hIn.inp.value); if (!(v > 0)) return;
        sz.h = Math.max(1, Math.round(fromUnit(v, sz.unit, sz.dpi, d.h)));
        if (sz.link) { sz.w = Math.max(1, Math.round((sz.h * d.w) / d.h)); wIn.set(fmt(toUnit(sz.w, sz.unit, sz.dpi, d.w), sz.unit)); }
        mark('size');
      });
      const linkBtn = ui().btn({ icon: 'link', title: t('keep_ratio'), cls: 'icononly mini' + (sz.link ? ' on' : ''), onClick: () => { sz.link = !sz.link; linkBtn.classList.toggle('on', sz.link); } });
      const swapBtn = ui().btn({ icon: 'swapwh', title: t('swap_wh'), cls: 'icononly mini', onClick: () => { const a = sz.w; sz.w = sz.h; sz.h = a; showSize(); mark('size'); } });
      const qual = ui().select({
        label: t('quality'), value: sz.qual,
        options: [{ v: 'smooth', l: t('q_keep') }, { v: 'enhance', l: t('q_enhance') }, { v: 'ai', l: t('q_ai') }, { v: 'pixel', l: t('q_pixel') }],
        onChange: (v) => { sz.qual = v; },
      });
      body.appendChild(ui().section(t('image_size'), h('div', { class: 'ratiorow' }, wIn.el, h('div', { class: 'rbtns' }, linkBtn, swapBtn), hIn.el), qual.el, bar('size')));

      // ---- canvas size (grows equally, or per side with the four arrows) ----
      const cwIn = ui().num({ label: t('width'), value: 0, step: 'any' });
      const chIn = ui().num({ label: t('height'), value: 0, step: 'any' });
      const sideIn = {};
      const sideDef = [['t', 'arrowup', 'pad_top', d.h], ['b', 'arrowdown', 'pad_bottom', d.h], ['l', 'arrowleft', 'pad_left', d.w], ['r', 'arrowright', 'pad_right', d.w]];
      // the box being typed in is never rewritten while it has the cursor (it is tidied when you leave it);
      // otherwise typing 200 in "%" would be changed to e.g. 2.06 after the first digit
      const put = (box, v) => { if (document.activeElement !== box.inp) box.set(v); };
      const showCanvas = () => {
        put(cwIn, fmt(toUnit(d.w + sz.pad.l + sz.pad.r, sz.unit, sz.dpi, d.w), sz.unit));
        put(chIn, fmt(toUnit(d.h + sz.pad.t + sz.pad.b, sz.unit, sz.dpi, d.h), sz.unit));
        sideDef.forEach(([k, , , ref]) => put(sideIn[k], fmt(toUnit(sz.pad[k], sz.unit, sz.dpi, ref), sz.unit)));
      };
      refreshers.push(showCanvas);
      sideDef.forEach(([k, , , ref]) => {
        sideIn[k] = ui().num({ value: 0, step: 'any' });
        sideIn[k].inp.addEventListener('input', () => {
          const v = Number(sideIn[k].inp.value); if (!Number.isFinite(v)) return;
          sz.pad[k] = Math.max(-(ref - 1), Math.round(fromUnit(v, sz.unit, sz.dpi, ref)));
          put(cwIn, fmt(toUnit(d.w + sz.pad.l + sz.pad.r, sz.unit, sz.dpi, d.w), sz.unit));
          put(chIn, fmt(toUnit(d.h + sz.pad.t + sz.pad.b, sz.unit, sz.dpi, d.h), sz.unit));
          mark('canvas');
        });
      });
      cwIn.inp.addEventListener('input', () => {
        const v = Number(cwIn.inp.value); if (!(v > 0)) return;
        const total = Math.max(1, Math.round(fromUnit(v, sz.unit, sz.dpi, d.w)));
        const add = total - d.w;
        sz.pad.l = Math.floor(add / 2); sz.pad.r = add - sz.pad.l;
        if (sz.clink) { const th = Math.max(1, Math.round((total * d.h) / d.w)), ah = th - d.h; sz.pad.t = Math.floor(ah / 2); sz.pad.b = ah - sz.pad.t; }
        showCanvas();
        mark('canvas');
      });
      chIn.inp.addEventListener('input', () => {
        const v = Number(chIn.inp.value); if (!(v > 0)) return;
        const total = Math.max(1, Math.round(fromUnit(v, sz.unit, sz.dpi, d.h)));
        const add = total - d.h;
        sz.pad.t = Math.floor(add / 2); sz.pad.b = add - sz.pad.t;
        if (sz.clink) { const tw = Math.max(1, Math.round((total * d.w) / d.h)), aw = tw - d.w; sz.pad.l = Math.floor(aw / 2); sz.pad.r = aw - sz.pad.l; }
        showCanvas();
        mark('canvas');
      });
      [cwIn, chIn].concat(Object.values(sideIn)).forEach((b) => b.inp.addEventListener('change', () => showCanvas()));
      showCanvas();
      const clinkBtn = ui().btn({ icon: 'link', title: t('keep_ratio'), cls: 'icononly mini' + (sz.clink ? ' on' : ''), onClick: () => { sz.clink = !sz.clink; clinkBtn.classList.toggle('on', sz.clink); } });
      const cbg = fillRow(sz, 'cbg', () => rerender());
      const cswap = ui().btn({ icon: 'swapwh', title: t('swap_wh'), cls: 'icononly mini', onClick: () => {
        const tw = d.w + sz.pad.l + sz.pad.r, th = d.h + sz.pad.t + sz.pad.b;
        const aw = th - d.w, ah = tw - d.h;
        sz.pad.l = Math.floor(aw / 2); sz.pad.r = aw - sz.pad.l; sz.pad.t = Math.floor(ah / 2); sz.pad.b = ah - sz.pad.t;
        showCanvas(); mark('canvas');
      } });
      const cpreset = ui().select({
        label: t('presets'), value: '',
        options: [{ v: '', l: '—' }].concat(PRESETS.map((p, i) => ({ v: String(i), l: presetLabel(p) }))),
        onChange: (v) => {
          if (v === '') return;
          const p = PRESETS[+v], aw = p[1] - d.w, ah = p[2] - d.h;
          sz.pad.l = Math.floor(aw / 2); sz.pad.r = aw - sz.pad.l; sz.pad.t = Math.floor(ah / 2); sz.pad.b = ah - sz.pad.t;
          sz.clink = false; clinkBtn.classList.remove('on'); showCanvas(); mark('canvas');
        },
      });
      const cell = (k, icon) => h('div', { class: 'padcell2' }, ui().icon(icon, 14), sideIn[k].el);
      const cross = h('div', { class: 'padrow' }, cell('t', 'arrowup'), cell('b', 'arrowdown'), cell('l', 'arrowleft'), cell('r', 'arrowright'));
      body.appendChild(ui().section(t('canvas_size'), h('div', { class: 'ratiorow' }, cwIn.el, h('div', { class: 'rbtns' }, clinkBtn, cswap), chIn.el), h('div', { class: 'hint' }, t('canvas_equal_hint')),
        cross, h('div', { class: 'hint' }, t('canvas_add_hint')), cpreset.el, cbg.el, bar('canvas')));

      // ---- rotate & flip ----
      const ib = (icon, title, fn) => ui().btn({ icon, title, onClick: fn, cls: 'icononly' });
      const flipBtns = {};
      const markFlips = () => { flipBtns.h.classList.toggle('on', sz.m[0] === -1 || sz.m[1] === -1 || sz.m[2] === -1 || (sz.m[1] === 1 && sz.m[2] === 1)); flipBtns.v.classList.toggle('on', false); };
      const ang = ui().slider({ label: t('angle'), value: sz.angle, min: -180, max: 180, step: 0.1, unit: '°', hardMax: 360, onInput: (v) => { sz.angle = v || 0; mark('rotate'); } });
      const rbg = fillRow(sz, 'rfill', () => mark('rotate'));
      const stBtn = ui().btn({
        icon: 'line', title: t('straighten') + ' — ' + t('straighten_hint'), cls: 'icononly mini' + (sz.mode === 'straighten' ? ' on' : ''),
        onClick: () => { sz.mode = sz.mode === 'straighten' ? null : 'straighten'; stBtn.classList.toggle('on', sz.mode === 'straighten'); if (sz.mode) PV.ui.toast(t('straighten_hint')); },
      });
      ang.el.querySelector('.srow').appendChild(stBtn); // the small straighten button sits at the end of the angle line
      const op = (m) => () => { sz.m = mulM(m, sz.m); mark('rotate'); };
      flipBtns.h = ib('fliph', t('flip_h'), op([-1, 0, 0, 1]));
      flipBtns.v = ib('flipv', t('flip_v'), op([1, 0, 0, -1]));
      body.appendChild(ui().section(t('rotate_flip'),
        h('div', { class: 'btnrow' }, ib('rotl', t('rotate_left'), op([0, -1, 1, 0])), ib('rotr', t('rotate_right'), op([0, 1, -1, 0])), flipBtns.h, flipBtns.v),
        ang.el,
        rbg.el,
        bar('rotate')));
      body.appendChild(h('div', { class: 'hint' }, t('pending_hint')));
    },
    pointerDown(pt) {
      if (sz.mode !== 'straighten') return false;
      straightenLine = { a: pt, b: pt };
      return true;
    },
    pointerMove(pt) { if (straightenLine) { straightenLine.b = pt; PV.viewer.requestRender(); } },
    pointerUp() {
      if (!straightenLine) return;
      const l = straightenLine; straightenLine = null;
      const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y;
      if (Math.hypot(dx, dy) * doc().zoom < 15) { PV.viewer.requestRender(); return; }
      let a = U.deg(Math.atan2(dy, dx));
      while (a > 90) a -= 180;
      while (a <= -90) a += 180;
      const rot = Math.abs(a) <= 45 ? -a : (a > 0 ? 90 - a : -90 - a);
      sz.mode = null;
      sz.angle = Math.round(rot * 10) / 10;
      sz.active = 'rotate';
      T.renderPanel(); PV.viewer.requestRender();
    },
    drawOverlay(ctx, d, z) {
      if (straightenLine) {
        ctx.save();
        ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 2 / z;
        ctx.beginPath(); ctx.moveTo(straightenLine.a.x, straightenLine.a.y); ctx.lineTo(straightenLine.b.x, straightenLine.b.y); ctx.stroke();
        ctx.restore();
      }
      pendingState(d);
      if (!hasPending(d)) return;
      const img = sizeCompo(d);
      const px = 1 / z;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      const cx = d.w / 2, cy = d.h / 2;
      const outline = (x, y, w, h) => { ctx.setLineDash([6 * px, 4 * px]); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = '#2f7df6'; ctx.strokeRect(x, y, w, h); ctx.setLineDash([]); };
      const tag = (text, x, y) => {
        ctx.font = `${12 * px}px "Segoe UI", sans-serif`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.direction = 'ltr';
        const w = ctx.measureText(text).width + 10 * px;
        ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(x, y - 20 * px, w, 18 * px);
        ctx.fillStyle = '#fff'; ctx.fillText(text, x + 5 * px, y - 11 * px);
      };
      if (sz.active === 'size') {
        const sx = sz.w / d.w, sy = sz.h / d.h, n = 1 / Math.max(sx, sy);
        const w = d.w * sx * n, h = d.h * sy * n;
        ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
        outline(cx - w / 2, cy - h / 2, w, h);
        tag(`${sz.w} × ${sz.h} px`, cx - w / 2, cy - h / 2);
      } else if (sz.active === 'canvas') {
        const p = sz.pad, nx = -p.l, ny = -p.t, nw = d.w + p.l + p.r, nh = d.h + p.t + p.b;
        if (sz.cbg === 'transparent') { ctx.fillStyle = 'rgba(128,128,128,0.35)'; } else ctx.fillStyle = T.fillVal(sz.cbg);
        ctx.fillRect(nx, ny, nw, nh);
        ctx.drawImage(img, 0, 0, d.w, d.h);
        // shade what will be cut away
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.beginPath(); ctx.rect(0, 0, d.w, d.h); ctx.rect(Math.max(0, nx), Math.max(0, ny), Math.max(0, Math.min(d.w, nx + nw) - Math.max(0, nx)), Math.max(0, Math.min(d.h, ny + nh) - Math.max(0, ny))); ctx.fill('evenodd');
        outline(nx, ny, nw, nh);
        tag(`${nw} × ${nh} px`, nx, ny);
      } else if (sz.active === 'rotate') {
        const bx = rotatedBox(d);
        if (sz.angle && sz.rfill !== 'transparent') { ctx.fillStyle = T.fillVal(sz.rfill); ctx.fillRect(cx - bx.w / 2, cy - bx.h / 2, bx.w, bx.h); }
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(U.rad(sz.angle));
        ctx.transform(sz.m[0], sz.m[1], sz.m[2], sz.m[3], 0, 0);
        ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h);
        ctx.restore();
        outline(cx - bx.w / 2, cy - bx.h / 2, bx.w, bx.h);
        tag(`${bx.w} × ${bx.h} px`, cx - bx.w / 2, cy - bx.h / 2);
      }
      ctx.restore();
    },
  });

  // ======================= Crop =======================
  const ASPECTS = [['free', 0], ['original', -1], ['1:1', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9], ['16:10', 16 / 10], ['3:4', 3 / 4], ['2:3', 2 / 3], ['9:16', 9 / 16]];
  // "background" row: tick = fill the new / empty area with this colour, no tick = leave it transparent
  const fillRow = (st, k, onChange) => {
    st[k + 'Col'] = st[k] !== 'transparent' ? st[k] : (st[k + 'Col'] || '#ffffff');
    return ui().colorRow({
      label: t('background'), checked: st[k] !== 'transparent', value: st[k + 'Col'],
      onToggle: (v) => { st[k] = v ? st[k + 'Col'] : 'transparent'; onChange(); },
      onInput: (v) => { st[k + 'Col'] = v; if (st[k] !== 'transparent') st[k] = v; onChange(); },
    });
  };
  const crop = { base: null, rect: null, aspect: 'free', ref: [0.5, 0.5], extend: true, bg: '#ffffff', drag: null, inputs: null };

  const aspectValue = (d) => {
    const a = ASPECTS.find((x) => x[0] === crop.aspect);
    if (!a || a[1] === 0) return 0;
    return a[1] === -1 ? d.w / d.h : a[1];
  };

  function cropHandles(r, z) {
    const out = {};
    [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]].forEach(([id, fx, fy]) => {
      out[id] = { x: r.x + fx * r.w, y: r.y + fy * r.h, fx: fx * 2 - 1, fy: fy * 2 - 1 };
    });
    return out;
  }

  function syncInputs() {
    if (!crop.inputs || !crop.rect) return;
    const r = crop.rect;
    crop.inputs.w.set(Math.round(r.w)); crop.inputs.h.set(Math.round(r.h));
  }

  function clampRect(r, d) {
    if (crop.extend) return r;
    const x0 = U.clamp(r.x, 0, d.w), y0 = U.clamp(r.y, 0, d.h);
    const x1 = U.clamp(r.x + r.w, 0, d.w), y1 = U.clamp(r.y + r.h, 0, d.h);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  function fitAspect(r, d, anchorFx, anchorFy) {
    const a = aspectValue(d);
    if (!a) return r;
    let w = r.w, hh = r.h;
    if (w / hh > a) w = hh * a; else hh = w / a;
    const x = anchorFx < 0 ? r.x + r.w - w : anchorFx > 0 ? r.x : r.x + (r.w - w) / 2;
    const y = anchorFy < 0 ? r.y + r.h - hh : anchorFy > 0 ? r.y : r.y + (r.h - hh) / 2;
    return { x, y, w, h: hh };
  }

  T.register({
    id: 'crop', icon: 'crop', title: 'tool_crop', cursor: 'crosshair',
    activate(isNew) { const d = doc(); crop.rect = d ? { x: 0, y: 0, w: d.w, h: d.h } : null; crop.drag = null; if (d && (isNew || !crop.base)) crop.base = d.history[d.hi]; },
    deactivate(isNew) { crop.rect = null; if (isNew) crop.base = null; },
    panel(body) {
      const d = doc();
      if (!crop.rect) crop.rect = { x: 0, y: 0, w: d.w, h: d.h };
      const asp = ui().select({
        label: t('aspect'), value: crop.aspect,
        options: ASPECTS.map((a) => ({ v: a[0], l: a[0] === 'free' ? t('free') : a[0] === 'original' ? t('original') : a[0] })),
        onChange: (v) => { crop.aspect = v; crop.rect = fitAspect(crop.rect, d, 0, 0); crop.rect = clampRect(crop.rect, d); syncInputs(); PV.viewer.requestRender(); },
      });
      // typed sizes grow / shrink around the reference point (centre, a side or a corner)
      const resizeAround = (w, hh) => {
        const r = crop.rect, fx = crop.ref[0], fy = crop.ref[1], ax = r.x + fx * r.w, ay = r.y + fy * r.h;
        crop.rect = clampRect({ x: ax - fx * w, y: ay - fy * hh, w, h: hh }, d);
        syncInputs(); PV.viewer.requestRender();
      };
      const nw = ui().num({ label: t('width'), value: d.w, min: 1, onChange: (v) => { const w = Math.max(1, v), a = aspectValue(d); resizeAround(w, a ? w / a : crop.rect.h); } });
      const nh = ui().num({ label: t('height'), value: d.h, min: 1, onChange: (v) => { const hh = Math.max(1, v), a = aspectValue(d); resizeAround(a ? hh * a : crop.rect.w, hh); } });
      const refBtns = [];
      const refGrid = h('div', { class: 'refgrid', title: t('crop_ref_hint') }, [0, 0.5, 1].map((fy) => [0, 0.5, 1].map((fx) => {
        const b = h('button', { type: 'button', class: 'refdot' + (crop.ref[0] === fx && crop.ref[1] === fy ? ' on' : ''), onclick: () => { crop.ref = [fx, fy]; refBtns.forEach((q) => q.el.classList.toggle('on', q.fx === crop.ref[0] && q.fy === crop.ref[1])); } });
        refBtns.push({ el: b, fx, fy }); return b;
      })).flat());
      crop.inputs = { w: nw, h: nh };
      syncInputs();
      const ext = ui().check({ label: t('crop_extend'), value: crop.extend, onChange: (v) => { crop.extend = v; } });
      const bg = fillRow(crop, 'bg', () => PV.viewer.requestRender());
      body.appendChild(ui().section(t('crop_area'), asp.el, h('div', { class: 'cropsize' }, nw.el, nh.el, h('div', { class: 'refwrap' }, h('div', { class: 'refcap' }, t('crop_ref')), refGrid)), ext.el, bg.el,
        h('div', { class: 'applyrow' },
          ui().btn({ label: t('crop'), icon: 'crop', cls: 'primary', onClick: () => doCrop() }),
          ui().btn({ label: t('reset'), icon: 'refresh', onClick: () => { crop.aspect = 'original'; crop.rect = { x: 0, y: 0, w: d.w, h: d.h }; T.renderPanel(); PV.viewer.requestRender(); } })),
        h('div', { class: 'hint' }, t('crop_hint'))));

      // trim
      const mode = ui().select({
        label: t('trim_mode'), value: 'transparent',
        options: [{ v: 'transparent', l: t('trim_transparent') }, { v: 'color', l: t('trim_color') }],
      });
      const tol = ui().slider({ label: t('tolerance'), min: 0, max: 60, value: 8 });
      body.appendChild(ui().section(t('trim'), mode.el, tol.el, h('div', { class: 'applyrow' },
        ui().btn({
          label: t('trim'), icon: 'crop', onClick: () => {
            const r = PV.edit.trimRect(d, mode.get(), tol.get());
            if (!r) { PV.ui.toast(t('trim_nothing')); return; }
            if (r.w === d.w && r.h === d.h) { PV.ui.toast(t('trim_nothing')); return; }
            PV.edit.crop(d, r, 'transparent'); T.select('crop');
          },
        }),
        ui().btn({
          label: t('restore_changes'), icon: 'undo', onClick: () => {
            const i = crop.base ? d.history.indexOf(crop.base) : -1;
            if (i < 0 || i === d.hi) { PV.ui.toast(t('nothing_to_restore')); return; }
            d.restore(i); PV.viewer.fitToWindow(d); crop.rect = { x: 0, y: 0, w: d.w, h: d.h }; T.renderPanel(); PV.viewer.requestRender(); PV.ui.toast(t('restored'));
          },
        }),
        d.mask ? ui().btn({ label: t('crop_to_selection'), icon: 'select', onClick: () => { const r = PV.edit.maskBounds(d); if (r) { PV.edit.crop(d, r, 'transparent'); T.select('crop'); } } }) : null)));
    },
    pointerDown(pt) {
      const d = doc();
      const z = d.zoom;
      const r = crop.rect;
      const tol = 10 / z;
      const hs = cropHandles(r, z);
      for (const id in hs) {
        if (Math.hypot(pt.x - hs[id].x, pt.y - hs[id].y) <= tol) { crop.drag = { kind: 'resize', fx: hs[id].fx, fy: hs[id].fy, r0: Object.assign({}, r) }; return true; }
      }
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) { crop.drag = { kind: 'move', start: pt, r0: Object.assign({}, r) }; return true; }
      crop.drag = { kind: 'new', start: pt };
      crop.rect = { x: pt.x, y: pt.y, w: 1, h: 1 };
      return true;
    },
    pointerMove(pt, e) {
      const d = doc();
      const dr = crop.drag;
      if (!dr) return;
      if (dr.kind === 'move') {
        let nx = dr.r0.x + pt.x - dr.start.x, ny = dr.r0.y + pt.y - dr.start.y;
        if (!crop.extend) { nx = U.clamp(nx, 0, d.w - dr.r0.w); ny = U.clamp(ny, 0, d.h - dr.r0.h); }
        crop.rect = { x: Math.round(nx), y: Math.round(ny), w: dr.r0.w, h: dr.r0.h };
      } else if (dr.kind === 'new') {
        let x1 = pt.x, y1 = pt.y;
        const a = aspectValue(d);
        let w = x1 - dr.start.x, hh = y1 - dr.start.y;
        if (a) { const k = Math.max(Math.abs(w) / a, Math.abs(hh)); w = Math.sign(w || 1) * k * a; hh = Math.sign(hh || 1) * k; }
        crop.rect = clampRect({ x: Math.min(dr.start.x, dr.start.x + w), y: Math.min(dr.start.y, dr.start.y + hh), w: Math.max(1, Math.abs(w)), h: Math.max(1, Math.abs(hh)) }, d);
      } else {
        const r0 = dr.r0;
        let x0 = r0.x, x1 = r0.x + r0.w, y0 = r0.y, y1 = r0.y + r0.h;
        const sym = e && (e.shiftKey || e.ctrlKey);
        const mx = r0.x + r0.w / 2, my = r0.y + r0.h / 2;
        if (dr.fx !== 0) { if (sym) { const hf = Math.abs(pt.x - mx); x0 = mx - hf; x1 = mx + hf; } else if (dr.fx === -1) x0 = pt.x; else x1 = pt.x; }
        if (dr.fy !== 0) { if (sym) { const hf = Math.abs(pt.y - my); y0 = my - hf; y1 = my + hf; } else if (dr.fy === -1) y0 = pt.y; else y1 = pt.y; }
        let r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(1, Math.abs(x1 - x0)), h: Math.max(1, Math.abs(y1 - y0)) };
        if (aspectValue(d)) r = fitAspect(r, d, sym || dr.fx === 0 ? 0 : dr.fx * -1, sym || dr.fy === 0 ? 0 : dr.fy * -1);
        crop.rect = clampRect(r, d);
      }
      const r = crop.rect;
      crop.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) };
      syncInputs();
      PV.viewer.requestRender();
    },
    pointerUp() { crop.drag = null; },
    hover(pt) {
      const d = doc(); const r = crop.rect;
      if (!r) return;
      const hs = cropHandles(r, d.zoom);
      let cur = 'crosshair';
      for (const id in hs) if (Math.hypot(pt.x - hs[id].x, pt.y - hs[id].y) <= 10 / d.zoom) { cur = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' }[id]; }
      if (cur === 'crosshair' && pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) cur = 'move';
      PV.viewer.canvas.style.cursor = cur;
    },
    dblClick() { doCrop(); },
    drawOverlay(ctx, d, z) {
      const r = crop.rect;
      if (!r) return;
      const { w: vw, h: vh } = PV.viewer.size();
      const X0 = -d.px / z - 10, Y0 = -d.py / z - 10, X1 = (vw - d.px) / z + 10, Y1 = (vh - d.py) / z + 10;
      ctx.save();
      // the part of the crop frame that lies outside the picture shows the background colour that will fill it
      if (crop.extend && (r.x < 0 || r.y < 0 || r.x + r.w > d.w || r.y + r.h > d.h)) {
        ctx.save();
        ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
        ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.rect(0, 0, d.w, d.h);
        ctx.fillStyle = crop.bg === 'transparent' ? 'rgba(128,128,128,0.35)' : T.fillVal(crop.bg);
        ctx.fill('evenodd');
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.rect(X0, Y0, X1 - X0, Y1 - Y0); ctx.rect(r.x, r.y, r.w, r.h);
      ctx.fill('evenodd');
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 / z;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1 / z;
      ctx.beginPath();
      for (let i = 1; i < 3; i++) { ctx.moveTo(r.x + (r.w * i) / 3, r.y); ctx.lineTo(r.x + (r.w * i) / 3, r.y + r.h); ctx.moveTo(r.x, r.y + (r.h * i) / 3); ctx.lineTo(r.x + r.w, r.y + (r.h * i) / 3); }
      ctx.stroke();
      const hs = cropHandles(r, z), s = 9 / z;
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2f7df6'; ctx.lineWidth = 1.5 / z;
      for (const id in hs) { ctx.beginPath(); ctx.rect(hs[id].x - s / 2, hs[id].y - s / 2, s, s); ctx.fill(); ctx.stroke(); }
      // size badge
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      const label = `${Math.round(r.w)} × ${Math.round(r.h)}`;
      ctx.font = `${12 / z}px "Segoe UI", sans-serif`;
      const tw = ctx.measureText(label).width;
      ctx.fillRect(r.x, r.y - 20 / z, tw + 10 / z, 18 / z);
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr'; ctx.textAlign = 'left';
      ctx.fillText(label, r.x + 5 / z, r.y - 11 / z);
      ctx.restore();
    },
  });

  function doCrop() {
    const d = doc();
    const r = crop.rect;
    if (!d || !r) return;
    if (r.w === d.w && r.h === d.h && r.x === 0 && r.y === 0) { PV.ui.toast(t('crop_nothing')); return; }
    PV.edit.crop(d, r, T.fillVal(crop.bg));
    crop.rect = { x: 0, y: 0, w: d.w, h: d.h };
    PV.viewer.fitToWindow(d);
    T.renderPanel();
  }
  T.cropApply = doCrop;
})();
