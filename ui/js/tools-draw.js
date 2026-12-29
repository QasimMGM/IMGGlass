// Tools: Draw (shapes, pen, arrows, emoji...), Text (+tables), Image (insert pictures), Color
(function () {
  const U = PV.util;
  const O = PV.objs;
  const OE = PV.oe;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const T = PV.tools;
  const ui = () => PV.ui;
  const doc = () => PV.state.cur;

  PV.state.style = O.styleDefaults();
  PV.state.style.sw = 1;
  const st = () => PV.state.style;
  const LINEISH = ['line', 'arrow', 'free', 'pen'];

  const EMOJIS = ['😀', '😂', '😍', '😎', '🤔', '😢', '😡', '👍', '👎', '👏', '🙏', '💪', '❤️', '🔥', '⭐', '✨', '🎉', '✅', '❌', '⚠️', '❓', '❗', '💡', '📌', '📍', '🔒', '🔔', '🏆', '🎯', '🚀', '☀️', '🌙', '☁️', '⚡', '🌈', '🍀', '🌸', '🐱', '🐶', '🦋', '🍎', '☕', '🎁', '📷', '📞', '✉️', '🏠', '🚗'];

  // ---------- create objects with the current default style ----------
  function base(type, props) {
    const s = st();
    const o = O.make(type, Object.assign({ fill: s.fill, stroke: s.stroke, sw: s.sw, fillOn: s.fillOn, strokeOn: s.strokeOn, dash: s.dash, opacity: s.opacity,
      shadow: s.shadow, shBlur: s.shBlur, shDx: s.shDx, shDy: s.shDy, shColor: s.shColor, blur: s.blur, gradient: s.gradient, g2: s.g2, gAngle: s.gAngle, gType: s.gType || 'linear', gstops: s.gstops ? JSON.parse(JSON.stringify(s.gstops)) : null }, props || {}));
    if (LINEISH.includes(type)) { o.stroke = s.stroke; o.strokeOn = true; o.fillOn = type === 'pen' ? false : false; if (o.sw < 1) o.sw = 4; }
    return o;
  }

  // what the user changed on a dimension / lens is kept for the next one drawn in this session
  PV.bus.on('history', () => {
    try {
      const d = PV.state.cur, one = d && OE.single();
      if (!one) return;
      if (one.dim) Object.assign(draw.dim, { unit: one.unit, dec: one.dec, fs: one.fs, ext: one.ext, k: one.k, ulabel: one.ulabel, stroke: one.stroke, sw: one.sw, tcol: one.tcol || draw.dim.tcol, plate: one.plate !== false });
      else if (one.type === 'lens') { draw.lensMag = one.mag; draw.lensAw = one.aw; draw.lensD = Math.round(one.w); draw.lensStroke = one.stroke; draw.lensSw = one.sw; }
    } catch (e) { /* ignore */ }
  });

  // ======================= Draw =======================
  const draw = { sub: 'select', sides: 5, inner: 0.45, top: 0.6, tskew: 0, pskew: 30, rlv: 0, rrv: 0, rtx: 0, head: 'none', lensMag: 2.5, lensAw: 45, lensD: 0, lensStroke: null, lensSw: null, dim: { unit: 'px', dec: 0, fs: 28, ext: 24, k: 1, ulabel: '', mode: 'free', stroke: '#000000', sw: 3, tcol: '#ffffff', plate: true },
    sp: { turns: 4, a1: 0, a2: 360 }, pg: { rings: 5, spokes: 8, a1: 0, a2: 360 }, cg: { teeth: 12, holeP: 30, rootP: 78, tipP: 35, gapP: 30, tr: 0, gr: 0 }, qr: { text: '', ec: 'M', qm: 2, qfg: '#000000', qbg: '#ffffff', bgOn: true }, arcMode: 'open', a1: 200, a2: 340, radius: 0, emoji: '😀', badge: 1, penFill: true, click: 'left', hole: 0, s1: 0, s2: 360, last: {} };
  const pen = { obj: null, drag: null, cursor: null };
  let creating = null;

  const SUBS = [
    ['select', 'mouse', 'sub_select'], ['pen', 'pen', 'sub_pen'], ['pencil', 'pencil', 'sub_pencil'], ['line', 'line', 'sub_line'],
    ['barrow', 'blockarrow', 'sub_barrow'], ['brace', 'brace', 'sub_brace'], ['mark', 'checkmark', 'sub_mark'],
    ['dim', 'dimension', 'sub_dim'], ['scale', 'scalebar', 'sub_scale'], ['lens', 'lens', 'sub_lens'], ['fx', 'blurfx', 'sub_fx'], ['spot', 'spotlight', 'sub_spot'],
    ['rect', 'rect', 'sub_rect'], ['ellipse', 'ellipse', 'sub_ellipse'], ['polygon', 'polygon', 'sub_polygon'], ['star', 'starshape', 'sub_star'],
    ['tri', 'triangle', 'sub_tri'], ['trap', 'trapezoid', 'sub_trap'], ['para', 'parallelogram', 'sub_para'], ['rhomb', 'rhombus', 'sub_rhomb'],
    ['heart', 'heart', 'sub_heart'], ['plus', 'plus', 'sub_plus'], ['crescent', 'crescent', 'sub_crescent'], ['cloud', 'cloud', 'sub_cloud'], ['flower', 'flower', 'sub_flower'],
    ['arc', 'arc', 'sub_arc'], ['wave', 'wave', 'sub_wave'], ['spiral', 'spiral', 'sub_spiral'], ['polar', 'polargrid', 'sub_polar'], ['cog', 'cog', 'sub_cog'],
    ['grid', 'gridlines', 'sub_grid'], ['pbar', 'progress', 'sub_pbar'],
    ['emoji', 'emoji', 'sub_emoji'], ['badge', 'number', 'sub_badge'], ['mouse', 'mouseobj', 'sub_mouse'], ['qr', 'qrcode', 'sub_qr'],
  ];
  // tool groups: [id, icon, [sub ids], title key]
  const GROUPS = [
    ['open', 'pen', ['pen', 'pencil', 'line', 'arc', 'spiral', 'wave', 'brace', 'mark'], 'grp_open'],
    ['closed', 'rect', ['rect', 'tri', 'trap', 'para', 'rhomb', 'polygon', 'star', 'ellipse', 'heart', 'plus', 'crescent', 'cloud', 'flower', 'cog', 'barrow'], 'grp_closed'],
    ['measure', 'dimension', ['dim', 'scale', 'grid', 'polar', 'pbar'], 'grp_measure'],
    ['fx', 'blurfx', ['lens', 'fx', 'spot'], 'grp_fx'],
    ['symbols', 'emoji', ['emoji', 'badge', 'mouse', 'qr'], 'grp_symbols'],
  ];
  // shapes that are polygons with a `shape` id
  const POLY_SHAPES = ['tri', 'trap', 'para', 'rhomb', 'heart', 'plus', 'crescent', 'flower', 'barrow'];

  // defaults of the parameters of the newer tools; changes are remembered for the next shape of the session
  const PM = {
    carrow: { bend: 35 }, barrow: { bw: 50, hl: 45, hw: 100, bb: 0, dbl: false }, brace: { style: 'curly' }, mark: { kind: 'check', ring: false },
    scale: { segs: 4 }, fx: { mode: 'blur', amt: 12, shape: 'rect' }, spot: { dim: 65, shape: 'rect', feather: 0 },
    plus: { thv: 34, thh: 34 }, crescent: { cut: 40, ir: 85 }, cloud: { bumps: 8, pf: 18 }, flower: { n: 8, dep: 45 },
    wave: { per: 3, style: 'wave' }, grid: { cols: 4, rows: 4 }, pbar: { val: 65, round: true, txt: true },
  };
  const DEFSIZE = { barrow: [240, 120], brace: [50, 200], mark: [100, 100], scale: [300, 24], fx: [240, 140], spot: [260, 180], heart: [160, 150], plus: [140, 140], crescent: [140, 160], cloud: [240, 160], flower: [160, 160], wave: [300, 60], grid: [240, 240], pbar: [300, 32], cog: [160, 160], spiral: [160, 160], polar: [160, 160] };
  const memKey = (o) => (o.type === 'polygon' ? o.shape : o.type === 'arrow' && !o.dim ? 'carrow' : o.type);

  function typeOf(sub) { return sub === 'pencil' ? 'free' : (sub === 'star' || POLY_SHAPES.includes(sub)) ? 'polygon' : sub === 'badge' ? 'badge' : (sub === 'dim' || sub === 'line') ? 'arrow' : sub; }


  function startCreate(pt) {
    const sub = draw.sub;
    const type = typeOf(sub);
    const o = base(type);
    if (type === 'polygon') { o.sides = draw.sides; o.star = sub === 'star'; o.inner = draw.inner; if (sub === 'trap') { o.shape = 'trap'; o.top = draw.top; o.skew = draw.tskew; } if (sub === 'para') { o.shape = 'para'; o.skew = draw.pskew; } if (sub === 'rhomb') { o.shape = 'rhomb'; o.lv = draw.rlv; o.rv = draw.rrv; o.ax = draw.rtx; } if (sub === 'tri') { o.shape = 'tri'; o.ax = draw.ttx || 0; } }
    if (type === 'polygon' && POLY_SHAPES.includes(sub)) { o.shape = sub; Object.assign(o, PM[sub] || {}); }
    if (['brace', 'mark', 'scale', 'fx', 'spot', 'cloud', 'wave', 'grid', 'pbar'].includes(type)) Object.assign(o, PM[type]);
    if (type === 'brace' || type === 'wave' || type === 'grid' || type === 'mark') { o.strokeOn = true; o.fillOn = false; if (o.sw < 3) o.sw = 4; }
    if (type === 'mark') { o.stroke = o.kind === 'cross' ? '#e03a3a' : '#1fa84a'; o.sw = 12; }
    if (type === 'scale') { const D = draw.dim; Object.assign(o, { unit: D.unit, k: D.k, ulabel: D.ulabel, dec: D.dec, fs: 22, fill: '#ffffff', stroke: '#000000', sw: 2, fillOn: true, strokeOn: true }); }
    if (type === 'fx') { o.fill = '#000000'; o.strokeOn = false; }
    if (type === 'spot') { o.fill = '#000000'; o.strokeOn = false; }
    if (type === 'pbar') { o.fill = '#2f7df6'; o.strokeOn = false; }
    if (type === 'rect') o.radius = draw.radius;
    if (type === 'ellipse') { o.hole = draw.hole; o.s1 = draw.s1; o.s2 = draw.s2; }
    if (type === 'arrow') o.head = draw.head;
    if (sub === 'dim') {
      const D = draw.dim;
      Object.assign(o, { dim: true, head: 'double', unit: D.unit, dec: D.dec, fs: D.fs, ext: D.ext, k: D.k, ulabel: D.ulabel, mode: D.mode, stroke: D.stroke, sw: D.sw, tcol: D.tcol, plate: D.plate, strokeOn: true });
    }
    if (type === 'spiral') Object.assign(o, draw.sp, { fillOn: false, strokeOn: true });
    if (type === 'polar') Object.assign(o, draw.pg, { fillOn: false, strokeOn: true });
    if (type === 'cog') Object.assign(o, draw.cg);
    if (type === 'qr') Object.assign(o, draw.qr, { text: draw.qr.text || (PV.settings.data.qrText || 'IMGGlass') });
    if (type === 'arc') { o.mode = draw.arcMode; o.a1 = draw.a1; o.a2 = draw.a2; o.fillOn = draw.arcMode !== 'open' && st().fillOn; }
    if (type === 'emoji') o.ch = draw.emoji;
    if (type === 'badge') { o.ncol = draw.ncol || '#ffffff'; o.n = draw.badge; o.fill = st().fill; o.stroke = PV.state.badgeStroke || '#ffffff'; }
    if (type === 'mouse') { o.click = draw.click; }
    if (type === 'lens') {
      const dd = doc(), D0 = draw.lensD || Math.max(110, Math.round(Math.min(dd.w, dd.h) * 0.22));
      o.mag = draw.lensMag; o.aw = draw.lensAw; o.sx = pt.x; o.sy = pt.y; o.w = o.h = D0;
      if (draw.lensStroke) o.stroke = draw.lensStroke;
      o.sw = draw.lensSw == null ? Math.max(4, Math.round(D0 / 40)) : draw.lensSw;
    }
    if (type !== 'lens') { o.x = pt.x; o.y = pt.y; o.w = 1; o.h = 1; }
    if (type === 'line' || type === 'arrow') { o.x = 0; o.y = 0; o.pts = [[pt.x, pt.y], [pt.x, pt.y]]; }
    if (type === 'free') { o.x = 0; o.y = 0; o.pts = [[pt.x, pt.y]]; }
    creating = { o, type, start: pt, last: pt };
    doc().objects.push(o);
  }

  // a ready closed shape for a picture frame: same box and turn as the picture
  T.makeFrameShape = (sub, img) => {
    const type = typeOf(sub);
    if (!['rect', 'ellipse', 'polygon', 'cloud', 'cog'].includes(type)) return null;
    const keep = draw.sub; draw.sub = sub;
    try {
      const o = base(type);
      if (type === 'polygon') { o.sides = draw.sides; o.star = sub === 'star'; o.inner = draw.inner; if (sub === 'trap') { o.shape = 'trap'; o.top = draw.top; o.skew = draw.tskew; } if (sub === 'para') { o.shape = 'para'; o.skew = draw.pskew; } if (sub === 'rhomb') { o.shape = 'rhomb'; o.lv = 0; o.rv = 0; o.ax = 0; } if (sub === 'tri') { o.shape = 'tri'; o.ax = 0; } }
      if (type === 'polygon' && POLY_SHAPES.includes(sub)) { o.shape = sub; Object.assign(o, PM[sub] || {}); }
      if (type === 'cloud') Object.assign(o, PM.cloud);
      if (type === 'rect') o.radius = draw.radius;
      if (type === 'cog') Object.assign(o, draw.cg);
      o.fillOn = true; o.strokeOn = true;
      ['x', 'y', 'w', 'h', 'tx', 'ty', 'rot', 'skx', 'sky', 'flx', 'fly', 'pivot'].forEach((p) => { o[p] = img[p]; });
      return o;
    } finally { draw.sub = keep; }
  };

  // press = the spot to magnify (tip of the arm); the lens centre follows the pointer
  function placeLens(o, tip, centre) {
    const D = o.w;
    o.sx = tip.x; o.sy = tip.y;
    const c = centre || { x: tip.x + D * 0.8, y: tip.y - D * 0.8 };
    o.x = c.x - D / 2; o.y = c.y - D / 2;
  }

  // angle dimension: vertex = start, first arm = the drag, second arm = the first one turned by 60 degrees
  function angleDimPts(v, a1) {
    const dx = a1.x - v.x, dy = a1.y - v.y, c = Math.cos(Math.PI / 3), sn = Math.sin(Math.PI / 3);
    return [[a1.x, a1.y], [v.x, v.y], [v.x + dx * c - dy * sn, v.y + dx * sn + dy * c]];
  }

  function updateCreate(pt, e) {
    const c = creating;
    const o = c.o;
    const a = c.start;
    let b = pt;
    c.last = pt;
    if (c.type === 'free') {
      const l = o.pts[o.pts.length - 1];
      if (Math.hypot(pt.x - l[0], pt.y - l[1]) * doc().zoom >= 2) o.pts.push([pt.x, pt.y]);
    } else if (c.type === 'line' || c.type === 'arrow') {
      if (e.shiftKey) { const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 12)) * (Math.PI / 12); const len = Math.hypot(b.x - a.x, b.y - a.y); b = { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }; }
      if (o.dim && o.mode === 'h') b = { x: b.x, y: a.y };
      if (o.dim && o.mode === 'v') b = { x: a.x, y: b.y };
      if (o.dim && o.mode === 'angle') { o.x = 0; o.y = 0; o.pts = angleDimPts(a, b); PV.viewer.requestRender(); return; }
      // Ctrl: the start point is the centre of the line
      o.x = 0; o.y = 0; o.pts = e.ctrlKey ? [[2 * a.x - b.x, 2 * a.y - b.y], [b.x, b.y]] : [[a.x, a.y], [b.x, b.y]];
    } else if (c.type === 'lens') {
      placeLens(o, a, b);
    } else if (c.type === 'qr') {
      const k = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      o.w = o.h = k; o.x = b.x >= a.x ? a.x : a.x - k; o.y = b.y >= a.y ? a.y : a.y - k;
    } else if (c.type === 'emoji' || c.type === 'badge' || c.type === 'mouse') {
      const s = Math.max(28, Math.hypot(b.x - a.x, b.y - a.y) * 2);
      o.x = a.x - s / 2; o.y = a.y - s / 2; o.w = s; o.h = s;
    } else {
      let w = b.x - a.x, hh = b.y - a.y;
      if (e.shiftKey) { const k = Math.max(Math.abs(w), Math.abs(hh)); w = Math.sign(w || 1) * k; hh = Math.sign(hh || 1) * k; }
      // Ctrl: drawn from the centre (the start point stays in the middle)
      if (e.ctrlKey) { o.x = a.x - Math.abs(w); o.y = a.y - Math.abs(hh); o.w = 2 * Math.abs(w); o.h = 2 * Math.abs(hh); }
      else { o.x = Math.min(a.x, a.x + w); o.y = Math.min(a.y, a.y + hh); o.w = Math.abs(w); o.h = Math.abs(hh); }
    }
    PV.viewer.requestRender();
  }

  function finishCreate() {
    const c = creating;
    creating = null;
    const d = doc();
    const o = c.o;
    const tiny = o.type === 'lens' ? Math.hypot(c.last.x - c.start.x, c.last.y - c.start.y) * d.zoom < 6 : (o.type === 'line' || o.type === 'arrow') ? Math.hypot(o.pts[1][0] - o.pts[0][0], o.pts[1][1] - o.pts[0][1]) * d.zoom < 6
      : o.type === 'free' ? o.pts.length < 2 : (o.w * d.zoom < 6 && o.h * d.zoom < 6);
    const mem = draw.last[o.type];
    if (tiny && o.type === 'lens') placeLens(o, c.start, null);
    else if (tiny) {
      if (o.type === 'free') { d.objects = d.objects.filter((q) => q !== o); PV.viewer.requestRender(); return; }
      const a = c.start;
      if (o.type === 'arrow' && o.dim && o.mode === 'angle') { o.pts = angleDimPts(a, { x: a.x + 160, y: a.y }); }
      else if (o.type === 'line' || o.type === 'arrow') { const half = mem ? mem.len / 2 : 80; o.pts = o.dim && o.mode === 'v' ? [[a.x, a.y - half], [a.x, a.y + half]] : [[a.x - half, a.y], [a.x + half, a.y]]; }
      else if (o.type === 'emoji' || o.type === 'badge' || o.type === 'mouse') { o.w = o.h = mem ? mem.w : 64; o.x = a.x - o.w / 2; o.y = a.y - o.h / 2; }
      else if (mem) { o.w = mem.w; o.h = mem.h; o.x = a.x - o.w / 2; o.y = a.y - o.h / 2; }
      else if (DEFSIZE[o.shape || o.type]) { const z2 = DEFSIZE[o.shape || o.type]; o.w = z2[0]; o.h = z2[1]; o.x = a.x - o.w / 2; o.y = a.y - o.h / 2; }
      else { o.w = o.type === 'rect' || o.type === 'ellipse' ? 180 : 150; o.h = o.type === 'rect' || o.type === 'ellipse' ? 120 : 150; o.x = a.x - o.w / 2; o.y = a.y - o.h / 2; }
    } else if (o.type !== 'free') {
      draw.last[o.type] = (o.type === 'line' || o.type === 'arrow') ? { len: Math.hypot(o.pts[1][0] - o.pts[0][0], o.pts[1][1] - o.pts[0][1]) } : { w: o.w, h: o.h };
    }
    if (o.pts) O.fitBox(o);
    if (o.type === 'badge') { draw.badge += 1; }
    O.sync(o);
    d.commit('add ' + o.type);
    OE.setSel([o.id]);
    if (o.type === 'badge') T.renderPanel();
  }

  // ----- pen (Bezier) -----
  function penFinish(close) {
    const o = pen.obj;
    pen.obj = null; pen.drag = null; pen.cursor = null;
    if (!o) return;
    if (o.anchors.length < 2) { PV.viewer.requestRender(); return; }
    o.closed = !!close;
    o.fillOn = !!close && draw.penFill;
    O.fitBox(o);
    const d = doc();
    d.objects.push(o);
    d.commit('pen');
    OE.setSel([o.id]);
  }

  function penDown(pt) {
    const d = doc();
    if (!pen.obj) {
      pen.obj = base('pen');
      pen.obj.x = 0; pen.obj.y = 0; pen.obj.anchors = [];
      OE.setSel([]);
    }
    const a = pen.obj.anchors;
    if (a.length >= 2 && Math.hypot(pt.x - a[0].x, pt.y - a[0].y) * d.zoom < 10) { penFinish(true); return true; }
    const anchor = { x: pt.x, y: pt.y, i: [0, 0], o: [0, 0] };
    a.push(anchor);
    pen.drag = anchor;
    PV.viewer.requestRender();
    return true;
  }

  // ----- tool panel -----
  // sliders / fields of the parametric shapes (spiral, polar grid, cog, QR code, magnifier); used both while choosing the tool
  // (set writes the defaults) and for an existing object (set also changes it)
  function paramOptions(type, get, set, commit) {
    const w = h('div');
    const sl = (key, label, min, max, unit, step) => w.appendChild(ui().slider({ label: t(label), min, max, step: step || 1, value: get(key), unit: unit || '', onInput: (v) => set(key, v), onChange: commit }).el);
    if (type === 'spiral') { sl('turns', 'sp_turns', 1, 20); sl('a1', 'arc_start', 0, 360, '°'); sl('a2', 'arc_end', 0, 360, '°'); }
    if (type === 'polar') { sl('rings', 'pg_rings', 1, 24); sl('spokes', 'pg_spokes', 0, 48); sl('a1', 'arc_start', 0, 360, '°'); sl('a2', 'arc_end', 0, 360, '°'); }
    if (type === 'cog') { sl('teeth', 'cg_teeth', 3, 60); sl('holeP', 'cg_hole', 0, 90, '%'); sl('rootP', 'cg_root', 10, 98, '%'); sl('tipP', 'cg_tip', 0, 100, '%'); sl('gapP', 'cg_gap', 0, 100, '%'); sl('tr', 'cg_tipr', 0, 100, 'px'); sl('gr', 'cg_gapr', 0, 100, 'px'); }
    if (type === 'lens') { sl('mag', 'lens_mag', 1.2, 8, '×', 0.1); sl('aw', 'lens_arm', 10, 95, '%'); }
    if (type === 'qr') {
      const ta = h('textarea', { class: 'textarea', rows: 3, placeholder: t('qr_ph') });
      ta.value = get('text') || '';
      ta.addEventListener('input', () => set('text', ta.value));
      ta.addEventListener('change', () => commit());
      w.appendChild(ui().field(t('qr_text'), ta));
      w.appendChild(ui().select({ label: t('qr_ec'), value: get('ec') || 'M', onChange: (v) => { set('ec', v); commit(); }, options: [{ v: 'L', l: t('qr_ec_l') }, { v: 'M', l: t('qr_ec_m') }, { v: 'Q', l: t('qr_ec_q') }, { v: 'H', l: t('qr_ec_h') }] }).el);
      sl('qm', 'qr_margin', 0, 10);
      w.appendChild(ui().colorRow({ label: t('qr_fg'), value: get('qfg') || '#000000', onInput: (v) => set('qfg', v), onChange: commit }).el);
      w.appendChild(ui().colorRow({ label: t('qr_bg'), checked: get('bgOn') !== false, value: get('qbg') || '#ffffff', onToggle: (v) => { set('bgOn', v); commit(); }, onInput: (v) => set('qbg', v), onChange: commit }).el);
    }
    return w;
  }
  const MEMO = { spiral: () => draw.sp, polar: () => draw.pg, cog: () => draw.cg, qr: () => draw.qr };


  // option sliders / selects of the newer tools, described as data; used for the tool's defaults and for an existing object
  const SHAPE_OPTS = [['rect', 'fx_rect'], ['round', 'fx_round'], ['ellipse', 'fx_ellipse']];
  const SPECS = {
    carrow: [{ k: 'bend', label: 'bend', min: -100, max: 100, unit: '%', obj: (g) => Math.round((g('bend') || 0) * 100), conv: (v) => v / 100 }],
    barrow: [{ k: 'bw', label: 'ba_shaft', min: 10, max: 95, unit: '%' }, { k: 'hl', label: 'ba_head', min: 10, max: 80, unit: '%' }, { k: 'hw', label: 'ba_headw', min: 20, max: 100, unit: '%' }, { k: 'bb', label: 'ba_bend', min: -100, max: 100, unit: '%' }, { k: 'dbl', label: 'ba_double', chk: true }],
    brace: [{ k: 'style', label: 'brace_style', sel: [['curly', 'brace_curly'], ['square', 'brace_square'], ['round', 'brace_round']] }],
    mark: [{ k: 'kind', label: 'mark_kind', sel: [['check', 'mark_check'], ['cross', 'mark_cross']] }, { k: 'ring', label: 'mark_ring', chk: true }],
    scale: [{ k: 'unit', label: 'dim_unit', sel: [['px', 'px'], ['mm', 'mm'], ['cm', 'cm'], ['in', 'in'], ['custom', 'dim_custom']], raw: true }, { k: 'dec', label: 'dim_dec', min: 0, max: 3 }, { k: 'fs', label: 'dim_fs', min: 8, max: 120, unit: 'px' }, { k: 'segs', label: 'scale_segs', min: 1, max: 12 }],
    fx: [{ k: 'mode', label: 'fx_mode', sel: [['blur', 'fx_blur'], ['pixel', 'fx_pixel'], ['black', 'fx_black']] }, { k: 'amt', label: 'fx_amt', min: 2, max: 80 }, { k: 'shape', label: 'fx_shape', sel: SHAPE_OPTS }],
    spot: [{ k: 'dim', label: 'spot_dim', min: 5, max: 100, unit: '%' }, { k: 'feather', label: 'spot_feather', min: 0, max: 80, unit: 'px' }, { k: 'shape', label: 'fx_shape', sel: SHAPE_OPTS }],
    plus: [{ k: 'thv', label: 'plus_thv', min: 10, max: 90, unit: '%' }, { k: 'thh', label: 'plus_thh', min: 10, max: 90, unit: '%' }],
    crescent: [{ k: 'cut', label: 'cres_cut', min: 5, max: 95, unit: '%' }, { k: 'ir', label: 'cres_ir', min: 50, max: 100, unit: '%' }],
    cloud: [{ k: 'bumps', label: 'cloud_bumps', min: 4, max: 20 }, { k: 'pf', label: 'cloud_pf', min: 5, max: 45, unit: '%' }],
    flower: [{ k: 'n', label: 'flower_n', min: 3, max: 20 }, { k: 'dep', label: 'flower_dep', min: 5, max: 95, unit: '%' }],
    wave: [{ k: 'style', label: 'wave_style', sel: [['wave', 'wave_wave'], ['zigzag', 'wave_zig']] }, { k: 'per', label: 'wave_per', min: 1, max: 20, step: 0.5 }],
    grid: [{ k: 'cols', label: 'cols', min: 1, max: 40 }, { k: 'rows', label: 'rows', min: 1, max: 40 }],
    pbar: [{ k: 'val', label: 'pbar_val', min: 0, max: 100, unit: '%' }, { k: 'round', label: 'pbar_round', chk: true }, { k: 'txt', label: 'pbar_txt', chk: true }],
  };
  function specOptions(key, get, set, commit) {
    const w = h('div');
    (SPECS[key] || []).forEach((sp) => {
      const cur = () => (sp.obj ? sp.obj(get) : get(sp.k));
      if (sp.chk) w.appendChild(ui().check({ label: t(sp.label), value: !!get(sp.k), onChange: (v) => { set(sp.k, v); commit(); } }).el);
      else if (sp.sel) w.appendChild(ui().select({ label: t(sp.label), value: get(sp.k), onChange: (v) => { set(sp.k, v); commit(); }, options: sp.sel.map(([v, l]) => ({ v, l: sp.raw && !/_/.test(l) ? l : t(l) })) }).el);
      else w.appendChild(ui().slider({ label: t(sp.label), min: sp.min, max: sp.max, step: sp.step || 1, value: sp.obj ? sp.obj(get) : get(sp.k), unit: sp.unit || '', onInput: (v) => set(sp.k, sp.conv ? sp.conv(v) : v), onChange: commit }).el);
    });
    return w;
  }
  function dimOptions(get, set, commit, withAngle) {
    const w = h('div');
    const D = draw.dim;
    const put = (k, v) => { D[k] = v; set(k, v); };
    if (withAngle !== null) {
      const opts2 = [{ v: 'free', l: t('dim_free') }, { v: 'h', l: t('dim_h') }, { v: 'v', l: t('dim_v') }];
      if (withAngle) opts2.push({ v: 'angle', l: t('dim_angle') });
      w.appendChild(ui().select({ label: t('dim_mode'), value: get('mode') || 'free', onChange: (v) => { put('mode', v); commit(); }, options: opts2 }).el);
    }
    if (get('unit') !== 'angle') w.appendChild(ui().select({ label: t('dim_unit'), value: get('unit') || 'px', onChange: (v) => { put('unit', v); commit(); }, options: [{ v: 'px', l: 'px' }, { v: 'mm', l: 'mm' }, { v: 'cm', l: 'cm' }, { v: 'in', l: 'in' }, { v: 'custom', l: t('dim_custom') }] }).el);
    w.appendChild(ui().slider({ label: t('dim_dec'), min: 0, max: 3, value: get('dec') || 0, onInput: (v) => put('dec', v), onChange: commit }).el);
    w.appendChild(ui().slider({ label: t('dim_fs'), min: 8, max: 120, value: get('fs') || 28, unit: 'px', onInput: (v) => put('fs', v), onChange: commit }).el);
    w.appendChild(ui().slider({ label: t('dim_ext'), min: 0, max: 120, value: get('ext') == null ? 24 : get('ext'), unit: 'px', onInput: (v) => put('ext', v), onChange: commit }).el);
    return w;
  }

  function objOptions(o) {
    const wrap = h('div');
    const changeAll = (fn) => { OE.mutate(fn); OE.commit('edit'); };
    if (o.type === 'rect') wrap.appendChild(ui().slider({ label: t('corner_radius'), min: 0, max: 200, value: o.radius, onInput: (v) => { draw.radius = v; OE.mutate((q) => { q.radius = v; delete q.rr; }); }, onChange: () => OE.commit('edit') }).el);
    if (o.type === 'rect') {
      const rv = o.rr || [o.radius || 0, o.radius || 0, o.radius || 0, o.radius || 0];
      const fld = (i) => ui().num({ value: Math.round(rv[i]), min: 0, cls: 'corn', onChange: (v) => { OE.mutate((q) => { const b = q.rr ? q.rr.slice() : [q.radius || 0, q.radius || 0, q.radius || 0, q.radius || 0]; b[i] = Math.max(0, v); q.rr = b; }); OE.commit('edit'); } }).el;
      wrap.appendChild(h('div', { class: 'field' }, h('span', { class: 'flabel' }, t('rr_corners')), h('div', { class: 'cornrow', title: t('rr_hint') }, fld(0), fld(1), fld(2), fld(3))));
    }
    if (o.type === 'polygon' && o.shape === 'trap') {
      wrap.appendChild(ui().slider({ label: t('trap_top'), min: 0, max: 100, value: Math.round(o.top * 100), unit: '%', onInput: (v) => { draw.top = v / 100; OE.mutate((q) => { q.top = v / 100; }); }, onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().slider({ label: t('trap_skew'), min: -100, max: 100, value: Math.round(o.skew || 0), unit: '%', onInput: (v) => { draw.tskew = v; OE.mutate((q) => { q.skew = v; }); }, onChange: () => OE.commit('edit') }).el);
    } else if (o.type === 'polygon' && o.shape === 'tri') {
      wrap.appendChild(ui().slider({ label: t('tri_apex'), min: -100, max: 100, value: Math.round(o.ax || 0), unit: '%', onInput: (v) => { draw.ttx = v; OE.mutate((q) => { q.ax = v; }); }, onChange: () => OE.commit('edit') }).el);
    } else if (o.type === 'polygon' && o.shape === 'rhomb') {
      [['lv', 'rh_left', 'rlv'], ['rv', 'rh_right', 'rrv'], ['ax', 'rh_top', 'rtx']].forEach(([k, lab, mem]) => wrap.appendChild(ui().slider({ label: t(lab), min: -90, max: 90, value: Math.round(o[k] || 0), unit: '%', onInput: (v) => { draw[mem] = v; OE.mutate((q) => { q[k] = v; }); }, onChange: () => OE.commit('edit') }).el));
    } else if (o.type === 'polygon' && o.shape === 'para') {
      wrap.appendChild(ui().slider({ label: t('trap_skew'), min: -80, max: 80, value: Math.round(o.skew), unit: '%', onInput: (v) => { draw.pskew = v; OE.mutate((q) => { q.skew = v; }); }, onChange: () => OE.commit('edit') }).el);
    } else if (o.type === 'polygon') {
      wrap.appendChild(ui().slider({ label: t('sides'), min: 3, max: 16, value: o.sides, onInput: (v) => { draw.sides = v; OE.mutate((q) => { q.sides = v; }); }, onChange: () => OE.commit('edit') }).el);
      if (o.star) wrap.appendChild(ui().slider({ label: t('inner_radius'), min: 10, max: 90, value: Math.round(o.inner * 100), unit: '%', onInput: (v) => { draw.inner = v / 100; OE.mutate((q) => { q.inner = v / 100; }); }, onChange: () => OE.commit('edit') }).el);
    }
    if (o.type === 'badge') wrap.appendChild(ui().colorRow({ label: t('badge_num_color'), value: o.ncol || '#ffffff', onInput: (v) => { draw.ncol = v; OE.mutate((q) => { q.ncol = v; }); }, onChange: () => OE.commit('edit') }).el);
    if (o.type === 'pen') wrap.appendChild(h('div', { class: 'hint' }, t('pen_edit_hint')));
    if (o.type === 'polygon' && O.roundable(o)) {
      if (o.star) {
        wrap.appendChild(ui().slider({ label: t('rr_outer'), min: 0, max: 200, value: Math.round(o.ro || 0), onInput: (v) => OE.mutate((q) => { q.ro = v; }), onChange: () => OE.commit('edit') }).el);
        wrap.appendChild(ui().slider({ label: t('rr_inner'), min: 0, max: 200, value: Math.round(o.ri || 0), onInput: (v) => OE.mutate((q) => { q.ri = v; }), onChange: () => OE.commit('edit') }).el);
      } else wrap.appendChild(ui().slider({ label: t('corner_radius'), min: 0, max: 200, value: Math.round(o.crn || 0), onInput: (v) => OE.mutate((q) => { q.crn = v; delete q.rr; }), onChange: () => OE.commit('edit') }).el);
    }
    const sk = memKey(o);
    if (SPECS[sk] && !(o.type === 'arrow' && o.dim)) {
      wrap.appendChild(specOptions(sk, (k) => (k === 'bend' ? (o.bend || 0) : (o[k] == null && (k === 'thv' || k === 'thh') ? (o.th == null ? 34 : o.th) : o[k])), (k, v) => {
        if (PM[sk]) PM[sk][k] = k === 'bend' ? Math.round(v * 100) : v;
        OE.mutate((q) => { q[k] = v; });
      }, () => OE.commit('edit')));
      if (o.type === 'scale') wrap.appendChild(ui().btn({ icon: 'dimension', label: t('dim_calibrate'), title: t('dim_calibrate_hint'), cls: 'compact', onClick: async () => {
        const v = await ui().prompt(t('dim_calibrate_q'), '');
        const m = /^\s*([0-9.,٠-٩٫]+)\s*(.*)$/.exec(String(v || '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632).replace(/[٫,]/g, '.'));
        if (!m || !(parseFloat(m[1]) > 0) || o.w < 1) return;
        const k2 = parseFloat(m[1]) / o.w, lab = m[2].trim();
        Object.assign(draw.dim, { unit: 'custom', k: k2, ulabel: lab });
        OE.mutate((q) => { if (q.type === 'scale') { q.unit = 'custom'; q.k = k2; q.ulabel = lab; } }); OE.commit('edit'); PV.tools.renderPanel();
      } }));
    }
    if (['spiral', 'polar', 'cog', 'qr', 'lens'].includes(o.type)) {
      wrap.appendChild(paramOptions(o.type, (k) => o[k], (k, v) => {
        const m = MEMO[o.type]; if (m) m()[k] = v;
        if (o.type === 'lens') { if (k === 'mag') draw.lensMag = v; if (k === 'aw') draw.lensAw = v; }
        OE.mutate((q) => { q[k] = v; });
      }, () => OE.commit('edit')));
    }
    if (o.type === 'arrow' && o.dim) {
      wrap.appendChild(dimOptions((k) => (k === 'unit' && o.pts.length === 3 ? 'angle' : o[k]), (k, v) => OE.mutate((q) => {
        if (!q.dim) return;
        q[k] = v;
        if (k === 'mode' && q.pts.length === 2) { if (v === 'h') q.pts[1][1] = q.pts[0][1]; if (v === 'v') q.pts[1][0] = q.pts[0][0]; O.fitBox(q); }
      }), () => { OE.commit('edit'); }, o.pts.length === 3 ? null : false));
      wrap.appendChild(ui().colorRow({ label: t('dim_tcol'), value: o.tcol || '#ffffff', onInput: (v) => OE.mutate((q) => { q.tcol = v; }), onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().check({ label: t('dim_plate'), value: o.plate !== false, onChange: (v) => { OE.mutate((q) => { q.plate = v; }); OE.commit('edit'); } }).el);
      wrap.appendChild(ui().btn({ icon: 'dimension', label: t('dim_calibrate'), title: t('dim_calibrate_hint'), cls: 'compact', onClick: async () => {
        const len = Math.hypot(o.pts[1][0] - o.pts[0][0], o.pts[1][1] - o.pts[0][1]);
        const v = await ui().prompt(t('dim_calibrate_q'), '');
        const m = /^\s*([0-9.,٠-٩٫]+)\s*(.*)$/.exec(String(v || '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632).replace(/[٫,]/g, '.'));
        if (!m || !(parseFloat(m[1]) > 0) || len < 1) return;
        const k = parseFloat(m[1]) / len, lab = m[2].trim();
        Object.assign(draw.dim, { unit: 'custom', k, ulabel: lab });
        OE.mutate((q) => { if (q.dim) { q.unit = 'custom'; q.k = k; q.ulabel = lab; } }); OE.commit('edit'); PV.tools.renderPanel();
      } }));
    } else if (o.type === 'arrow') wrap.appendChild(ui().select({
      label: t('arrow_head'), value: o.head, onChange: (v) => { draw.head = v; changeAll((q) => { q.head = v; }); },
      options: [{ v: 'none', l: t('ah_none') }, { v: 'single', l: t('ah_single') }, { v: 'double', l: t('ah_double') }, { v: 'open', l: t('ah_open') }, { v: 'openboth', l: t('ah_openboth') }],
    }).el);
    if (o.type === 'arrow' && !o.dim && o.head !== 'block' && o.head !== 'none') {
      const filled = o.head === 'single' || o.head === 'double';
      wrap.appendChild(ui().slider({ label: t('ah_len'), min: 30, max: 600, value: Math.round((o.hsc || 1) * 100), unit: '%', onInput: (v) => OE.mutate((q) => { q.hsc = v / 100; }), onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().slider({ label: t('ah_wid'), min: 10, max: 150, value: Math.round((o.hwr || (filled ? 0.45 : 0.5)) * 100), unit: '%', onInput: (v) => OE.mutate((q) => { q.hwr = v / 100; }), onChange: () => OE.commit('edit') }).el);
    }
    if (o.type === 'arc') {
      wrap.appendChild(ui().select({
        label: t('arc_mode'), value: o.mode, onChange: (v) => { draw.arcMode = v; changeAll((q) => { q.mode = v; q.fillOn = v !== 'open' && st().fillOn; }); },
        options: [{ v: 'open', l: t('arc_open') }, { v: 'chord', l: t('arc_chord') }, { v: 'pie', l: t('arc_pie') }],
      }).el);
      wrap.appendChild(ui().slider({ label: t('arc_start'), min: 0, max: 360, value: Math.round(o.a1), unit: '°', onInput: (v) => { draw.a1 = v; OE.mutate((q) => { q.a1 = v; }); }, onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().slider({ label: t('arc_end'), min: 0, max: 360, value: Math.round(o.a2), unit: '°', onInput: (v) => { draw.a2 = v; OE.mutate((q) => { q.a2 = v; }); }, onChange: () => OE.commit('edit') }).el);
    }
    if (o.type === 'ellipse') {
      wrap.appendChild(ui().slider({ label: t('hole_size'), min: 0, max: 100, value: Math.round(o.hole || 0), unit: '%', onInput: (v) => { draw.hole = v; OE.mutate((q) => { q.hole = v; }); }, onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().slider({ label: t('arc_start'), min: 0, max: 360, value: Math.round(o.s1 || 0), unit: '°', onInput: (v) => { draw.s1 = v; OE.mutate((q) => { q.s1 = v; }); }, onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(ui().slider({ label: t('arc_end'), min: 0, max: 360, value: Math.round(o.s2 == null ? 360 : o.s2), unit: '°', onInput: (v) => { draw.s2 = v; OE.mutate((q) => { q.s2 = v; }); }, onChange: () => OE.commit('edit') }).el);
      wrap.appendChild(h('div', { class: 'hint' }, t('ellipse_hint')));
    }
    if (o.type === 'badge') wrap.appendChild(ui().num({ label: t('number'), value: o.n, min: 0, onChange: (v) => changeAll((q) => { q.n = v; }) }).el);
    if (o.type === 'mouse') wrap.appendChild(ui().select({
      label: t('mouse_click'), value: o.click, onChange: (v) => { draw.click = v; changeAll((q) => { q.click = v; }); },
      options: [{ v: 'left', l: t('click_left') }, { v: 'right', l: t('click_right') }, { v: 'wheel', l: t('click_wheel') }, { v: 'none', l: t('click_none') }],
    }).el);
    if (o.type === 'emoji') wrap.appendChild(emojiGrid((ch) => changeAll((q) => { q.ch = ch; })));
    return wrap;
  }

  function emojiGrid(onPick) {
    return h('div', { class: 'emojigrid' }, EMOJIS.map((ch) => h('button', { type: 'button', class: 'emo', onclick: () => { draw.emoji = ch; onPick(ch); } }, ch)));
  }

  T.register({
    id: 'draw', icon: 'brush', title: 'tool_draw', cursor: 'crosshair',
    activate() { creating = null; pen.obj = null; },
    deactivate() { if (pen.obj) penFinish(false); creating = null; },
    panel(body) {
      // tools are grouped (open lines / closed shapes / measuring / effects / symbols); 'select' stays a single button
      const gOf = (id) => { const g = GROUPS.find((x) => x[2].includes(id)); return g ? g[0] : null; };
      // the group the user looked at stays; it only follows the tool when the tool was changed from outside (a shortcut)
      if (draw._seen !== draw.sub) { draw._seen = draw.sub; if (draw.sub !== 'select' && gOf(draw.sub)) draw.grp = gOf(draw.sub); }
      const curG = draw.grp || 'open';
      const pick = (id) => { if (pen.obj) penFinish(false); draw.sub = id; draw.tab = 'props'; T.renderPanel(); };
      const iconOf = (id) => (SUBS.find((x) => x[0] === id) || [])[1];
      // level 1: group tabs (icon + name); level 2: the tools of the open group inside the frame under them
      const gbar = h('div', { class: 'gtabs' },
        GROUPS.map(([gid, gicon, ids, gtitle]) => h('button', {
          type: 'button', class: 'gtab' + (gid === curG ? ' on' : ''), title: t(gtitle),
          onclick: () => { draw.grp = gid; draw.tab = 'props'; const first = ids[0]; if (!(gOf(draw.sub) === gid)) pick(first); else T.renderPanel(); },
        }, ui().icon(gicon, 18), h('span', null, t(gtitle + '_s')))));
      const grp = GROUPS.find((x) => x[0] === curG);
      const toolBtn = (id) => h('button', { type: 'button', class: 'subbtn' + (draw.sub === id ? ' on' : ''), title: t('sub_' + id), onclick: () => pick(id) }, ui().icon(iconOf(id), 18));
      const grid = h('div', { class: 'subgrid' }, toolBtn('select'), grp[2].map(toolBtn));
      const one = OE.single();
      body.appendChild(h('div', { class: 'toolsel' }, gbar, h('div', { class: 'toolbox' }, grid)));
      const opts = h('div');
      if (one) opts.appendChild(objOptions(one));
      else {
        const s = draw.sub;
        if (s === 'rect') opts.appendChild(ui().slider({ label: t('corner_radius'), min: 0, max: 200, value: draw.radius, onInput: (v) => { draw.radius = v; } }).el);
        if (s === 'trap') { opts.appendChild(ui().slider({ label: t('trap_top'), min: 0, max: 100, value: Math.round(draw.top * 100), unit: '%', onInput: (v) => { draw.top = v / 100; } }).el); opts.appendChild(ui().slider({ label: t('trap_skew'), min: -100, max: 100, value: draw.tskew, unit: '%', onInput: (v) => { draw.tskew = v; } }).el); }
        if (s === 'tri') opts.appendChild(ui().slider({ label: t('tri_apex'), min: -100, max: 100, value: draw.ttx || 0, unit: '%', onInput: (v) => { draw.ttx = v; } }).el);
        if (s === 'rhomb') [['rlv', 'rh_left'], ['rrv', 'rh_right'], ['rtx', 'rh_top']].forEach(([mem, lab]) => opts.appendChild(ui().slider({ label: t(lab), min: -90, max: 90, value: draw[mem], unit: '%', onInput: (v) => { draw[mem] = v; } }).el));
        if (s === 'para') opts.appendChild(ui().slider({ label: t('trap_skew'), min: -80, max: 80, value: draw.pskew, unit: '%', onInput: (v) => { draw.pskew = v; } }).el);
        if (s === 'polygon' || s === 'star') opts.appendChild(ui().slider({ label: t('sides'), min: 3, max: 16, value: Math.max(draw.sides, 3), onInput: (v) => { draw.sides = v; } }).el);
        if (s === 'star') opts.appendChild(ui().slider({ label: t('inner_radius'), min: 10, max: 90, value: Math.round(draw.inner * 100), unit: '%', onInput: (v) => { draw.inner = v / 100; } }).el);
        if (SPECS[s]) opts.appendChild(specOptions(s, (k) => (k === 'bend' ? PM.carrow.bend / 100 : PM[s][k]), (k, v) => { PM[s][k] = k === 'bend' ? Math.round(v * 100) : v; }, () => {}));
        if (['spiral', 'polar', 'cog', 'qr'].includes(s)) opts.appendChild(paramOptions(s, (k) => MEMO[s]()[k], (k, v) => { MEMO[s]()[k] = v; }, () => {}));
        if (s === 'lens') opts.appendChild(paramOptions('lens', (k) => (k === 'mag' ? draw.lensMag : draw.lensAw), (k, v) => { if (k === 'mag') draw.lensMag = v; else draw.lensAw = v; }, () => {}));
        if (s === 'dim') opts.appendChild(dimOptions((k) => draw.dim[k], () => {}, () => {}, true));
        if (s === 'line') opts.appendChild(ui().select({ label: t('arrow_head'), value: draw.head, onChange: (v) => { draw.head = v; }, options: [{ v: 'none', l: t('ah_none') }, { v: 'single', l: t('ah_single') }, { v: 'double', l: t('ah_double') }, { v: 'open', l: t('ah_open') }, { v: 'openboth', l: t('ah_openboth') }] }).el);
        if (s === 'arc') {
          opts.appendChild(ui().select({ label: t('arc_mode'), value: draw.arcMode, onChange: (v) => { draw.arcMode = v; }, options: [{ v: 'open', l: t('arc_open') }, { v: 'chord', l: t('arc_chord') }, { v: 'pie', l: t('arc_pie') }] }).el);
          opts.appendChild(ui().slider({ label: t('arc_start'), min: 0, max: 360, value: draw.a1, unit: '°', onInput: (v) => { draw.a1 = v; } }).el);
          opts.appendChild(ui().slider({ label: t('arc_end'), min: 0, max: 360, value: draw.a2, unit: '°', onInput: (v) => { draw.a2 = v; } }).el);
        }
        if (s === 'ellipse') {
          opts.appendChild(ui().slider({ label: t('hole_size'), min: 0, max: 100, value: draw.hole, unit: '%', onInput: (v) => { draw.hole = v; } }).el);
          opts.appendChild(ui().slider({ label: t('arc_start'), min: 0, max: 360, value: draw.s1, unit: '°', onInput: (v) => { draw.s1 = v; } }).el);
          opts.appendChild(ui().slider({ label: t('arc_end'), min: 0, max: 360, value: draw.s2, unit: '°', onInput: (v) => { draw.s2 = v; } }).el);
          opts.appendChild(h('div', { class: 'hint' }, t('ellipse_hint')));
        }
        if (s === 'emoji') opts.appendChild(emojiGrid(() => { }));
        if (s === 'badge') opts.appendChild(ui().colorRow({ label: t('badge_num_color'), value: draw.ncol || '#ffffff', onInput: (v) => { draw.ncol = v; } }).el);
        if (s === 'badge') opts.appendChild(ui().row(ui().num({ label: t('next_number'), value: draw.badge, min: 0, onChange: (v) => { draw.badge = v; } }).el,
          ui().btn({ label: t('restart_numbering'), icon: 'refresh', onClick: () => { draw.badge = 1; T.renderPanel(); } })));
        if (s === 'mouse') opts.appendChild(ui().select({ label: t('mouse_click'), value: draw.click, onChange: (v) => { draw.click = v; }, options: [{ v: 'left', l: t('click_left') }, { v: 'right', l: t('click_right') }, { v: 'wheel', l: t('click_wheel') }, { v: 'none', l: t('click_none') }] }).el);
        if (s === 'pen') { opts.appendChild(ui().check({ label: t('pen_fill'), value: draw.penFill, onChange: (v) => { draw.penFill = v; } }).el); opts.appendChild(h('div', { class: 'hint' }, t('pen_hint'))); }
        if (s === 'select') opts.appendChild(h('div', { class: 'hint' }, t('select_obj_hint')));
      }
      // connected tabs: properties (options, look, size), arrange, pattern
      const propsPane = h('div');
      if (opts.childNodes.length) propsPane.appendChild(ui().section(t('options'), opts));
      const capKind = one ? (one.type === 'arrow' && one.dim ? 'dim' : one.type) : (draw.sub === 'dim' ? 'dim' : typeOf(draw.sub));
      const caps = OE.styleCaps(capKind, one ? one.mode : PM.fx.mode);
      if (draw.sub !== 'emoji' && one?.type !== 'emoji') propsPane.appendChild(OE.stylePanel({ caps, keepOne: capKind === 'text', noFill: one ? (LINEISH.includes(one.type) && one.type !== 'pen') : LINEISH.includes(typeOf(draw.sub)), noDash: false }));
      propsPane.appendChild(OE.transformPanel());
      tabbedPanel(body, propsPane);
    },
    refresh() { T.renderPanel(); },
    pointerDown(pt, e) {
      if (draw.sub !== 'select' && PV.settings.mouseIs('drawSelectTool', e, 'Click')) {
        if (pen.obj) penFinish(false);   // a path in progress is finished first, then the select tool takes over
        draw.sub = 'select'; T.renderPanel(); PV.viewer.requestRender();
        return true;
      }
      if (!pen.obj && OE.pointerDown(pt, e, { onlyHandles: draw.sub !== 'select' })) return true;
      if (draw.sub === 'select') return true;
      if (draw.sub === 'pen') return penDown(pt);
      OE.setSel([]);
      startCreate(pt);
      return true;
    },
    pointerMove(pt, e) {
      if (OE.drag) { OE.pointerMove(pt, e); return; }
      if (pen.obj && pen.drag) {
        const a = pen.drag;
        a.o = [pt.x - a.x, pt.y - a.y]; a.i = [-a.o[0], -a.o[1]];
        PV.viewer.requestRender();
        return;
      }
      if (creating) updateCreate(pt, e);
    },
    pointerUp(pt, e) {
      if (OE.drag) { OE.pointerUp(pt, e); return; }
      if (pen.obj) { pen.drag = null; return; }
      if (creating) finishCreate();
    },
    hover(pt, e) {
      const c = OE.hover(pt, e, { onlyHandles: draw.sub !== 'select' });
      PV.viewer.canvas.style.cursor = c || (draw.sub === 'select' ? 'default' : 'crosshair');
      if (pen.obj) { pen.cursor = pt; PV.viewer.requestRender(); }
    },
    dblClick(pt, e) { if (pen.obj) { pen.obj.anchors.pop(); penFinish(false); return; } if (OE.penDbl(pt)) return; if (OE.handleDbl(pt)) return; if (draw.sub === 'select') OE.dblClick(pt, e); },
    key(e) {
      if (pen.obj && (e.key === 'Enter')) { penFinish(false); return true; }
      if (pen.obj && e.key === 'Escape') { pen.obj = null; PV.viewer.requestRender(); return true; }
      return false;
    },
    drawOverlay(ctx, d, z) {
      if (pen.obj) {
        const o = pen.obj;
        ctx.save();
        if (o.anchors.length > 1) O.render(ctx, o, z);
        const px = 1 / z;
        ctx.lineWidth = px; ctx.strokeStyle = '#2f7df6'; ctx.fillStyle = '#ffffff';
        o.anchors.forEach((a, i) => {
          if (a.o[0] || a.o[1]) {
            ctx.beginPath(); ctx.moveTo(a.x + a.i[0], a.y + a.i[1]); ctx.lineTo(a.x + a.o[0], a.y + a.o[1]); ctx.stroke();
            [[a.i[0], a.i[1]], [a.o[0], a.o[1]]].forEach((q) => { ctx.beginPath(); ctx.arc(a.x + q[0], a.y + q[1], 3 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
          }
          ctx.beginPath(); ctx.rect(a.x - 4 * px, a.y - 4 * px, 8 * px, 8 * px); ctx.fillStyle = i === 0 ? '#2f7df6' : '#ffffff'; ctx.fill(); ctx.stroke();
        });
        if (pen.cursor && o.anchors.length) {
          const l = o.anchors[o.anchors.length - 1];
          ctx.setLineDash([4 * px, 4 * px]);
          ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(pen.cursor.x, pen.cursor.y); ctx.stroke();
        }
        ctx.restore();
      }
      OE.drawOverlay(ctx, d, z);
    },
  });

  // ======================= Text =======================
  const textState = { pendingFocus: false, tw: 3, th: 3, box: 'none' };
  // look of a text box when it is switched on for the first time (soft yellow note with dark text)
  const BOX_LOOK = { bgOn: true, bg: '#ffffff', fill: '#000000', pad: 14, bline: true, bcol: '#000000', bsw: 3, _boxInit: true };

  function newText(pt, width) {
    const s = st();
    const o = O.make('text', {
      text: t('sample_text'), fill: s.fill, stroke: s.stroke, strokeOn: false, sw: 2, opacity: s.opacity,
      shadow: s.shadow, shBlur: s.shBlur, shDx: s.shDx, shDy: s.shDy, shColor: s.shColor, blur: 0,
      x: pt.x, y: pt.y, w: Math.max(80, width || 360), size: Math.max(24, Math.round(doc().h / 18)), align: 'start',
    });
    if (textState.box !== 'none') Object.assign(o, BOX_LOOK, { box: textState.box, sw: 2 });
    OE.add(o, 'add text');
    textState.pendingFocus = true;
    T.renderPanel();
  }

  function tableEditor(o) {
    const wrap = h('div');
    const rows = ui().num({ label: t('rows'), value: o.rows, min: 1, max: 20, onChange: (v) => { OE.mutate((q) => O.resizeTable(q, v, q.cols)); OE.commit('table'); } });
    const cols = ui().num({ label: t('cols'), value: o.cols, min: 1, max: 12, onChange: (v) => { OE.mutate((q) => O.resizeTable(q, q.rows, v)); OE.commit('table'); } });
    wrap.appendChild(ui().row(rows.el, cols.el));
    wrap.appendChild(h('div', { class: 'hint' }, t('table_edit_hint')));
    wrap.appendChild(ui().check({ label: t('table_header'), value: o.header, onChange: (v) => { OE.mutate((q) => { q.header = v; }); OE.commit('table'); } }).el);
    wrap.appendChild(ui().row(
      ui().color({ label: t('table_header_color'), value: o.hbg, onInput: (v) => OE.mutate((q) => { q.hbg = v; }), onChange: () => OE.commit('table') }).el,
      ui().color({ label: t('table_body_color'), value: o.bg, onInput: (v) => OE.mutate((q) => { q.bg = v; }), onChange: () => OE.commit('table') }).el));
    return ui().section(t('table'), wrap);
  }

  // properties / arrange / pattern tabs, shared by the shape, text and image panels (props = the tool's own controls)
  function tabbedPanel(body, props) {
    const propsPane = h('div', { class: 'ptabpane' }), arrPane = h('div', { class: 'ptabpane' }), patPane = h('div', { class: 'ptabpane' });
    propsPane.appendChild(props);
    const arr = OE.arrangePanel({ merge: true, part: 'arrange' });
    arrPane.appendChild(arr.childNodes.length ? arr : h('div', { class: 'hint pad' }, t('select_obj_hint')));
    const pat = OE.arrangePanel({ merge: true, part: 'pattern' });
    patPane.appendChild(pat.childNodes.length ? pat : h('div', { class: 'hint pad' }, t('select_obj_hint')));
    const tabNow = draw.tab === 'arrange' || draw.tab === 'pattern' ? draw.tab : 'props';
    const tabBtn = (id, key) => h('button', { type: 'button', class: 'ptab' + (tabNow === id ? ' on' : ''), onclick: () => { draw.tab = id; T.renderPanel(); } }, t(key));
    propsPane.hidden = tabNow !== 'props'; arrPane.hidden = tabNow !== 'arrange'; patPane.hidden = tabNow !== 'pattern';
    body.appendChild(h('div', { class: 'ptabs' }, tabBtn('props', 'tab_props'), tabBtn('arrange', 'tab_arrange'), tabBtn('pattern', 'tab_pattern')));
    body.appendChild(propsPane); body.appendChild(arrPane); body.appendChild(patPane);
  }

  // Text Box: rectangle / rounded / oval around the text, with up to two pointer arms
  function boxSection(txt) {
    const shape = ui().select({
      label: t('box_shape'), value: txt ? txt.box : textState.box,
      options: [{ v: 'none', l: t('box_none') }, { v: 'rect', l: t('box_rect') }, { v: 'round', l: t('box_round') }, { v: 'ellipse', l: t('box_ellipse') }, { v: 'cloud', l: t('box_cloud') }],
      onChange: (v) => {
        textState.box = v;   // the last chosen shape is also the shape of the next text box
        if (!txt) { T.renderPanel(); return; }
        OE.mutate((q) => { q.box = v; if (v !== 'none' && !q._boxInit) Object.assign(q, BOX_LOOK); if (v === 'none') q.arms = [null, null]; O.sync(q); });
        OE.commit('text box'); T.renderPanel();
      },
    });
    const kids = [shape.el];
    if (txt) kids.push(ui().colorRow({ label: t('background'), checked: !!txt.bgOn, value: txt.bg,
      onToggle: (v) => { OE.mutate((q) => { q.bgOn = v; }); OE.commit('background'); },
      onInput: (v) => OE.mutate((q) => { q.bg = v; }), onChange: () => OE.commit('background') }).el);
    if (txt && txt.box !== 'none') {
      if (txt.box === 'round') kids.push(ui().slider({ label: t('corner_radius'), min: 0, max: 200, value: txt.boxR, onInput: (v) => OE.mutate((q) => { q.boxR = v; }), onChange: () => OE.commit('radius') }).el);
      kids.push(ui().colorRow({ label: t('box_border'), checked: !!txt.bline, value: txt.bcol,
        onToggle: (v) => { OE.mutate((q) => { q.bline = v; }); OE.commit('border'); },
        onInput: (v) => OE.mutate((q) => { q.bcol = v; }), onChange: () => OE.commit('border') }).el);
      kids.push(ui().slider({ label: t('box_border_w'), min: 0, max: 30, value: txt.bsw, onInput: (v) => OE.mutate((q) => { q.bsw = v; }), onChange: () => OE.commit('border') }).el);
      kids.push(h('div', { class: 'hint' }, t('box_hint')));
    }
    return ui().section(t('text_box'), ...kids);
  }

  function textPanel(body0) {
    const body = h('div');
    const one = OE.single();
    const tbl = one && one.type === 'table' ? one : null;
    const txt = one && one.type === 'text' ? one : null;
    if (txt) {
      const ta = h('textarea', { class: 'textarea', rows: 4, dir: 'auto', value: txt.text });
      ta.value = txt.text;
      ta.addEventListener('input', () => { OE.mutate((q) => { q.text = ta.value; }); });
      ta.addEventListener('change', () => OE.commit('text'));
      ta.addEventListener('blur', () => { /* commit done on change */ });
      body.appendChild(ui().section(t('text'), ta));
      if (textState.pendingFocus) { textState.pendingFocus = false; setTimeout(() => { ta.focus(); ta.select(); }, 30); }
      const fonts = ui().select({ label: t('font'), value: txt.font, options: O.FONTS.map((f) => ({ v: f, l: f })), onChange: (v) => { OE.mutate((q) => { q.font = v; }); OE.commit('font'); } });
      const size = ui().num({ label: t('font_size'), value: txt.size, min: 4, max: 800, onChange: (v) => { OE.mutate((q) => { q.size = U.clamp(v || 12, 4, 800); }); OE.commit('font size'); } });
      const tog = (key, icon, title) => {
        const b = ui().btn({ icon, title, cls: 'icononly' + (txt[key] ? ' on' : ''), onClick: () => { const v = !OE.single()[key]; b.classList.toggle('on', v); OE.mutate((q) => { q[key] = v; }); OE.commit('text style'); } });
        return b;
      };
      const al = ui().seg({
        value: txt.align, onChange: (v) => { OE.mutate((q) => { q.align = v; }); OE.commit('align'); },
        items: [{ v: 'start', icon: PV.i18n.isRtl() ? 'alignr' : 'alignl', title: t('align_start') }, { v: 'center', icon: 'alignc', title: t('align_center') }, { v: 'end', icon: PV.i18n.isRtl() ? 'alignl' : 'alignr', title: t('align_end') }],
      });
      const dir = ui().seg({
        value: txt.dir, onChange: (v) => { OE.mutate((q) => { q.dir = v; }); OE.commit('direction'); },
        items: [{ v: 'auto', label: 'Auto' }, { v: 'ltr', label: 'LTR' }, { v: 'rtl', label: 'RTL' }],
      });
      body.appendChild(boxSection(txt));
      body.appendChild(ui().section(t('font'), fonts.el, size.el,
        h('div', { class: 'btnrow' }, tog('bold', 'bold', t('bold')), tog('italic', 'italic', t('italic')), tog('underline', 'underline', t('underline'))),
        al.el, h('div', { class: 'ptitle sub' }, t('direction')), dir.el,
        ui().slider({ label: t('line_height'), min: 80, max: 300, value: Math.round(txt.lh * 100), unit: '%', onInput: (v) => OE.mutate((q) => { q.lh = v / 100; }), onChange: () => OE.commit('line height') }).el,
        ui().slider({ label: t('padding'), min: 0, max: 80, value: txt.pad, onInput: (v) => OE.mutate((q) => { q.pad = v; }), onChange: () => OE.commit('padding') }).el));
    } else if (tbl) {
      body.appendChild(tableEditor(tbl));
      const fonts = ui().select({ label: t('font'), value: tbl.font, options: O.FONTS.map((f) => ({ v: f, l: f })), onChange: (v) => { OE.mutate((q) => { q.font = v; }); OE.commit('font'); } });
      const size = ui().num({ label: t('font_size'), value: tbl.size, min: 6, max: 300, onChange: (v) => { OE.mutate((q) => { q.size = v; }); OE.commit('font size'); } });
      body.appendChild(ui().section(t('font'), fonts.el, size.el));
    } else {
      body.appendChild(ui().btn({ label: t('insert_text'), icon: 'text', onClick: () => {
        const d = doc(), r = PV.viewer.canvas.getBoundingClientRect(), c = PV.viewer.toImage({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
        newText({ x: U.clamp(c.x - 180, 0, Math.max(0, d.w - 360)), y: U.clamp(c.y - 30, 0, Math.max(0, d.h - 60)) }, 0);
      } }));
      body.appendChild(h('div', { class: 'hint' }, t('text_hint')));
      body.appendChild(boxSection(null));
      const rows = ui().num({ label: t('rows'), value: textState.th, min: 1, max: 20, onChange: (v) => { textState.th = v; } });
      const cols = ui().num({ label: t('cols'), value: textState.tw, min: 1, max: 12, onChange: (v) => { textState.tw = v; } });
      body.appendChild(ui().section(t('table'), ui().row(rows.el, cols.el), h('div', { class: 'applyrow' }, ui().btn({
        label: t('insert_table'), icon: 'table', cls: 'primary',
        onClick: () => {
          const d = doc();
          const tb = O.make('table', { x: d.w * 0.15, y: d.h * 0.15, w: d.w * 0.7, size: Math.max(14, Math.round(d.h / 40)), fill: '#ffffff', stroke: st().stroke, sw: Math.max(1, Math.round(d.h / 600)) });
          O.resizeTable(tb, textState.th, textState.tw);
          OE.add(tb, 'add table');
          T.renderPanel();
        },
      }))));
    }
    if (txt) body.appendChild(OE.stylePanel({ noDash: true }));
    body.appendChild(OE.transformPanel());
    tabbedPanel(body0, body);
  }

  // back to the select tool of the shape section (right button / Esc)
  function exitToSelect() {
    draw.sub = 'select'; draw.tab = 'props';
    PV.tools.registry.draw.openSection('draw', true);
    T.renderPanel(); PV.viewer.requestRender();
  }

  T.register({
    id: 'text', icon: 'text', title: 'tool_text', cursor: 'text',
    panel: textPanel,
    refresh() { T.renderPanel(); },
    dblClick(pt, e) { OE.dblClick(pt, e); },
    pointerDown(pt, e) {
      // right button: leave the text tool for the select tool
      if (PV.settings.mouseIs('drawSelectTool', e, 'Click')) { exitToSelect(); return true; }
      if (OE.pointerDown(pt, e, { noMarquee: true })) return true;
      textState.create = { start: pt, cur: null };
      return true;
    },
    key(e) { if (e.key === 'Escape') { exitToSelect(); return true; } return false; },
    pointerMove(pt, e) {
      if (OE.drag) { OE.pointerMove(pt, e); return; }
      if (textState.create) { textState.create.cur = pt; PV.viewer.requestRender(); }
    },
    pointerUp(pt, e) {
      if (OE.drag) { OE.pointerUp(pt, e); return; }
      const c = textState.create;
      textState.create = null;
      if (!c) return;
      // a plain click creates nothing (it only clears the selection); a text box is made by dragging its width
      const dw = Math.abs(pt.x - c.start.x) * doc().zoom;
      if (dw < 20) { OE.setSel([]); PV.viewer.requestRender(); T.renderPanel(); return; }
      newText({ x: Math.min(c.start.x, pt.x), y: c.start.y }, Math.abs(pt.x - c.start.x));
    },
    hover(pt, e) { PV.viewer.canvas.style.cursor = OE.hover(pt, e) || 'text'; },
    drawOverlay(ctx, d, z) {
      OE.drawOverlay(ctx, d, z);
      const c = textState.create;
      if (c && c.cur) {
        ctx.save(); ctx.strokeStyle = '#2f7df6'; ctx.setLineDash([5 / z, 3 / z]); ctx.lineWidth = 1 / z;
        ctx.strokeRect(Math.min(c.start.x, c.cur.x), c.start.y, Math.abs(c.cur.x - c.start.x), 40 / z);
        ctx.restore();
      }
    },
  });

  // ======================= Image (insert pictures) =======================
  async function insertImageFromCanvas(cv) {
    const d = doc();
    if (!d) return;
    const k = Math.min(1, (d.w * 0.6) / cv.width, (d.h * 0.6) / cv.height);
    const w = cv.width * k, hh = cv.height * k;
    const o = O.make('image', { img: cv, x: (d.w - w) / 2, y: (d.h - hh) / 2, w, h: hh });
    OE.add(o, 'insert image');
    T.select('image');
  }
  PV.insertImageCanvas = insertImageFromCanvas;

  async function pickAndInsert() {
    const files = await PV.api.pickFiles({ multiple: false });
    if (!files.length) return;
    try { const { canvas } = await PV.api.loadCanvas(files[0]); await insertImageFromCanvas(canvas); } catch (e) { PV.ui.message(String(e.message || e)); }
  }

  T.register({
    id: 'image', icon: 'image', title: 'tool_image', cursor: 'default',
    panel(body0) {
      const body = h('div');
      body.appendChild(ui().section(t('insert_image'),
        h('div', { class: 'btnrow' },
          ui().btn({ icon: 'upload', label: t('from_file'), cls: 'primary compact', onClick: pickAndInsert }),
          ui().btn({ icon: 'paste', label: t('from_clipboard_s'), title: t('from_clipboard'), cls: 'compact', onClick: () => PV.app.pasteFromClipboard() })),
        h('div', { class: 'hint' }, t('image_tool_hint'))));
      const one = OE.single();
      if (one && one.type === 'image') {
        body.appendChild(ui().section(t('picture'),
          ui().slider({ label: t('corner_radius'), min: 0, max: 400, value: one.radius, onInput: (v) => OE.mutate((q) => { q.radius = v; }), onChange: () => OE.commit('radius') }).el));
        body.appendChild(OE.framePanel(one));
        if (!one.frame) body.appendChild(OE.stylePanel({ noFill: true, noDash: false }));
      }
      body.appendChild(OE.transformPanel());
      tabbedPanel(body0, body);
    },
    refresh() { T.renderPanel(); },
    dblClick(pt, e) { OE.dblClick(pt, e); },
    pointerDown(pt, e) { if (OE.framePickAt(pt)) return true; return OE.pointerDown(pt, e); },
    pointerMove(pt, e) { OE.pointerMove(pt, e); },
    pointerUp(pt, e) { OE.pointerUp(pt, e); },
    hover(pt, e) { PV.viewer.canvas.style.cursor = OE.hover(pt, e) || 'default'; },
    drawOverlay: (ctx, d, z) => OE.drawOverlay(ctx, d, z),
  });

  // ======================= Draw + Text + Image = one tool with sections =======================
  // The Text and Image tools stay as the implementation of their sections; only "Draw" is shown in the tool rail.
  (function () {
    const R = T.registry;
    const impl = { draw: R.draw, text: R.text, image: R.image };
    const SECTIONS = [['draw', 'brush', 'sec_shape'], ['text', 'text', 'tool_text'], ['image', 'image', 'tool_image']];
    T.order = T.order.filter((id) => id !== 'text' && id !== 'image');
    impl.text.parent = 'draw'; impl.image.parent = 'draw';
    const cur = () => impl[merged.section] || impl.draw;
    const setCursor = () => { if (PV.viewer && PV.viewer.canvas) PV.viewer.canvas.style.cursor = cur().cursor || 'crosshair'; };
    const typeSection = (o) => (o.type === 'text' || o.type === 'table' ? 'text' : o.type === 'image' ? 'image' : 'draw');
    function go(id, noRender) {
      if (merged.section === id) return;
      const old = cur();
      if (old.deactivate) old.deactivate(false);
      merged.section = id;
      if (cur().activate) cur().activate(false);
      setCursor();
      if (!noRender) T.renderPanel();
      PV.viewer.requestRender();
    }
    const merged = {
      id: 'draw', icon: 'brush', title: 'tool_draw', section: 'draw',
      get cursor() { return cur().cursor; },
      // the section follows the selected object: a text goes to the Text section, a picture to Image, any shape to Draw
      openSection(id, active) { if (active) go(id, true); else merged.section = id; },
      syncSection() { const one = OE.single(); if (one) go(typeSection(one), true); },
      activate(isNew) { if (isNew && !OE.single()) { /* keep the last section */ } this.syncSection(); const c = cur(); if (c.activate) c.activate(isNew); },
      deactivate(isNew) { const c = cur(); if (c.deactivate) c.deactivate(isNew); },
      panel(body) {
        const bar = h('div', { class: 'subgrid secbar' }, SECTIONS.map(([id, icon, title]) => h('button', {
          type: 'button', class: 'subbtn secbtn' + (merged.section === id ? ' on' : ''), title: t(title),
          onclick: () => go(id),
        }, ui().icon(icon, 20), h('span', null, t(title)))));
        body.appendChild(bar);
        const inner = h('div', { class: 'secbody' });   // everything of the open section lives in one box (the tabs style frames it)
        body.appendChild(inner);
        cur().panel(inner);
      },
      refresh() { const one = OE.single(); if (one) go(typeSection(one), true); T.renderPanel(); },
      pointerDown: (...a) => (cur().pointerDown ? cur().pointerDown(...a) : false),
      pointerMove: (...a) => { if (cur().pointerMove) cur().pointerMove(...a); },
      pointerUp: (...a) => { if (cur().pointerUp) cur().pointerUp(...a); },
      hover: (...a) => (cur().hover ? cur().hover(...a) : null),
      dblClick: (...a) => { if (cur().dblClick) cur().dblClick(...a); },
      key: (...a) => (OE.nudgeKey(a[0]) || (cur().key ? cur().key(...a) : false)),
      drawOverlay: (...a) => { if (cur().drawOverlay) cur().drawOverlay(...a); },
    };
    R.draw = merged;
    T.sectionIs = (id) => PV.state.tool === 'draw' && merged.section === id;
  })();

  // ======================= Color =======================
  const DEFAULT_COLORS = { fill: '#ffffff', stroke: '#000000' };
  const PALETTE = ['#000000', '#ffffff', '#e5484d', '#f76b15', '#ffd43b', '#30a46c', '#12a594', '#2f7df6', '#6e56cf', '#e93d82', '#8b8d98', '#7c4a2d'];

  let gradSync = null; // set by the colour panel: shows "solid colour" when a solid fill is chosen
  function applyColor(k, v, live) {
    st()[k] = v;
    // choosing a solid fill colour for a gradient shape turns it into a solid-colour shape
    const toSolid = k === 'fill' && st().gradient;
    if (toSolid) { st().gradient = false; if (gradSync) gradSync(); }
    OE.mutate((o) => {
      if (k === 'fill' && LINEISH.includes(o.type)) { o.stroke = v; } else o[k] = v;
      if (toSolid || (k === 'fill' && o.gradient && !LINEISH.includes(o.type))) o.gradient = false;
    });
    if (!live) OE.commit('color');
    PV.bus.emit('colorschanged');
  }
  // used by the colour box of the Studio rail
  T.setStyleColor = (k, v, live) => applyColor(k, v, live);
  T.swapStyleColors = () => { const a = st().fill, b = st().stroke; applyColor('fill', b); applyColor('stroke', a); };
  T.defaultStyleColors = () => { applyColor('fill', DEFAULT_COLORS.fill); applyColor('stroke', DEFAULT_COLORS.stroke); };

  // ---------- gradient editor (Photoshop-like bar with stops and midpoints) ----------
  function gradEditor({ s, gstops, push }) {
    let sel = 0;
    const bar = h('div', { class: 'gbar' });
    const track = h('div', { class: 'gtrack' });
    const wrap = h('div', { class: 'gwrap' }, h('div', { class: 'gmids' }), track, h('div', { class: 'gstopsrow' }));
    const mids = wrap.firstChild, stopsRow = wrap.lastChild;
    wrap.tabIndex = -1; wrap.style.outline = 'none';
    // Delete removes the selected colour (two always remain)
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.stopPropagation(); e.preventDefault();
      if (gstops().length <= 2) { PV.ui.toast(t('grad_min_stops')); return; }
      const c = cur(); s.gstops = gstops().filter((q) => q !== c); sel = 0; push(true); draw(); showDetail();
    });
    track.appendChild(bar);
    const detail = h('div', { class: 'gdetail' });
    const sorted = () => gstops().sort((a, b) => a.p - b.p);
    const css = () => {
      const st = sorted();
      const parts = [];
      st.forEach((x, i) => {
        parts.push(`${O.rgba(x.c, x.a)} ${(x.p * 100).toFixed(1)}%`);
        const n = st[i + 1];
        if (n && Math.abs((x.m == null ? 0.5 : x.m) - 0.5) > 0.001) {
          const pw = Math.log(0.5) / Math.log(U.clamp(x.m, 0.05, 0.95));
          for (let k = 1; k < 8; k++) {
            const q = k / 8, y = Math.pow(q, pw), A = parseInt(x.c.slice(1), 16), B = parseInt(n.c.slice(1), 16);
            const ch = (sh) => Math.round(((A >> sh) & 255) + (((B >> sh) & 255) - ((A >> sh) & 255)) * y);
            parts.push(`rgba(${ch(16)},${ch(8)},${ch(0)},${x.a + (n.a - x.a) * y}) ${((x.p + (n.p - x.p) * q) * 100).toFixed(1)}%`);
          }
        }
      });
      return `linear-gradient(to right, ${parts.join(', ')})`;
    };
    const draw = () => {
      const st = sorted();
      bar.style.background = css();
      stopsRow.textContent = ''; mids.textContent = '';
      st.forEach((x, i) => {
        const b = h('div', { class: 'gstop' + (i === sel ? ' on' : ''), style: { left: x.p * 100 + '%' } }, h('i', { style: { background: x.c } }));
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault(); e.stopPropagation(); sel = i; wrap.focus(); b.setPointerCapture(e.pointerId);
          const r = track.getBoundingClientRect();
          let away = false;
          const mv = (ev) => {
            const cur = sorted()[sel]; cur.p = U.clamp((ev.clientX - r.left) / r.width, 0, 1); bar.style.background = css(); b.style.left = cur.p * 100 + '%';
            // dragged far above / below the bar: it will be removed when released (if more than two colours remain)
            away = gstops().length > 2 && Math.abs(ev.clientY - (r.top + r.height / 2)) > 36; b.style.opacity = away ? '0.35' : '';
            push(false); showDetail();
          };
          const up = () => {
            b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up);
            if (away) { s.gstops = gstops().filter((q) => q !== cur0); sel = 0; push(true); draw(); showDetail(); return; }
            sel = sorted().indexOf(cur0); push(true); draw(); showDetail();
          };
          const cur0 = x;
          b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up);
          draw2(); showDetail();
        });
        stopsRow.appendChild(b);
        const n = st[i + 1];
        if (n) {
          const m = x.m == null ? 0.5 : x.m;
          const d = h('div', { class: 'gmid', style: { left: (x.p + (n.p - x.p) * m) * 100 + '%' } });
          d.addEventListener('pointerdown', (e) => {
            e.preventDefault(); e.stopPropagation(); d.setPointerCapture(e.pointerId);
            const r = track.getBoundingClientRect();
            const mv = (ev) => { const f = (((ev.clientX - r.left) / r.width) - x.p) / Math.max(0.001, n.p - x.p); x.m = U.clamp(f, 0.05, 0.95); d.style.left = (x.p + (n.p - x.p) * x.m) * 100 + '%'; bar.style.background = css(); push(false); };
            const up = () => { d.removeEventListener('pointermove', mv); d.removeEventListener('pointerup', up); push(true); };
            d.addEventListener('pointermove', mv); d.addEventListener('pointerup', up);
          });
          d.addEventListener('dblclick', () => { x.m = 0.5; push(true); draw(); });
          mids.appendChild(d);
        }
      });
    };
    const draw2 = () => stopsRow.querySelectorAll('.gstop').forEach((el, i) => el.classList.toggle('on', i === sel));
    // click on the bar: new stop with the colour found there
    track.addEventListener('pointerdown', (e) => {
      wrap.focus();
      const r = track.getBoundingClientRect();
      const p = U.clamp((e.clientX - r.left) / r.width, 0, 1);
      const st = sorted();
      let lo = st[0], hi = st[st.length - 1];
      for (let i = 0; i < st.length - 1; i++) if (p >= st[i].p && p <= st[i + 1].p) { lo = st[i]; hi = st[i + 1]; }
      const k = hi.p === lo.p ? 0 : U.clamp((p - lo.p) / (hi.p - lo.p), 0, 1);
      const A = parseInt(lo.c.slice(1), 16), B = parseInt(hi.c.slice(1), 16);
      const ch = (sh) => Math.round(((A >> sh) & 255) + (((B >> sh) & 255) - ((A >> sh) & 255)) * k);
      const c = '#' + [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('');
      const ns = { p, c, a: lo.a + (hi.a - lo.a) * k, m: 0.5 };
      gstops().push(ns);
      sel = sorted().indexOf(ns);
      push(true); draw(); showDetail();
    });
    const colorIn = ui().color({ label: t('color'), value: '#000000', onInput: (v) => { cur().c = v; bar.style.background = css(); stopsRow.children[sel] && (stopsRow.children[sel].firstChild.style.background = v); push(false); }, onChange: () => push(true) });
    const opIn = ui().slider({ label: t('opacity'), min: 0, max: 100, value: 100, unit: '%', onInput: (v) => { cur().a = v / 100; bar.style.background = css(); push(false); }, onChange: () => push(true) });
    const posIn = ui().num({ label: t('position'), value: 0, min: 0, max: 100, step: 1, onChange: (v) => { cur().p = U.clamp(v, 0, 100) / 100; const c = cur(); sel = sorted().indexOf(c); push(true); draw(); showDetail(); } });
    const delBtn = ui().btn({ icon: 'trash', label: t('delete'), onClick: () => { if (gstops().length <= 2) { PV.ui.toast(t('grad_min_stops')); return; } const c = cur(); s.gstops = gstops().filter((q) => q !== c); sel = 0; push(true); draw(); showDetail(); } });
    const cur = () => sorted()[Math.min(sel, gstops().length - 1)];
    function showDetail() {
      const c = cur();
      colorIn.set(c.c); opIn.set ? opIn.set(Math.round(c.a * 100)) : null; posIn.set(Math.round(c.p * 100));
    }
    // type / angle / reverse in one row
    const typeSel = ui().select({ label: t('grad_type'), value: s.gType || 'linear', options: [{ v: 'linear', l: t('linear') }, { v: 'radial', l: t('radial') }], onChange: (v) => { s.gType = v; push(true); } });
    const angIn = ui().num({ label: t('angle'), value: s.gAngle, min: 0, max: 360, onChange: (v) => { s.gAngle = v || 0; push(true); } });
    const revBtn = ui().btn({ icon: 'swap', label: t('reverse'), onClick: () => {
      const st = sorted(); const rev = st.map((x, i) => ({ p: 1 - x.p, c: x.c, a: x.a, m: st[i - 1] ? 1 - (st[i - 1].m == null ? 0.5 : st[i - 1].m) : 0.5 })).reverse();
      s.gstops = rev; sel = Math.max(0, rev.length - 1 - sel); push(true); draw(); showDetail();
    } });
    draw(); showDetail();
    return h('div', { class: 'grad' },
      h('div', { class: 'grow' }, typeSel.el, angIn.el, revBtn),
      wrap, h('div', { class: 'hint' }, t('grad_hint')),
      h('div', { class: 'gcolorrow' }, colorIn.el), opIn.el, h('div', { class: 'grow2' }, posIn.el, delBtn));
  }

  T.register({
    id: 'color', icon: 'palette', title: 'tool_color', cursor: 'default',
    // the mouse selects / moves shapes here too, so the colour can be chosen for the shape you pick
    refresh() {
      const one = OE.single();
      if (one && one.type !== 'image') {
        const s = st();
        ['fill', 'stroke', 'gradient', 'g2', 'gAngle', 'gType'].forEach((k) => { if (one[k] !== undefined) s[k] = one[k]; });
        s.gstops = one.gstops ? JSON.parse(JSON.stringify(one.gstops)) : null;
      }
      T.renderPanel();
    },
    dblClick(pt, e) { OE.dblClick(pt, e); },
    pointerDown(pt, e) { return OE.pointerDown(pt, e); },
    pointerMove(pt, e) { OE.pointerMove(pt, e); },
    pointerUp(pt, e) { OE.pointerUp(pt, e); },
    hover(pt, e) { PV.viewer.canvas.style.cursor = OE.hover(pt, e) || 'default'; },
    drawOverlay: (ctx, d, z) => OE.drawOverlay(ctx, d, z),
    panel(body) {
      const s = st();
      const fillIn = ui().colorRow({ label: t('fill'), value: s.fill, onInput: (v) => applyColor('fill', v, true), onChange: () => OE.commit('color') });
      const strokeIn = ui().colorRow({ label: t('stroke'), value: s.stroke, onInput: (v) => applyColor('stroke', v, true), onChange: () => OE.commit('color') });
      const sync = () => { fillIn.set(s.fill); strokeIn.set(s.stroke); };
      const pick = (k) => {
        PV.ui.startPick(null, (c) => { applyColor(k, c); sync(); });
      };
      body.appendChild(ui().section(t('colors'),
        fillIn.el,
        strokeIn.el,
        h('div', { class: 'btnrow' },
          ui().btn({ icon: 'swap', label: t('swap_colors'), cls: 'compact tight', onClick: () => { const a = s.fill, b = s.stroke; applyColor('fill', b); applyColor('stroke', a); sync(); } }),
          ui().btn({ icon: 'refresh', label: t('default_colors'), cls: 'compact tight', onClick: () => { applyColor('fill', DEFAULT_COLORS.fill); applyColor('stroke', DEFAULT_COLORS.stroke); sync(); } }))));
      const custom = () => (PV.settings.data.customPalette = PV.settings.data.customPalette || []);
      const gradCss = (g) => {
        const sts = g.stops.slice().sort((x, y) => x.p - y.p).map((x) => `${O.rgba(x.c, x.a)} ${(x.p * 100).toFixed(1)}%`).join(', ');
        return g.type === 'radial' ? `radial-gradient(circle, ${sts})` : `linear-gradient(${(g.angle || 0) + 90}deg, ${sts})`;
      };
      const sameItem = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const applyGrad = (g) => {
        s.gradient = true; s.gstops = JSON.parse(JSON.stringify(g.stops)); s.gType = g.type; s.gAngle = g.angle || 0;
        OE.mutate((o) => { o.gradient = true; o.gstops = JSON.parse(JSON.stringify(g.stops)); o.gType = g.type; o.gAngle = g.angle || 0; });
        OE.commit('gradient'); T.renderPanel();
      };
      const swatch = (c, isCustom) => {
        const isG = typeof c === 'object';
        return h('button', {
          type: 'button', class: 'swatch', style: { background: isG ? gradCss(c) : c }, title: isG ? t('gradient') : c,
          onclick: (e) => {
            if (isCustom && e.altKey) { PV.settings.data.customPalette = custom().filter((x) => !sameItem(x, c)); PV.settings.save(); T.renderPanel(); return; }
            if (isG) { applyGrad(c); return; }
            applyColor(e.shiftKey ? 'stroke' : 'fill', c); sync();
          },
          oncontextmenu: (e) => { e.preventDefault(); if (!isG) { applyColor('stroke', c); sync(); } },
        });
      };
      const addBtn = h('button', {
        type: 'button', class: 'swatch addswatch', title: t('add_to_palette'),
        onclick: () => {
          if (st().gradient) {
            // gradient mode: the whole current gradient goes into the palette
            const g = { stops: JSON.parse(JSON.stringify(gstops())), type: s.gType || 'linear', angle: s.gAngle || 0 };
            if (!custom().some((x) => sameItem(x, g))) { custom().push(g); PV.settings.save(); }
          } else {
            const c = st().fill.toLowerCase();
            if (!PALETTE.includes(c) && !custom().includes(c)) { custom().push(c); PV.settings.save(); }
          }
          T.renderPanel();
        },
      }, '+');
      body.appendChild(ui().section(t('palette'), h('div', { class: 'swatches' }, PALETTE.map((c) => swatch(c, false)).concat(custom().map((c) => swatch(c, true)), [addBtn])), h('div', { class: 'hint' }, t('palette_hint') + ' ' + t('palette_add_hint'))));
      const gMode = ui().seg({
        value: s.gradient ? 'grad' : 'solid',
        items: [{ v: 'solid', icon: 'solid', label: t('solid_color') }, { v: 'grad', icon: 'gradient', label: t('gradient') }], cls: 'iconcol',
        onChange: (v) => { s.gradient = v === 'grad'; OE.mutate((o) => { o.gradient = s.gradient; if (s.gradient) copyGrad(o); }); OE.commit('gradient'); gBox.style.display = s.gradient ? '' : 'none'; },
      });
      const copyGrad = (o) => { o.gstops = JSON.parse(JSON.stringify(gstops())); o.gType = s.gType || 'linear'; o.gAngle = s.gAngle; };
      const gstops = () => { if (!s.gstops) s.gstops = [{ p: 0, c: s.fill, a: 1, m: 0.5 }, { p: 1, c: s.g2, a: 1, m: 0.5 }]; return s.gstops; };
      const push = (commit) => { OE.mutate((o) => { o.gradient = true; copyGrad(o); }); if (commit) OE.commit('gradient'); };
      const gBox = h('div', { style: { display: s.gradient ? '' : 'none' } }, gradEditor({ s, gstops, push }));
      gradSync = () => { gMode.set('solid'); gBox.style.display = 'none'; };
      body.appendChild(ui().section(t('fill_type'), gMode.el, gBox));
      body.appendChild(h('div', { class: 'hint' }, t('color_tool_hint')));
    },
  });
})();
