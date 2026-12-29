// Selecting, moving, resizing, rotating and arranging drawn objects (shared by the draw, text and image tools)
(function () {
  const U = PV.util;
  const O = PV.objs;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const OE = { drag: null };
  const doc = () => PV.state.cur;
  const HANDLES = [
    ['nw', -1, -1, 'nwse-resize'], ['n', 0, -1, 'ns-resize'], ['ne', 1, -1, 'nesw-resize'], ['e', 1, 0, 'ew-resize'],
    ['se', 1, 1, 'nwse-resize'], ['s', 0, 1, 'ns-resize'], ['sw', -1, 1, 'nesw-resize'], ['w', -1, 0, 'ew-resize'],
  ];

  OE.selected = () => { const d = doc(); return d ? d.objects.filter((o) => d.sel.includes(o.id)) : []; };
  OE.single = () => { const s = OE.selected(); return s.length === 1 ? s[0] : null; };

  let lastKey = '';
  OE.setSel = (ids) => {
    OE.hsel = null;
    const d = doc();
    if (!d) return;
    d.sel = ids;
    if (OE.imgEdit && !(ids.length === 1 && ids[0] === OE.imgEdit)) OE.imgEdit = null;
    const key = ids.join(',');
    PV.viewer.requestRender();
    if (key !== lastKey) { lastKey = key; PV.bus.emit('selchanged'); }
  };
  OE.add = (o, label) => {
    const d = doc();
    O.sync(o);
    d.objects.push(o);
    d.commit(label || 'add');
    OE.setSel([o.id]);
    PV.viewer.requestRender();
  };
  OE.remove = () => {
    const d = doc();
    if (!d || !d.sel.length) return false;
    const gone = d.objects.filter((o) => d.sel.includes(o.id)), kill = gone.map((o) => (o.type === 'image' ? O.frameOf(o) : null)).filter((F) => F && F.fauto && !d.objects.some((q) => !gone.includes(q) && q.frame === F.id));
    d.objects = d.objects.filter((o) => !d.sel.includes(o.id) && !kill.includes(o));
    d.commit('delete');
    OE.setSel([]);
    return true;
  };
  OE.duplicate = () => {
    const d = doc();
    const sel = OE.selected();
    if (!sel.length) return;
    const ids = [];
    const idMap = {};
    sel.forEach((o) => { const c = O.clone(o); c.id = U.uid(); idMap[o.id] = c.id; c.x += 20; c.y += 20; if (c.pivot) c.pivot = [c.pivot[0] + 20, c.pivot[1] + 20]; d.objects.push(c); ids.push(c.id); });
    // a copied picture gets its own copy of the frame (otherwise both would drag the same frame)
    d.objects.filter((c) => ids.includes(c.id) && c.frame).forEach((c) => {
      if (idMap[c.frame]) { c.frame = idMap[c.frame]; return; }
      const F = d.objects.find((q) => q.id === c.frame);
      if (!F) return;
      const cf = O.clone(F); cf.id = U.uid(); cf.x += 20; cf.y += 20; if (cf.pivot) cf.pivot = [cf.pivot[0] + 20, cf.pivot[1] + 20];
      d.objects.splice(d.objects.indexOf(c), 0, cf); c.frame = cf.id;
    });
    d.commit('duplicate');
    OE.setSel(ids);
  };

  // run fn on each selected object and re-render (commit separately)
  OE.mutate = (fn) => { OE.selected().forEach((o) => { if (o.w0 == null) { o.w0 = o.w; o.h0 = o.h; } fn(o); O.sync(o); }); PV.viewer.requestRender(); };
  OE.commit = (label) => { const d = doc(); if (d && OE.selected().length) d.commit(label || 'edit'); };


  // ---------- shape handles (green dots): each shape type gets its own direct controls ----------
  // pos = local point (or world point when world:true); drag(o, lx, ly, wx, wy, e, z) edits the object; text(o) is shown beside the pointer while dragging
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  const degOf = (nx, ny, off) => { let a = (Math.atan2(ny, nx) * 180) / Math.PI + (off || 0); a = ((a % 360) + 360) % 360; return a; };
  const snapA = (a, e) => (e && e.shiftKey ? Math.round(a / 15) * 15 % 360 : Math.round(a));
  // handles selected with Shift (several of the same family move together)
  const inSelH = (q, id) => !!(OE.hsel && OE.hsel.id === q.id && OE.hsel.ids.includes(id));
  function ghandles(o, z) {
    const out = [];
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rx = Math.abs(o.w / 2) || 1, ry = Math.abs(o.h / 2) || 1;
    const edge = (deg, f) => [cx + Math.cos((deg * Math.PI) / 180) * rx * f, cy + Math.sin((deg * Math.PI) / 180) * ry * f];
    const norm = (lx, ly) => [(lx - cx) / rx, (ly - cy) / ry];
    const add = (id, pos, drag, text, world, fam) => out.push({ id, pos, drag, text, world, fam });
    // count handle (green diamond below / beside the shape): drag sideways, one step per ~20 px
    const addCnt = (id, pos, key, min, max, px = 20, unit = '', axis = 'x') => out.push({ id, pos, drag: null, text: (q) => Math.round(q[key]) + unit, cnt: { key, min, max, px, axis } });
    const by = o.y + o.h + 22 / z;
    const t = o.type;
    if (t === 'rect') {
      const off = 16 / z, rv = o.rr || [o.radius || 0, o.radius || 0, o.radius || 0, o.radius || 0], mr = Math.min(o.w, o.h) / 2;
      const X = o.x, Y = o.y, XR = o.x + o.w, YB = o.y + o.h;
      const pos = [[X + off + rv[0], Y + off], [XR - off - rv[1], Y + off], [XR - off - rv[2], YB - off], [X + off + rv[3], YB - off]];
      const dist = [(q, lx) => lx - q.x - off, (q, lx) => q.x + q.w - off - lx, (q, lx) => q.x + q.w - off - lx, (q, lx) => lx - q.x - off];
      pos.forEach((p, i) => add('rad' + i, p, (q, lx) => {
        const r = Math.round(clampN(dist[i](q, lx), 0, Math.min(q.w, q.h) / 2));
        if (inSelH(q, 'rad' + i)) { const b = q.rr ? q.rr.slice() : [q.radius || 0, q.radius || 0, q.radius || 0, q.radius || 0]; b[i] = r; q.rr = b; }
        else { q.radius = r; delete q.rr; }
      }, (q) => Math.round(q.rr ? q.rr[i] : (q.radius || 0)) + ' px', false, 'rad'));
      out.slice(-4).forEach((g, i) => {
        g.val = (q) => (q.rr ? q.rr[i] : q.radius || 0);
        g.setv = (q, v) => { const b = q.rr ? q.rr.slice() : new Array(4).fill(q.radius || 0); b[i] = clampN(v, 0, Math.min(q.w, q.h) / 2); q.rr = b; };
      });
    }
    if (t === 'polygon') {
      if (o.star) {
        const pp = O.polyPoints(o);
        add('inner', pp[1], (q, lx, ly) => { const [nx, ny] = norm(lx, ly); q.inner = clampN(Math.round(Math.hypot(nx, ny) * 100) / 100, 0.1, 0.9); }, (q) => Math.round(q.inner * 100) + '%');
      } else if (o.shape === 'trap') {
        const tw = o.w * clampN(o.top == null ? 0.6 : o.top, 0, 1), slack = (o.w - tw) / 2, l = o.x + slack + (o.skew || 0) / 100 * slack;
        const set = (q, left, right) => {
          const w2 = clampN(right - left, 0, q.w), mid = (left + right) / 2, sl = (q.w - w2) / 2;
          q.top = Math.round((w2 / q.w) * 100) / 100;
          q.skew = sl < 0.5 ? 0 : Math.round(clampN(((mid - (q.x + q.w / 2)) / sl) * 100, -100, 100));
        };
        add('tl', [l, o.y], (q, lx, ly, wx, wy, e) => { const pp = O.polyPoints(q); if (e && e.ctrlKey && !inSelH(q, 'tl')) { const mid = (pp[0][0] + pp[1][0]) / 2, hf = Math.max(0.5, Math.abs(lx - mid)); set(q, mid - hf, mid + hf); } else set(q, Math.min(lx, pp[1][0] - 1), pp[1][0]); }, (q) => Math.round(q.top * 100) + '% / ' + Math.round(q.skew) + '%', false, 'ts');
        add('tr', [l + tw, o.y], (q, lx, ly, wx, wy, e) => { const pp = O.polyPoints(q); if (e && e.ctrlKey && !inSelH(q, 'tr')) { const mid = (pp[0][0] + pp[1][0]) / 2, hf = Math.max(0.5, Math.abs(lx - mid)); set(q, mid - hf, mid + hf); } else set(q, pp[0][0], Math.max(lx, pp[0][0] + 1)); }, (q) => Math.round(q.top * 100) + '% / ' + Math.round(q.skew) + '%', false, 'ts');
      } else if (o.shape === 'rhomb') {
        const pp = O.polyPoints(o);
        const both = (q, v, e, k) => { v = Math.round(clampN(v, -90, 90)); if ((e && e.ctrlKey) || inSelH(q, 'lc') || inSelH(q, 'rc')) q[k] = v; else { q.lv = v; q.rv = v; } };
        add('lc', pp[3], (q, lx, ly, wx, wy, e) => both(q, ((ly - (q.y + q.h / 2)) / (q.h / 2)) * 100, e, 'lv'), (q) => Math.round(q.lv || 0) + '% / ' + Math.round(q.rv || 0) + '%', false, 'rv');
        add('rc', pp[1], (q, lx, ly, wx, wy, e) => both(q, ((ly - (q.y + q.h / 2)) / (q.h / 2)) * 100, e, 'rv'), (q) => Math.round(q.lv || 0) + '% / ' + Math.round(q.rv || 0) + '%', false, 'rv');
        add('tp', pp[0], (q, lx) => { q.ax = Math.round(clampN(((lx - (q.x + q.w / 2)) / (q.w / 2)) * 100, -90, 90)); }, (q) => Math.round(q.ax || 0) + '%');
      } else if (o.shape === 'tri') {
        const pp = O.polyPoints(o);
        add('tp', pp[0], (q, lx) => { q.ax = Math.round(clampN(((lx - (q.x + q.w / 2)) / (q.w / 2)) * 100, -100, 100)); }, (q) => Math.round(q.ax || 0) + '%');
      } else if (o.shape === 'para') {
        const sk = o.skew == null ? 30 : o.skew;
        add('sk', [o.x + o.w / 2 + (sk / 100) * o.w / 2, o.y], (q, lx) => { q.skew = Math.round(clampN(((2 * (lx - (q.x + q.w / 2))) / q.w) * 100, -80, 80)); }, (q) => Math.round(q.skew) + '%');
      }
    }
    if (t === 'lens' && o.w > 1 && o.h > 1) {
      // arm width: at the corner where the arm meets the circle; magnification: inside the rim (drag inwards = stronger)
      const G = O.lensGeom(o);
      if (G.dist > G.rr * 1.02) {
        const back = Math.sqrt(Math.max(0, G.rr * G.rr - G.bw * G.bw)) * 0.85;
        add('aw', [G.cx + G.ux * back + G.nx * G.bw, G.cy + G.uy * back + G.ny * G.bw],
          (q, lx, ly) => { const g = O.lensGeom(q); q.aw = Math.round(clampN((Math.abs((lx - g.cx) * g.nx + (ly - g.cy) * g.ny) / g.rr) * 100, 10, 95)); },
          (q) => Math.round(q.aw == null ? 45 : q.aw) + '%');
      }
      const mg = clampN(o.mag || 2.5, 1.1, 8), dm = G.rr * (0.95 - 0.1 * mg);
      add('mag', [G.cx - G.ux * dm, G.cy - G.uy * dm],
        (q, lx, ly) => { const g = O.lensGeom(q); q.mag = Math.round(clampN((0.95 - Math.hypot(lx - g.cx, ly - g.cy) / g.rr) / 0.1, 1.1, 8) * 10) / 10; },
        (q) => '×' + (q.mag || 2.5).toFixed(1));
    }
    if (t === 'ellipse') {
      const s1 = o.s1 == null ? 0 : o.s1, s2 = o.s2 == null ? 360 : o.s2;
      let sw = (((s2 - s1) % 360) + 360) % 360; if (sw === 0 && s2 !== s1) sw = 360;
      add('s1', edge(s1, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.s1 = snapA(degOf(nx, ny), e); }, (q) => Math.round(q.s1 || 0) + '°');
      add('s2', edge(s2, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.s2 = snapA(degOf(nx, ny), e); }, (q) => Math.round(q.s2 == null ? 360 : q.s2) + '°');
      const hole = clampN((o.hole || 0) / 100, 0, 1);
      add('hole', edge(s1 + sw / 2, Math.max(hole, 0.14)), (q, lx, ly) => { const [nx, ny] = norm(lx, ly); q.hole = Math.round(clampN(Math.hypot(nx, ny), 0, 1) * 100); }, (q) => Math.round(q.hole || 0) + '%');
    }
    if (t === 'arc') {
      add('a1', edge(o.a1, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a1 = snapA(degOf(nx, ny), e); }, (q) => Math.round(q.a1) + '°');
      add('a2', edge(o.a2, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a2 = snapA(degOf(nx, ny), e); }, (q) => Math.round(q.a2) + '°');
    }
    if (t === 'spiral') {
      add('a2', edge((o.a2 == null ? 360 : o.a2) - 90, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a2 = snapA(degOf(nx, ny, 90), e); }, (q) => Math.round(q.a2) + '°');
      add('a1', edge((o.a1 || 0) - 90, 0.3), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a1 = snapA(degOf(nx, ny, 90), e); }, (q) => Math.round(q.a1) + '°');
    }
    if (t === 'polar') {
      add('a1', edge((o.a1 || 0) - 90, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a1 = snapA(degOf(nx, ny, 90), e); }, (q) => Math.round(q.a1) + '°');
      add('a2', edge((o.a2 == null ? 360 : o.a2) - 90, 1), (q, lx, ly, wx, wy, e) => { const [nx, ny] = norm(lx, ly); q.a2 = snapA(degOf(nx, ny, 90), e); }, (q) => Math.round(q.a2) + '°');
    }
    if (t === 'cog') {
      const N = Math.max(3, Math.round(o.teeth || 12)), holeF = clampN((o.holeP == null ? 30 : o.holeP) / 100, 0, 0.95), rootF = clampN((o.rootP == null ? 78 : o.rootP) / 100, 0.05, 0.98);
      add('hole', edge(-90, Math.max(holeF, 0.14)), (q, lx, ly) => { const [nx, ny] = norm(lx, ly); q.holeP = Math.round(clampN(Math.hypot(nx, ny) * 100, 0, Math.min(90, (q.rootP == null ? 78 : q.rootP) - 4))); }, (q) => Math.round(q.holeP) + '%');
      add('root', edge(-90 + 180 / N, rootF), (q, lx, ly) => { const [nx, ny] = norm(lx, ly); q.rootP = Math.round(clampN(Math.hypot(nx, ny) * 100, (q.holeP == null ? 30 : q.holeP) + 4, 98)); }, (q) => Math.round(q.rootP) + '%');
      const trv = Math.max(0, o.tr || 0), grv = Math.max(0, o.gr || 0), offc = 16 / z;
      add('tipr', [cx, o.y + offc + trv], (q, lx, ly) => { q.tr = Math.round(clampN(ly - q.y - offc, 0, 200)); }, (q) => Math.round(q.tr || 0) + ' px');
      add('gapr', edge(-90 + 180 / N, rootF + (offc + grv) / rx), (q, lx, ly) => {
        const [nx, ny] = norm(lx, ly), rxq = Math.abs(q.w / 2) || 1, rootQ = clampN((q.rootP == null ? 78 : q.rootP) / 100, 0.05, 0.98);
        q.gr = Math.round(clampN((Math.hypot(nx, ny) - rootQ) * rxq - offc, 0, 200));
      }, (q) => Math.round(q.gr || 0) + ' px');
    }
    if (t === 'arrow' && !o.dim && o.pts.length === 2 && o.head !== 'block' && o.head !== 'none') {
      const p0 = [o.x + o.pts[0][0], o.y + o.pts[0][1]], p1 = [o.x + o.pts[1][0], o.y + o.pts[1][1]];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1, ux = (p1[0] - p0[0]) / len, uy = (p1[1] - p0[1]) / len;
      const base = Math.max(10, o.sw * 4.5), hs = Math.min(len * 0.6, base * (o.hsc || 1));
      const bd = o.bend || 0, bs = o.bsk || 0, nx0 = -uy, ny0 = ux;
      let tx = ux, ty = uy;
      if (bd || bs) { const Cx = (p0[0] + p1[0]) / 2 + nx0 * bd * len + ux * bs * len, Cy = (p0[1] + p1[1]) / 2 + ny0 * bd * len + uy * bs * len, l2 = Math.hypot(p1[0] - Cx, p1[1] - Cy) || 1; tx = (p1[0] - Cx) / l2; ty = (p1[1] - Cy) / l2; }
      const filled = o.head === 'single' || o.head === 'double', wr = o.hwr || (filled ? 0.45 : 0.5);
      add('head', [p1[0] - tx * hs - ty * hs * wr, p1[1] - ty * hs + tx * hs * wr], (q, lx, ly, wx, wy, e) => {
        const a = [q.x + q.pts[0][0], q.y + q.pts[0][1]], b = [q.x + q.pts[1][0], q.y + q.pts[1][1]];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let vx = (b[0] - a[0]) / L, vy = (b[1] - a[1]) / L;
        if (q.bend || q.bsk) { const Cx = (a[0] + b[0]) / 2 - vy * (q.bend || 0) * L + (b[0] - a[0]) * (q.bsk || 0), Cy = (a[1] + b[1]) / 2 + vx * (q.bend || 0) * L + (b[1] - a[1]) * (q.bsk || 0), l3 = Math.hypot(b[0] - Cx, b[1] - Cy) || 1; vx = (b[0] - Cx) / l3; vy = (b[1] - Cy) / l3; }
        const proj = (b[0] - lx) * vx + (b[1] - ly) * vy, perp = Math.abs((b[0] - lx) * -vy + (b[1] - ly) * vx);
        const base2 = Math.max(10, q.sw * 4.5), hl = Math.max(4, proj);
        q.hsc = Math.round(clampN(hl / base2, 0.3, 6) * 100) / 100;
        if (!(e && e.shiftKey)) q.hwr = Math.round(clampN(perp / hl, 0.1, 1.5) * 100) / 100;
      }, (q) => '×' + (q.hsc || 1).toFixed(2) + ' / ' + (q.hwr || (filled ? 0.45 : 0.5)).toFixed(2));
    }
    // rounding of the corners of polygon-like shapes
    if (t === 'polygon' && O.roundable(o)) {
      const pp = O.polyPoints(o), n = pp.length, off = 16 / z;
      const mx = pp.reduce((a, p) => a + p[0], 0) / n, my = pp.reduce((a, p) => a + p[1], 0) / n;
      const inward = (i) => { const dx = mx - pp[i][0], dy = my - pp[i][1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
      const rad0 = O.cornerRadii(o, n);
      const radOf = (q, i, id) => (q.star ? Math.round(i % 2 ? q.ri || 0 : q.ro || 0) : Math.round(q.rr ? q.rr[i] : q.crn || 0));
      const mk = (id, i, set, fam) => {
        const u = inward(i), r = rad0[i] || 0;
        add(id, [pp[i][0] + u[0] * (off + r), pp[i][1] + u[1] * (off + r)], (q, lx, ly) => {
          const p2 = O.polyPoints(q), m2x = p2.reduce((a, p) => a + p[0], 0) / p2.length, m2y = p2.reduce((a, p) => a + p[1], 0) / p2.length;
          const dx = m2x - p2[i][0], dy = m2y - p2[i][1], l = Math.hypot(dx, dy) || 1;
          set(q, Math.round(clampN(((lx - p2[i][0]) * dx + (ly - p2[i][1]) * dy) / l - off, 0, 300)));
        }, (q) => radOf(q, i, id) + ' px', false, fam);
      };
      if (o.star) { mk('rro', 0, (q, r) => { q.ro = r; }); mk('rri', 1, (q, r) => { q.ri = r; }); }
      else if (n === 4 && o.shape) for (let i = 0; i < 4; i++) mk('rad' + i, i, (q, r) => {
        if (inSelH(q, 'rad' + i)) { const b = q.rr ? q.rr.slice() : new Array(4).fill(q.crn || 0); b[i] = r; q.rr = b; } else { q.crn = r; delete q.rr; }
      }, 'rad');
      if (n === 4 && o.shape) out.slice(-4).forEach((g, i) => {
        g.val = (q) => (q.rr ? q.rr[i] : q.crn || 0);
        g.setv = (q, v) => { const b = q.rr ? q.rr.slice() : new Array(4).fill(q.crn || 0); b[i] = clampN(v, 0, 300); q.rr = b; };
      });
      if (!o.star && !(n === 4 && o.shape)) mk('rro', 0, (q, r) => { q.crn = r; });
    }
    // count handles
    if (t === 'polygon' && !o.shape) addCnt('cnt', [cx, by], 'sides', 3, 40);
    if (t === 'polygon' && o.shape === 'flower') addCnt('cnt', [cx, by], 'n', 3, 24);
    if (t === 'cloud') addCnt('cnt', [cx, by], 'bumps', 4, 24);
    if (t === 'wave') addCnt('cnt', [cx, by], 'per', 1, 30);
    if (t === 'spiral') addCnt('cnt', [cx, by], 'turns', 1, 30);
    if (t === 'cog') addCnt('cnt', [cx, by], 'teeth', 3, 80);
    if (t === 'scale') addCnt('cnt', [cx, by], 'segs', 1, 20);
    if (t === 'polar') { addCnt('cntr', [cx - 14 / z, by], 'rings', 1, 40); addCnt('cnts', [cx + 14 / z, by], 'spokes', 0, 72); }
    if (t === 'grid') { addCnt('cntc', [cx, by], 'cols', 1, 40); addCnt('cntr', [o.x + o.w + 22 / z, cy], 'rows', 1, 40, 20, '', 'y'); }
    if (t === 'table') {
      const E = O.colEdges(o);
      for (let c = 1; c < o.cols; c++) {
        add('col' + c, [o.x + E[c], o.y], (q, lx) => {
          const e = O.colEdges(q), minW = Math.max(12, q.w * 0.04);
          const lo = e[c - 1] + minW, hi = e[c + 1] - minW;
          e[c] = clampN(lx - q.x, lo, hi);
          q.cws = e.slice(1).map((v, i) => v - e[i]).map((v) => v / q.w);
        }, (q) => { const e = O.colEdges(q); return Math.round(e[c] - e[c - 1]) + ' | ' + Math.round(e[c + 1] - e[c]) + ' px'; }, false, 'col');
      }
    }
    // gradient direction (linear)
    if (o.gradient && o.gType !== 'radial' && o.fillOn && !['text', 'table', 'line', 'arrow', 'free', 'pen', 'image', 'emoji', 'badge', 'mouse', 'lens', 'qr'].includes(t)) {
      const a = ((o.gAngle || 0) * Math.PI) / 180, len = (Math.abs(o.w * Math.cos(a)) + Math.abs(o.h * Math.sin(a))) / 2 || 1;
      add('grad', [cx + Math.cos(a) * len * 0.8, cy + Math.sin(a) * len * 0.8], (q, lx, ly, wx, wy, e) => { q.gAngle = snapA(degOf(lx - (q.x + q.w / 2), ly - (q.y + q.h / 2)), e); }, (q) => Math.round(q.gAngle || 0) + '°');
    }
    // shadow offset: world-space point, because canvas shadows never rotate with the shape
    if (o.shadow) {
      const m = O.matrix(o), c = O.apply(m, cx, cy);
      let px = c[0] + (o.shDx || 0), py = c[1] + (o.shDy || 0);
      if (Math.hypot(px - c[0], py - c[1]) < 16 / z) { px = c[0] + 12 / z; py = c[1] + 12 / z; }
      add('shadow', [px, py], (q, lx, ly, wx, wy) => { const cc = O.apply(O.matrix(q), q.x + q.w / 2, q.y + q.h / 2); q.shDx = Math.round(clampN(wx - cc[0], -300, 300)); q.shDy = Math.round(clampN(wy - cc[1], -300, 300)); }, (q) => Math.round(q.shDx) + ', ' + Math.round(q.shDy), true);
    }
    if (t === 'arrow' && !o.dim && o.pts.length === 2) {
      const a = [o.x + o.pts[0][0], o.y + o.pts[0][1]], b = [o.x + o.pts[1][0], o.y + o.pts[1][1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, bd = o.bend || 0, bs = o.bsk || 0;
      const C = [(a[0] + b[0]) / 2 + nx * bd * len + ((b[0] - a[0]) / len) * bs * len, (a[1] + b[1]) / 2 + ny * bd * len + ((b[1] - a[1]) / len) * bs * len];
      // the handle sits a little beside the curve's middle so it never hides under the rotation centre
      const boff = 26 / z, bsg = 1;
      add('bend', [0.25 * a[0] + 0.5 * C[0] + 0.25 * b[0] + nx * boff * bsg, 0.25 * a[1] + 0.5 * C[1] + 0.25 * b[1] + ny * boff * bsg], (q, lx0, ly0, wx, wy, e) => {
        const A0 = [q.x + q.pts[0][0], q.y + q.pts[0][1]], B0 = [q.x + q.pts[1][0], q.y + q.pts[1][1]];
        const L0 = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) || 1;
        const lx = lx0 - (-(B0[1] - A0[1]) / L0) * boff * bsg, ly = ly0 - ((B0[0] - A0[0]) / L0) * boff * bsg;
        const A = [q.x + q.pts[0][0], q.y + q.pts[0][1]], B = [q.x + q.pts[1][0], q.y + q.pts[1][1]];
        const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, NX = -(B[1] - A[1]) / L, NY = (B[0] - A[0]) / L;
        const cm = [2 * lx - 0.5 * (A[0] + B[0]), 2 * ly - 0.5 * (A[1] + B[1])];
        const rx = cm[0] - (A[0] + B[0]) / 2, ry = cm[1] - (A[1] + B[1]) / 2;
        q.bend = Math.round(clampN((rx * NX + ry * NY) / L, -1.5, 1.5) * 100) / 100;
        q.bsk = Math.round(clampN((rx * NY - ry * NX) / L, -1.5, 1.5) * 100) / 100;
        if (e && e.shiftKey) q.bsk = 0;   // Shift: the handle moves straight across the line (no sideways shift)
      }, (q) => Math.round((q.bend || 0) * 100) + '% / ' + Math.round((q.bsk || 0) * 100) + '%');
    }
    if (t === 'polygon' && o.shape === 'plus') {
      const tvv = clampN((o.thv == null ? (o.th == null ? 34 : o.th) : o.thv) / 100, 0.1, 0.9), thh2 = clampN((o.thh == null ? (o.th == null ? 34 : o.th) : o.thh) / 100, 0.1, 0.9);
      add('thv', [cx + (o.w * tvv) / 2, o.y], (q, lx, ly, wx, wy, e) => { const v = Math.round(clampN((2 * (lx - (q.x + q.w / 2)) / q.w) * 100, 10, 90)); q.thv = v; if (!(e && e.ctrlKey)) q.thh = v; }, (q) => Math.round(q.thv == null ? (q.th == null ? 34 : q.th) : q.thv) + '%');
      add('thh', [o.x + o.w, cy + (o.h * thh2) / 2], (q, lx, ly, wx, wy, e) => { const v = Math.round(clampN((2 * (ly - (q.y + q.h / 2)) / q.h) * 100, 10, 90)); q.thh = v; if (!(e && e.ctrlKey)) q.thv = v; }, (q) => Math.round(q.thh == null ? (q.th == null ? 34 : q.th) : q.thh) + '%');
    }
    if (t === 'polygon' && o.shape === 'barrow') {
      const bw = clampN((o.bw == null ? 50 : o.bw) / 100, 0.1, 0.95), hl = clampN((o.hl == null ? 45 : o.hl) / 100, 0.1, 0.8), hw = clampN((o.hw == null ? 100 : o.hw) / 100, 0.2, 1);
      add('bw', [o.x + o.w * 0.12, cy - (o.h * bw) / 2], (q, lx, ly) => { q.bw = Math.round(clampN((2 * Math.abs(ly - (q.y + q.h / 2)) / q.h) * 100, 10, 95)); }, (q) => Math.round(q.bw) + '%');
      // the head corner moves freely: sideways = head length, up / down = head height
      add('hl', [o.x + o.w - o.w * hl, cy - (o.h * hw) / 2], (q, lx, ly) => {
        q.hl = Math.round(clampN(((q.x + q.w - lx) / q.w) * 100, 10, 80));
        q.hw = Math.round(clampN((2 * Math.abs(ly - (q.y + q.h / 2)) / q.h) * 100, 20, 100));
      }, (q) => Math.round(q.hl) + '% / ' + Math.round(q.hw == null ? 100 : q.hw) + '%');
    }
    if (t === 'polygon' && o.shape === 'crescent') {
      add('cut', [cx + (o.w / 2) * 0.1, cy], (q, lx) => { q.cut = Math.round(clampN(((lx - (q.x + q.w / 2)) / (q.w / 2)) * 100 + 40, 5, 95)); }, (q) => Math.round(q.cut) + '%');
    }
    if (t === 'polygon' && o.shape === 'flower') {
      const dep = clampN((o.dep == null ? 45 : o.dep) / 100, 0.05, 0.95);
      add('dep', [cx, o.y + (o.h / 2) * (1 - dep)], (q, lx, ly) => { q.dep = Math.round(clampN((1 - Math.abs(ly - (q.y + q.h / 2)) / (q.h / 2)) * 100, 5, 95)); }, (q) => Math.round(q.dep) + '%');
    }
    if (t === 'cloud') {
      const pf = clampN((o.pf == null ? 18 : o.pf) / 100, 0.05, 0.45);
      add('pf', [cx, o.y + ry * pf * 2], (q, lx, ly) => { q.pf = Math.round(clampN(((ly - q.y) / (q.h / 2) / 2) * 100, 5, 45)); }, (q) => Math.round(q.pf) + '%');
    }
    if (t === 'pbar') {
      const v = clampN(o.val == null ? 65 : o.val, 0, 100);
      add('val', [o.x + (o.w * v) / 100, cy], (q, lx) => { q.val = Math.round(clampN(((lx - q.x) / q.w) * 100, 0, 100)); }, (q) => Math.round(q.val) + '%');
    }
    if (t === 'spot') addCnt('amt', [cx, by], 'dim', 5, 100, 3, ' %');
    if (t === 'fx' && o.mode !== 'black') addCnt('amt', [cx, by], 'amt', 2, 80, 4);
    return out;
  }
  OE.hint = null;
  OE._hp = (o, z) => handlePoints(o, z);

  // ---------- geometry of handles ----------
  function handlePoints(o, z) {
    const m = O.matrix(o);
    const pts = {};
    HANDLES.forEach(([id, fx, fy, cur]) => {
      const [wx, wy] = O.apply(m, o.x + ((fx + 1) / 2) * o.w, o.y + ((fy + 1) / 2) * o.h);
      pts[id] = { x: wx, y: wy, fx, fy, cur };
    });
    const top = O.apply(m, o.x + o.w / 2, o.y);
    const ctr = O.apply(m, o.x + o.w / 2, o.y + o.h / 2);
    let dx = top[0] - ctr[0], dy = top[1] - ctr[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    pts.rot = { x: top[0] + (dx * 26) / z, y: top[1] + (dy * 26) / z, cur: ROT_CUR };
    const pv = O.pivot(o);
    const pw = O.apply(m, pv[0], pv[1]);
    pts.pivot = { x: pw[0], y: pw[1], cur: 'move' };
    // text box pointer arms: two base points on the outline and the tip of each
    if (o.type === 'text' && o.box && o.box !== 'none') [0, 1].forEach((i) => {
      const arm = (o.arms || [])[i];
      if (!arm) { const s = O.armSlot(o, i); const w = O.apply(m, s.p[0], s.p[1]); pts['arm' + i + 'd'] = { x: w[0], y: w[1], cur: 'crosshair', arm: true }; return; }
      const q = O.armPts(o, arm);
      [['a', q.a], ['b', q.b], ['t', q.t]].forEach(([k, p]) => { const w = O.apply(m, p[0], p[1]); pts['arm' + i + k] = { x: w[0], y: w[1], cur: 'crosshair', arm: true }; });
    });
    ghandles(o, z).forEach((g) => { const w = g.world ? g.pos : O.apply(m, g.pos[0], g.pos[1]); pts['g_' + g.id] = { x: w[0], y: w[1], cur: 'crosshair', lens: true, gh: g.id, fam: g.fam, cnt: !!g.cnt }; });
    if ((o.type === 'arrow' || o.type === 'line') && o.pts.length <= 3) o.pts.forEach((p, i) => { const w = O.apply(m, o.x + p[0], o.y + p[1]); pts['dp' + i] = { x: w[0], y: w[1], cur: 'crosshair', lens: true, dpi: i }; });
    if (o.type === 'pen' && o.anchors) {
      o.anchors.forEach((a, i) => { const w = O.apply(m, o.x + a.x, o.y + a.y); pts['pa' + i] = { x: w[0], y: w[1], cur: 'move', lens: true, pen: 'a', pi: i }; });
      const sa = OE.penSel && OE.penSel.id === o.id && OE.penSel.set.length <= 1 ? o.anchors[OE.penSel.i] : null;
      if (sa) {
        const si = OE.penSel.i, n = o.anchors.length;
        [['i', sa.i], ['o', sa.o]].forEach(([k, v]) => {
          const zero = Math.hypot(v[0], v[1]) < 0.01;
          if (zero) return; // a removed handle is brought back by a double-click on the point
          let dx = v[0], dy = v[1];
          if (zero) { // a removed handle waits as a small ring beside the point, drag it to bring it back
            const nb = k === 'o' ? o.anchors[si + 1] || (o.closed ? o.anchors[0] : null) : o.anchors[si - 1] || (o.closed ? o.anchors[n - 1] : null);
            const vx = nb ? nb.x - sa.x : (k === 'o' ? 1 : -1), vy = nb ? nb.y - sa.y : 0, l = Math.hypot(vx, vy) || 1;
            dx = (vx / l) * 16 / z; dy = (vy / l) * 16 / z;
          }
          const w = O.apply(m, o.x + sa.x + dx, o.y + sa.y + dy);
          pts['ph' + k] = { x: w[0], y: w[1], cur: 'crosshair', lens: true, pen: k, pi: OE.penSel.i, zero };
        });
      }
    }
    if (o.type === 'lens') { const w = O.apply(m, o.sx, o.sy); pts.lsrc = { x: w[0], y: w[1], cur: 'crosshair', lens: true }; }
    return pts;
  }

  function hitHandle(o, pt, z) {
    const hp = handlePoints(o, z);
    const tol = 9 / z;
    const order = Object.keys(hp).filter((k) => hp[k].arm || hp[k].lens).concat(['pivot', 'rot', 'nw', 'ne', 'se', 'sw', 'n', 's', 'e', 'w']);
    if (o.type === 'text' && !(o.box && o.box !== 'none')) order.splice(order.indexOf('n'), 1), order.splice(order.indexOf('s'), 1);
    for (const id of order) if (hp[id] && Math.hypot(pt.x - hp[id].x, pt.y - hp[id].y) <= tol) return { id, p: hp[id] };
    return null;
  }

  // ---------- cursors ----------
  const svgCursor = (body, hot = 12) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hot} ${hot}, crosshair`;
  };
  const dual = (d) => `<g stroke="#fff" stroke-width="4">${d}</g><g stroke="#111" stroke-width="1.8">${d}</g>`;
  const ROT_CUR = svgCursor(dual('<path d="M18.5 8.5A7.5 7.5 0 1 0 19.5 14"/><path d="M19.5 3.5v5.5h-5.5"/>'));
  const SKEW_H_CUR = svgCursor(dual('<path d="M3 9h16M15 5l4 4-4 4M21 15H5M9 11l-4 4 4 4"/>'));
  const SKEW_V_CUR = svgCursor(dual('<path d="M9 21V5M5 9l4-4 4 4M15 3v16M11 15l4 4 4-4"/>'));

  // ---------- group (several selected objects) ----------
  function groupBox() {
    const sel = OE.selected();
    const bs = sel.map(O.aabb);
    const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
    return { x: x0, y: y0, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 };
  }
  function groupHandles(z) {
    const b = groupBox();
    const pts = {};
    HANDLES.forEach(([id, fx, fy, cur]) => { pts[id] = { x: b.x + ((fx + 1) / 2) * b.w, y: b.y + ((fy + 1) / 2) * b.h, fx, fy, cur }; });
    pts.rot = { x: b.x + b.w / 2, y: b.y - 26 / z, cur: ROT_CUR };
    return { b, pts };
  }
  function hitGroupHandle(pt, z) {
    const { pts } = groupHandles(z);
    for (const id of ['rot', 'nw', 'ne', 'se', 'sw', 'n', 's', 'e', 'w']) if (Math.hypot(pt.x - pts[id].x, pt.y - pts[id].y) <= 9 / z) return { id, p: pts[id] };
    return null;
  }
  const centerOf = (o) => O.apply(O.matrix(o), o.x + o.w / 2, o.y + o.h / 2);
  const setCenter = (o, wx, wy) => { const c = centerOf(o); o.tx = (o.tx || 0) + wx - c[0]; o.ty = (o.ty || 0) + wy - c[1]; };

  // new box for a resize drag: Shift keeps the proportions, Ctrl moves opposite sides / corners together
  function calcBox(b, fx, fy, p, e, always) {
    const sym = !!(e && (e.ctrlKey || e.metaKey)), keep = !!(e && e.shiftKey) || !!always;
    const mx = b.x + b.w / 2, my = b.y + b.h / 2;
    let x0 = b.x, x1 = b.x + b.w, y0 = b.y, y1 = b.y + b.h;
    if (fx !== 0) { if (sym) { const hf = Math.abs(p.x - mx); x0 = mx - hf; x1 = mx + hf; } else if (fx === -1) x0 = p.x; else x1 = p.x; }
    if (fy !== 0) { if (sym) { const hf = Math.abs(p.y - my); y0 = my - hf; y1 = my + hf; } else if (fy === -1) y0 = p.y; else y1 = p.y; }
    let nw = x1 - x0, nh = y1 - y0;
    if (keep && b.w > 0 && b.h > 0) {
      if (fx !== 0 && fy !== 0) {
        const k = Math.max(Math.abs(nw) / b.w, Math.abs(nh) / b.h);
        nw = Math.sign(nw || 1) * b.w * k; nh = Math.sign(nh || 1) * b.h * k;
        if (sym) { x0 = mx - nw / 2; x1 = mx + nw / 2; y0 = my - nh / 2; y1 = my + nh / 2; }
        else { if (fx === -1) x0 = x1 - nw; else x1 = x0 + nw; if (fy === -1) y0 = y1 - nh; else y1 = y0 + nh; }
      } else if (fy === 0) { nh = (b.h * Math.abs(nw)) / b.w; y0 = my - nh / 2; y1 = my + nh / 2; }
      else { nw = (b.w * Math.abs(nh)) / b.h; x0 = mx - nw / 2; x1 = mx + nw / 2; }
    }
    if (Math.abs(x1 - x0) < 4) { if (sym || fx === 0) { x0 = mx - 2; x1 = mx + 2; } else if (fx === -1) x0 = x1 - 4; else x1 = x0 + 4; }
    if (Math.abs(y1 - y0) < 4) { if (sym || fy === 0) { y0 = my - 2; y1 = my + 2; } else if (fy === -1) y0 = y1 - 4; else y1 = y0 + 4; }
    return { x0, x1, y0, y1, sym };
  }

  // ---------- picture inside a frame: direct control of the picture alone (double click on it) ----------
  // Single click selects picture + frame as one body; a double click lets the mouse move / zoom / turn / tilt only the picture inside the frame.
  OE.imgEdit = null;
  const fLocal = (G, wx, wy) => O.apply(O.invert(O.matrix(G.F)), wx, wy);
  const fWorld = (G, lx, ly) => O.apply(O.matrix(G.F), lx, ly);
  const cToF = (G, u, v) => [G.m[0] * u + G.m[2] * v + G.cx, G.m[1] * u + G.m[3] * v + G.cy];
  const imgInfo = () => {
    const d = doc();
    if (!d || !OE.imgEdit) return null;
    const o = d.objects.find((q) => q.id === OE.imgEdit);
    if (!o || d.sel.length !== 1 || d.sel[0] !== o.id) return null;
    const G = O.frameContent(o);
    return G ? { o, G, d } : null;
  };
  // the picture's content is handled like an ordinary shape (G.V) living in the frame's own space: pointer positions are
  // converted into that space and the normal resize / turn / tilt code does the work, then the result is written back to the picture
  const imgHandles = (I, z) => {
    const hp = handlePoints(I.G.V, z), out = {};
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'rot'].forEach((id) => { const [wx, wy] = fWorld(I.G, hp[id].x, hp[id].y); out[id] = { x: wx, y: wy, cur: hp[id].cur }; });
    return out;
  };
  OE._ih = () => { const I = imgInfo(); return I && imgHandles(I, I.d.zoom); };
  const IMG_IDS = ['rot', 'nw', 'ne', 'se', 'sw', 'n', 's', 'e', 'w'];
  const imgHit = (I, pt) => { const z = I.d.zoom, hp = imgHandles(I, z); return IMG_IDS.find((id) => Math.hypot(pt.x - hp[id].x, pt.y - hp[id].y) < 9 / z) || null; };
  const imgHover = (I, pt, e, opts) => {
    const id = imgHit(I, pt);
    if (id) {
      if (id === 'rot') return ROT_CUR;
      if (e && e.altKey && ['n', 's', 'e', 'w'].includes(id)) return id === 'n' || id === 's' ? SKEW_H_CUR : SKEW_V_CUR;
      return imgHandles(I, I.d.zoom)[id].cur;
    }
    return !(opts && opts.onlyHandles) && O.hit(I.G.F, pt.x, pt.y, I.d.zoom) ? 'move' : undefined;
  };
  OE.imgDown = (pt, e, opts) => {
    const I = imgInfo();
    if (!I) return false;
    const { o, G, d } = I, hid = imgHit(I, pt), inside = O.hit(G.F, pt.x, pt.y, d.zoom);
    if (!hid && !inside) { OE.imgEdit = null; PV.tools.renderPanel(); PV.viewer.requestRender(); return false; }   // click outside: leave the mode, normal selection goes on
    if (!hid && opts && opts.onlyHandles) return false;
    const pl = fLocal(G, pt.x, pt.y), o0 = O.clone(G.V), m0 = O.matrix(o0);
    const base = { kind: 'imgedit', id: o.id, o0, m0, start: pl, fsx0: o.fsx == null ? 100 : o.fsx, fsy0: o.fsy == null ? 100 : o.fsy, fox0: o.fox || 0, foy0: o.foy || 0 };
    if (!hid) OE.drag = Object.assign(base, { sub: 'move' });
    else if (hid === 'rot') OE.drag = Object.assign(base, { sub: 'rotate', pv: [G.cx, G.cy], a0: Math.atan2(pl[1] - G.cy, pl[0] - G.cx) });
    else { const hd = HANDLES.find((x) => x[0] === hid); OE.drag = Object.assign(base, { sub: e && e.altKey && ['n', 's', 'e', 'w'].includes(hid) ? 'skew' : 'resize', fx: hd[1], fy: hd[2] }); }
    return true;
  };
  OE.imgMove = (pt, e) => {
    const dr = OE.drag, d = doc(), o = d.objects.find((q) => q.id === dr.id), G = o && O.frameContent(o);
    if (!G) return;
    const pl = fLocal(G, pt.x, pt.y), F = G.F, p1 = { x: pl[0], y: pl[1] }, o0 = dr.o0, V = O.clone(o0);
    if (dr.sub === 'move') {
      let dx = pl[0] - dr.start[0], dy = pl[1] - dr.start[1];
      if (e && e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
      o.fox = Math.round((dr.fox0 + (dx / F.w) * 100) * 10) / 10; o.foy = Math.round((dr.foy0 + (dy / F.h) * 100) * 10) / 10;
      dr.moved = true; PV.viewer.requestRender(); return;
    }
    if (dr.sub === 'rotate') {
      let ang = U.deg(Math.atan2(pl[1] - dr.pv[1], pl[0] - dr.pv[0]) - dr.a0) + (o0.rot || 0);
      if (e && e.shiftKey) ang = Math.round(ang / 15) * 15;
      V.rot = Math.round(ang * 10) / 10;
    } else if (dr.sub === 'skew') {
      const [lx, ly] = O.apply(O.invert(dr.m0), pl[0], pl[1]), [sx, sy] = O.apply(O.invert(dr.m0), dr.start[0], dr.start[1]);
      const c = [o0.x + o0.w / 2, o0.y + o0.h / 2];
      if (dr.fy !== 0) V.skx = U.clamp((o0.skx || 0) + U.deg(Math.atan((lx - sx) / Math.max(10, Math.abs(sy - c[1])))) * Math.sign(dr.fy), -75, 75);
      else V.sky = U.clamp((o0.sky || 0) + U.deg(Math.atan((ly - sy) / Math.max(10, Math.abs(sx - c[0])))) * Math.sign(dr.fx), -75, 75);
      if (e && (e.ctrlKey || e.metaKey)) {
        const opp = dr.fy !== 0 ? [c[0], c[1] - dr.fy * o0.h / 2] : [c[0] - dr.fx * o0.w / 2, c[1]];
        const w0 = O.apply(dr.m0, opp[0], opp[1]), w1 = O.apply(O.matrix(V), opp[0], opp[1]);
        V.tx = (V.tx || 0) + w0[0] - w1[0]; V.ty = (V.ty || 0) + w0[1] - w1[1];
      }
    } else resizeTo(V, dr, p1, e);
    // write the shape's new place back to the picture
    o.fsx = Math.max(5, dr.fsx0 * (V.w / (o0.w || 1))); o.fsy = Math.max(5, dr.fsy0 * (V.h / (o0.h || 1)));
    o.fsx = Math.round(o.fsx * 10) / 10; o.fsy = Math.round(o.fsy * 10) / 10;
    o.fox = Math.round((((V.x + V.w / 2 + (V.tx || 0)) - (F.x + F.w / 2)) / F.w) * 1000) / 10;
    o.foy = Math.round((((V.y + V.h / 2 + (V.ty || 0)) - (F.y + F.h / 2)) / F.h) * 1000) / 10;
    o.frot = V.rot || 0; o.fskx = V.skx || 0; o.fsky = V.sky || 0; o.fflx = !!V.flx; o.ffly = !!V.fly;
    dr.moved = true;
    PV.viewer.requestRender();
  };
  OE.imgWheel = (e, pt) => {
    const I = imgInfo();
    if (!I || !O.hit(I.G.F, pt.x, pt.y, I.d.zoom)) return false;
    const { o, G, d } = I, F = G.F, z0 = o.fz || 100, z1 = Math.max(10, Math.min(1000, z0 * Math.exp(-e.deltaY * 0.0015))), r = z1 / z0;
    const pl = fLocal(G, pt.x, pt.y);
    o.fox = Math.round(((pl[0] + (G.cx - pl[0]) * r - (F.x + F.w / 2)) / F.w) * 1000) / 10;
    o.foy = Math.round(((pl[1] + (G.cy - pl[1]) * r - (F.y + F.h / 2)) / F.h) * 1000) / 10;
    o.fz = Math.round(z1 * 10) / 10;
    PV.viewer.requestRender();
    clearTimeout(OE._wt);
    OE._wt = setTimeout(() => { d.commit('frame'); lastKey = ''; PV.bus.emit('selchanged'); PV.bus.emit('objupdated'); }, 350);
    return true;
  };
  OE.imgOverlay = (ctx, I, z) => {
    const { o, G } = I, px = 1 / z, F = G.F, hp = imgHandles(I, z), hw = G.bw / 2, hh = G.bh / 2;
    // the whole picture, faint, also outside the frame (what lies inside is already drawn normally)
    const cs = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => cToF(G, u, v));
    const bx = Math.min(...cs.map((p) => p[0])), by = Math.min(...cs.map((p) => p[1])), bwd = Math.max(...cs.map((p) => p[0])) - bx, bht = Math.max(...cs.map((p) => p[1])) - by;
    if (bwd > 1 && bht > 1) {
      const sc = Math.min(1, 1600 / Math.max(bwd, bht)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(bwd * sc)); cv.height = Math.max(1, Math.ceil(bht * sc));
      const c = cv.getContext('2d');
      c.scale(sc, sc); c.translate(-bx, -by);
      c.save(); c.transform(...G.m); c.drawImage(o.img, -hw, -hh, G.bw, G.bh); c.restore();
      c.globalCompositeOperation = 'destination-out';
      O.renderOne(c, Object.assign({}, F, { fill: '#000000', fillOn: true, strokeOn: false, gradient: false, shadow: false, opacity: 1, blur: 0, pat: null, rot: 0, skx: 0, sky: 0, flx: false, fly: false, tx: 0, ty: 0, pivot: null }), 1);
      ctx.save(); ctx.transform(...O.matrix(F)); ctx.globalAlpha = 0.45; ctx.drawImage(cv, bx, by, bwd, bht); ctx.restore();
    }
    ctx.save();
    ctx.lineWidth = 1.5 * px; ctx.strokeStyle = '#ff7a1a';
    ['nw', 'ne', 'se', 'sw'].forEach((id, i) => { const p = hp[id]; i ? ctx.lineTo(p.x, p.y) : (ctx.beginPath(), ctx.moveTo(p.x, p.y)); });
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hp.n.x, hp.n.y); ctx.lineTo(hp.rot.x, hp.rot.y); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    const sq = 8 * px;
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((id) => { ctx.beginPath(); ctx.rect(hp[id].x - sq / 2, hp[id].y - sq / 2, sq, sq); ctx.fill(); ctx.stroke(); });
    ctx.beginPath(); ctx.arc(hp.rot.x, hp.rot.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && OE.imgEdit) { OE.imgEdit = null; e.stopPropagation(); PV.viewer.requestRender(); if (PV.tools.renderPanel) PV.tools.renderPanel(); }
  }, true);

  OE.hover = (pt, e, opts) => {
    const d = doc();
    { const I = imgInfo(); if (I) { const c = imgHover(I, pt, e, opts); if (c !== undefined) return c; } }
    // over a selected object (and no handle) the pointer becomes the move cursor (not while a drawing tool is active: opts.onlyHandles)
    const overSel = () => !(opts && opts.onlyHandles) && OE.selected().some((q) => O.hit(q, pt.x, pt.y, d.zoom));
    if (OE.selected().length > 1) {
      const hh = hitGroupHandle(pt, d.zoom);
      if (!hh) return overSel() ? 'move' : null;
      if (e && e.altKey && ['n', 's', 'e', 'w'].includes(hh.id)) return hh.id === 'n' || hh.id === 's' ? SKEW_H_CUR : SKEW_V_CUR;
      return hh.p.cur;
    }
    const o = OE.single();
    if (!o) return null;
    const hh = hitHandle(o, pt, d.zoom);
    if (!hh) return overSel() ? 'move' : null;
    if (hh.id === 'rot') return ROT_CUR;
    if (e && e.altKey && ['n', 's', 'e', 'w'].includes(hh.id)) return hh.id === 'n' || hh.id === 's' ? SKEW_H_CUR : SKEW_V_CUR;
    return hh.p.cur;
  };

  // arrow keys move the selected objects by 1 px (Shift: 10 px); returns true when it handled the key
  OE.nudgeKey = (e) => {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const d = doc();
    if (!k || !d || !OE.selected().length || e.ctrlKey || e.altKey) return false;
    const st = e.shiftKey ? 10 : 1;
    OE.selected().forEach((o) => { o.x += k[0] * st; o.y += k[1] * st; if (o.pivot) o.pivot = [o.pivot[0] + k[0] * st, o.pivot[1] + k[1] * st]; O.sync(o); });
    d.commit('move');
    PV.bus.emit('objupdated'); PV.viewer.requestRender();
    return true;
  };

  // double click: reset the pivot, or jump to the tool that owns the object under the cursor
  OE.detachCopy = (o, key) => {
    const d = doc();
    const q = O.patInstances(o, d.w, d.h).list.find((z) => z.key === key);
    if (!q) return;
    const c = O.patBreakOne(o, q, d.w, d.h);
    d.objects.splice(d.objects.indexOf(o) + 1, 0, c);
    o.pat.ov = o.pat.ov || {};
    o.pat.ov[key] = Object.assign(o.pat.ov[key] || {}, { hide: true });
    d.commit('pattern detach');
    OE.setSel([c.id]);
    PV.viewer.requestRender();
  };
  // double click on a point of the selected pen path: sharp <-> smooth; on the line: add a point there
  OE.penDbl = (pt) => {
    const d = doc(), one = OE.single();
    if (!d || !one || one.type !== 'pen') return false;
    const hh = hitHandle(one, pt, d.zoom);
    if (hh && (hh.p.pen === 'i' || hh.p.pen === 'o')) { one.anchors[hh.p.pi][hh.p.pen] = [0, 0]; OE.penSel = { id: one.id, i: hh.p.pi, set: [hh.p.pi] }; }
    else if (hh && hh.p.pen === 'a') {
      const set = OE.penSel && OE.penSel.id === one.id && OE.penSel.set.includes(hh.p.pi) ? OE.penSel.set : [hh.p.pi];
      set.forEach((ix) => O.penToggle(one, ix)); OE.penSel = { id: one.id, i: hh.p.pi, set: set.slice() };
    }
    else if (!hh && O.hit(one, pt.x, pt.y, d.zoom)) {
      const [lx, ly] = O.apply(O.invert(O.matrix(one)), pt.x, pt.y);
      const i = O.penInsert(one, lx, ly);
      if (i < 0) return false;
      OE.penSel = { id: one.id, i, set: [i] };
    } else return false;
    O.fitBox(one); O.sync(one);
    d.commit('pen point');
    PV.bus.emit('objupdated');
    PV.viewer.requestRender();
    return true;
  };
  // Delete removes the selected point of a pen path (the path keeps at least two)
  OE.penDelete = () => {
    const d = doc(), one = OE.single();
    if (!d || !one || one.type !== 'pen' || !OE.penSel || OE.penSel.id !== one.id) return false;
    const gone = OE.penSel.set.slice().sort((a, b) => b - a);
    if (one.anchors.length - gone.length < 2) return false;
    gone.forEach((ix) => one.anchors.splice(ix, 1));
    OE.penSel = null;
    O.fitBox(one); O.sync(one);
    d.commit('pen point');
    PV.bus.emit('objupdated');
    PV.viewer.requestRender();
    return true;
  };
  // double click on a handle (any tool): bend handle -> straight line, pivot -> back to the centre
  OE.handleDbl = (pt) => {
    const d = doc(), one = OE.single();
    if (!one) return false;
    const hh = hitHandle(one, pt, d.zoom);
    if (hh && hh.p && hh.p.gh === 'bend' && one.type === 'arrow') { one.bend = 0; one.bsk = 0; O.sync(one); d.commit('straight'); PV.viewer.requestRender(); return true; }
    if (hh && hh.id === 'pivot') { one.pivot = null; O.sync(one); d.commit('pivot'); PV.viewer.requestRender(); return true; }
    return false;
  };
  OE.dblClick = (pt) => {
    const d = doc();
    const z = d.zoom;
    const one = OE.single();
    if (one && one.type === 'pen' && OE.penDbl(pt)) return true;
    if (one) {
      const hh = hitHandle(one, pt, z);
      if (hh && hh.p && hh.p.gh === 'bend' && one.type === 'arrow') { one.bend = 0; one.bsk = 0; O.sync(one); d.commit('straight'); PV.viewer.requestRender(); return true; }
      if (hh && hh.id === 'pivot') { one.pivot = null; O.sync(one); d.commit('pivot'); PV.viewer.requestRender(); return true; }
    }
    for (let i = d.objects.length - 1; i >= 0; i--) {
      const o = d.objects[i];
      if (o.pat && !O.hit(o, pt.x, pt.y, z)) {
        // double click on a copy of a pattern: it leaves the pattern and becomes an ordinary object with the usual handles
        const key = O.hitCopy(o, pt.x, pt.y, z);
        if (key) { OE.detachCopy(o, key); return true; }
      }
      if (!O.hit(o, pt.x, pt.y, z)) continue;
      OE.setSel([o.id]);
      if (o.type === 'image' && O.frameOf(o)) { if (OE.imgEdit !== o.id) PV.ui.toast(t('img_edit_hint')); OE.imgEdit = o.id; }
      const want = o.type === 'text' || o.type === 'table' ? 'text' : o.type === 'image' ? 'image' : 'draw';
      // Text / Image / Shape are sections of the Draw tool
      const dt = PV.tools.registry.draw;
      if (PV.state.tool !== 'draw' || dt.section !== want) {
        dt.openSection(want, PV.state.tool === 'draw');
        if (PV.state.tool !== 'draw') PV.tools.select('draw'); else PV.tools.renderPanel();
      }
      PV.bus.emit('objdblclick', o, pt);
      return true;
    }
    return false;
  };

  // ---------- pointer ----------
  // opts.onlyHandles: do not select/move objects, only react to handles of the current selection
  OE.pointerDown = (pt, e, opts = {}) => {
    const d = doc();
    if (OE.imgDown(pt, e, opts)) return true;
    const z = d.zoom;
    const one = OE.single();
    if (one) {
      const hh = hitHandle(one, pt, z);
      if (hh) {
        if (one.w0 == null) { one.w0 = one.w; one.h0 = one.h; }
        const o0 = O.clone(one);
        const m0 = O.matrix(o0);
        if (hh.p.pen === 'a') {
          const cur = OE.penSel && OE.penSel.id === one.id ? OE.penSel.set.slice() : [];
          if (e && e.shiftKey) { const k = cur.indexOf(hh.p.pi); if (k >= 0) cur.splice(k, 1); else cur.push(hh.p.pi); OE.penSel = { id: one.id, i: hh.p.pi, set: cur }; OE.drag = null; PV.viewer.requestRender(); return true; }
          const multi = cur.length > 1 && cur.includes(hh.p.pi);
          if (!multi) OE.penSel = { id: one.id, i: hh.p.pi, set: [hh.p.pi] };
          const [l0x, l0y] = O.apply(O.invert(m0), pt.x, pt.y);
          OE.drag = { kind: 'penpt', id: one.id, m0, i: hh.p.pi, h: 'a', multi: multi ? cur : null, prev: [l0x, l0y] };
          PV.viewer.requestRender();
        } else if (hh.p.pen) { OE.penSel = { id: one.id, i: hh.p.pi, set: [hh.p.pi] }; OE.drag = { kind: 'penh', id: one.id, m0, i: hh.p.pi, h: hh.p.pen }; PV.viewer.requestRender(); }
        else if (hh.p.gh) {
          const hid = hh.p.gh, cur = OE.hsel && OE.hsel.id === one.id ? OE.hsel.ids.slice() : [];
          if (e && e.shiftKey && hh.p.fam) {
            const famOf = (id) => (handlePoints(one, z)['g_' + id] || {}).fam;
            const keep = cur.filter((id) => famOf(id) === hh.p.fam), k = keep.indexOf(hid);
            if (k >= 0) keep.splice(k, 1); else keep.push(hid);
            OE.hsel = keep.length ? { id: one.id, ids: keep } : null; OE.drag = null; PV.viewer.requestRender(); return true;
          }
          if (cur.includes(hid)) { const hp0 = handlePoints(one, z); OE.drag = { kind: 'gh', id: one.id, m0, hid, multi: cur, start: pt, hp0: Object.fromEntries(cur.map((id) => [id, [hp0['g_' + id].x, hp0['g_' + id].y]])) }; }
          if (OE.drag && OE.drag.multi) { const gs = ghandles(one, z); OE.drag.v0s = Object.fromEntries(cur.map((id) => { const g = gs.find((x) => x.id === id); return [id, g && g.val ? g.val(one) : null]; })); }
          else {
            OE.hsel = null; OE.drag = { kind: 'gh', id: one.id, m0, hid };
            const g0 = ghandles(one, z).find((x) => x.id === hid);
            if (g0 && g0.cnt) Object.assign(OE.drag, { v0: one[g0.cnt.key], sx: pt.x, sy: pt.y });
          }
        }
        else if (hh.p.dpi != null) OE.drag = { kind: 'dimpt', id: one.id, m0, i: hh.p.dpi };
        else if (hh.p.lens) OE.drag = { kind: 'lenssrc', id: one.id, m0 };
        else if (hh.p.arm) OE.drag = { kind: 'arm', id: one.id, m0, arm: +hh.id.slice(3, -1), k: hh.id.slice(-1) };
        else if (hh.id === 'pivot') OE.drag = { kind: 'pivot', o0, start: pt, p0w: O.apply(m0, ...O.pivot(o0)) };
        else if (hh.id === 'rot') {
          const pv = O.apply(m0, ...O.pivot(o0));
          OE.drag = { kind: 'rotate', o0, pv, a0: Math.atan2(pt.y - pv[1], pt.x - pv[0]) };
        } else {
          const hd = HANDLES.find((x) => x[0] === hh.id);
          OE.drag = { kind: e.altKey && ['n', 's', 'e', 'w'].includes(hh.id) ? 'skew' : 'resize', o0, m0, fx: hd[1], fy: hd[2], start: pt };
        }
        return true;
      }
    }
    if (OE.selected().length > 1) {
      const hh = hitGroupHandle(pt, z);
      if (hh) {
        const snaps = OE.selected().map((x) => O.clone(x));
        const box0 = groupBox();
        const c = [box0.x + box0.w / 2, box0.y + box0.h / 2];
        if (hh.id === 'rot') OE.drag = { kind: 'grotate', snaps, c, a0: Math.atan2(pt.y - c[1], pt.x - c[0]) };
        else OE.drag = { kind: e.altKey && ['n', 's', 'e', 'w'].includes(hh.id) ? 'gskew' : 'gresize', snaps, box0, fx: hh.p.fx, fy: hh.p.fy, start: pt };
        return true;
      }
    }
    if (opts.onlyHandles) return false;
    for (let i = d.objects.length - 1; i >= 0; i--) {
      const o = d.objects[i];
      // a click on a copy of a pattern counts as a click on the original
      if (O.hit(o, pt.x, pt.y, z) || (o.pat && O.hitCopy(o, pt.x, pt.y, z))) {
        let ids = d.sel.slice();
        if (e.shiftKey) ids = ids.includes(o.id) ? ids.filter((x) => x !== o.id) : ids.concat(o.id);
        else if (!ids.includes(o.id)) ids = [o.id];
        OE.setSel(ids);
        let copies = null;
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey) { // Ctrl + drag: duplicate and drag the copy
          copies = OE.selected().map((x) => { const c = O.clone(x); c.id = U.uid(); return c; });
          copies.forEach((c) => d.objects.push(c));
          OE.setSel(copies.map((c) => c.id));
        }
        OE.drag = { kind: 'move', start: pt, snaps: OE.selected().map((x) => O.clone(x)), moved: false, copies };
        return true;
      }
    }
    if (!e.shiftKey) OE.setSel([]);
    if (opts.noMarquee) return false;
    OE.drag = { kind: 'marquee', start: pt, cur: pt, add: e.shiftKey, base: d.sel.slice() };
    return true;
  };

  OE.pointerMove = (pt, e) => {
    const dr = OE.drag;
    if (!dr) return;
    const d = doc();
    if (dr.kind === 'imgedit') { OE.imgMove(pt, e); return; }
    if (dr.kind === 'move') {
      let dx = pt.x - dr.start.x, dy = pt.y - dr.start.y;
      if (e && e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; } // Shift: straight horizontal / vertical move
      if (!dr.moved && Math.hypot(dx, dy) * d.zoom < 3) return;
      dr.moved = true;
      dr.snaps.forEach((s) => {
        const o = d.objects.find((q) => q.id === s.id);
        if (!o) return;
        o.x = s.x + dx; o.y = s.y + dy;
        if (s.pivot) o.pivot = [s.pivot[0] + dx, s.pivot[1] + dy];
      });
    } else if (dr.kind === 'penpt' || dr.kind === 'penh') {
      const o = d.objects.find((q) => q.id === dr.id);
      if (!o) return;
      const a = o.anchors[dr.i];
      const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
      if (dr.kind === 'penpt' && dr.multi) { const dx = lx - dr.prev[0], dy = ly - dr.prev[1]; dr.prev = [lx, ly]; dr.multi.forEach((ix) => { const q2 = o.anchors[ix]; if (q2) { q2.x += dx; q2.y += dy; } }); }
      else if (dr.kind === 'penpt') { a.x = lx - o.x; a.y = ly - o.y; }
      else {
        const v = [lx - o.x - a.x, ly - o.y - a.y], other = dr.h === 'o' ? 'i' : 'o';
        a[dr.h] = v;
        const lo = Math.hypot(a[other][0], a[other][1]), lv = Math.hypot(v[0], v[1]);
        if (!(e && e.altKey) && lo > 0.01 && lv > 0.01) a[other] = [-v[0] / lv * lo, -v[1] / lv * lo];
        OE.hint = { x: pt.x, y: pt.y, text: Math.round(lv) + ' px' };
      }
      O.fitBox(o);
      O.sync(o);
      dr.m0 = O.matrix(o);
    } else if (dr.kind === 'gh') {
      const o = d.objects.find((q) => q.id === dr.id);
      if (!o) return;
      if (dr.multi && dr.v0s && dr.v0s[dr.hid] != null) {
        // handles that carry a value (corner radii): every selected one changes by the same amount
        const gs = ghandles(o, d.zoom), gp = gs.find((x) => x.id === dr.hid);
        const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
        gp.drag(o, lx, ly, pt.x, pt.y, e, d.zoom);
        const delta = gp.val(o) - dr.v0s[dr.hid];
        dr.multi.forEach((id) => { const g2 = gs.find((x) => x.id === id); if (g2 && g2.setv && id !== dr.hid) g2.setv(o, Math.round(dr.v0s[id] + delta)); });
        O.sync(o);
        OE.hint = { x: pt.x, y: pt.y, text: gp.text(o) };
        PV.viewer.requestRender();
        return;
      }
      if (dr.multi) {
        dr.multi.forEach((id) => {
          const g2 = ghandles(o, d.zoom).find((x) => x.id === id);
          if (!g2) return;
          const wx = dr.hp0[id][0] + pt.x - dr.start.x, wy = dr.hp0[id][1] + pt.y - dr.start.y;
          const [lx2, ly2] = O.apply(O.invert(dr.m0), wx, wy);
          g2.drag(o, lx2, ly2, wx, wy, e, d.zoom);
        });
        O.sync(o);
        const g1 = ghandles(o, d.zoom).find((x) => x.id === dr.hid);
        if (g1) OE.hint = { x: pt.x, y: pt.y, text: g1.text(o) };
        PV.viewer.requestRender();
        return;
      }
      const g = ghandles(o, d.zoom).find((x) => x.id === dr.hid);
      if (!g) return;
      if (g.cnt) {
        o[g.cnt.key] = clampN(Math.round(dr.v0) + Math.round((((g.cnt.axis === 'y' ? dr.sy - pt.y : pt.x - dr.sx)) * d.zoom) / (g.cnt.px || 20)), g.cnt.min, g.cnt.max);
        O.sync(o);
        OE.hint = { x: pt.x, y: pt.y, text: g.text(o) };
        PV.viewer.requestRender();
        return;
      }
      const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
      g.drag(o, lx, ly, pt.x, pt.y, e, d.zoom);
      O.sync(o);
      OE.hint = { x: pt.x, y: pt.y, text: g.text(o) };
    } else if (dr.kind === 'dimpt') {
      const o = d.objects.find((q) => q.id === dr.id);
      if (!o) return;
      const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
      let nx = lx - o.x, ny = ly - o.y;
      if (o.pts.length === 2) {
        const other = o.pts[1 - dr.i];
        if (o.mode === 'h') ny = other[1]; else if (o.mode === 'v') nx = other[0];
        else if (e && e.shiftKey) { const dx = nx - other[0], dy = ny - other[1], ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), len = Math.hypot(dx, dy); nx = other[0] + Math.cos(ang) * len; ny = other[1] + Math.sin(ang) * len; }
      }
      o.pts[dr.i] = [nx, ny];
      O.fitBox(o);
      dr.m0 = O.matrix(o);
      if (o.pts.length === 2) {
        const dx = o.pts[1][0] - o.pts[0][0], dy = o.pts[1][1] - o.pts[0][1];
        let ang = (Math.atan2(-dy, dx) * 180) / Math.PI; if (ang < 0) ang += 360;
        OE.hint = { x: pt.x, y: pt.y, text: Math.round(Math.hypot(dx, dy)) + ' px / ' + Math.round(ang) + '°' };
      }
    } else if (dr.kind === 'lenssrc') {
      const o = d.objects.find((q) => q.id === dr.id);
      if (!o) return;
      const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
      o.sx = lx; o.sy = ly;
    } else if (dr.kind === 'arm') {
      const o = d.objects.find((q) => q.id === dr.id);
      if (!o) return;
      o.arms = o.arms || [null, null];
      const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
      const arm = o.arms[dr.arm];
      if (dr.k === 'd' || dr.k === 't') {
        // dragging the dormant dot (or an arm's tip) outwards makes / moves the arm; dragging the tip back inside removes the arm again
        const m = 12 / d.zoom;
        if (!arm) {
          if (!O.insideBox(o, lx, ly, m)) {
            const s = O.armSlot(o, dr.arm), half = Math.min(0.08, 28 / Math.max(o.w, o.h, 1));
            const horiz = Math.abs(s.f[1] - 0.5) > 0.4;      // base on the top / bottom side: the two base points differ in x
            const a = horiz ? [s.f[0] - half, s.f[1]] : [s.f[0], s.f[1] - half], b = horiz ? [s.f[0] + half, s.f[1]] : [s.f[0], s.f[1] + half];
            const sa = O.boxSnap(o, a[0], a[1]), sb = O.boxSnap(o, b[0], b[1]);
            o.arms[dr.arm] = { a: [sa[0], sa[1]], b: [sb[0], sb[1]], t: [lx - o.x, ly - o.y] };
            dr.k = 't';
          }
        } else if (O.insideBox(o, lx, ly, 0)) { o.arms[dr.arm] = null; dr.k = 'd'; }
        else arm.t = [lx - o.x, ly - o.y];
      } else if (arm) { const s = O.boxSnap(o, (lx - o.x) / (o.w || 1), (ly - o.y) / (o.h || 1)); arm[dr.k] = [s[0], s[1]]; }
    } else if (dr.kind === 'marquee') {
      dr.cur = pt;
    } else if (dr.kind === 'grotate') {
      let da = Math.atan2(pt.y - dr.c[1], pt.x - dr.c[0]) - dr.a0;
      if (e.shiftKey) da = U.rad(Math.round(U.deg(da) / 15) * 15);
      const cs = Math.cos(da), sn = Math.sin(da);
      dr.snaps.forEach((sn0) => {
        const o = d.objects.find((q) => q.id === sn0.id);
        if (!o) return;
        Object.assign(o, O.clone(sn0));
        const wc = centerOf(sn0), vx = wc[0] - dr.c[0], vy = wc[1] - dr.c[1];
        o.rot = Math.round((U.deg(U.rad(sn0.rot || 0) + da)) * 10) / 10;
        O.sync(o);
        setCenter(o, dr.c[0] + vx * cs - vy * sn, dr.c[1] + vx * sn + vy * cs);
      });
    } else if (dr.kind === 'gresize') {
      const b = dr.box0;
      const nb = calcBox(b, dr.fx, dr.fy, pt, e, false);
      const nx = Math.min(nb.x0, nb.x1), ny = Math.min(nb.y0, nb.y1), fw = Math.abs(nb.x1 - nb.x0), fh = Math.abs(nb.y1 - nb.y0);
      const sx = fw / (b.w || 1), sy = fh / (b.h || 1);
      dr.snaps.forEach((sn0) => {
        const o = d.objects.find((q) => q.id === sn0.id);
        if (!o) return;
        Object.assign(o, O.clone(sn0));
        const wc = centerOf(sn0);
        const r = U.rad(sn0.rot || 0), cr = Math.cos(r), sr = Math.sin(r);
        const kw = Math.hypot(sx * cr, sy * sr), kh = Math.hypot(sx * sr, sy * cr);
        const lcx = sn0.x + sn0.w / 2, lcy = sn0.y + sn0.h / 2;
        O.scaleGeom(o, kw, kh);
        o.w = sn0.w * kw; o.h = sn0.h * kh;
        o.x = lcx - o.w / 2; o.y = lcy - o.h / 2;
        if (o.type === 'text') o.size = sn0.size * Math.sqrt(kw * kh);
        o.pivot = null;
        O.sync(o);
        setCenter(o, nx + (wc[0] - b.x) * sx, ny + (wc[1] - b.y) * sy);
        keepPivot(o, sn0, O.matrix(sn0));
      });
    } else if (dr.kind === 'gskew') {
      const b = dr.box0, ctrl = e.ctrlKey || e.metaKey;
      const horiz = dr.fy !== 0;
      const gc = [b.x + b.w / 2, b.y + b.h / 2];
      const anchor = ctrl ? [dr.fx === 0 ? gc[0] : dr.fx === 1 ? b.x : b.x + b.w, dr.fy === 0 ? gc[1] : dr.fy === 1 ? b.y : b.y + b.h] : gc;
      const dAng = horiz
        ? U.deg(Math.atan((pt.x - dr.start.x) / Math.max(10, Math.abs(dr.start.y - gc[1])))) * Math.sign(dr.fy)
        : U.deg(Math.atan((pt.y - dr.start.y) / Math.max(10, Math.abs(dr.start.x - gc[0])))) * Math.sign(dr.fx);
      const tn = Math.tan(U.rad(U.clamp(dAng, -70, 70)));
      dr.snaps.forEach((sn0) => {
        const o = d.objects.find((q) => q.id === sn0.id);
        if (!o) return;
        Object.assign(o, O.clone(sn0));
        const wc = centerOf(sn0);
        if (horiz) o.skx = U.clamp((sn0.skx || 0) + U.clamp(dAng, -70, 70), -75, 75); else o.sky = U.clamp((sn0.sky || 0) + U.clamp(dAng, -70, 70), -75, 75);
        O.sync(o);
        setCenter(o, horiz ? wc[0] + tn * (wc[1] - anchor[1]) : wc[0], horiz ? wc[1] : wc[1] + tn * (wc[0] - anchor[0]));
      });
    } else {
      const o = d.objects.find((q) => q.id === dr.o0.id);
      if (!o) return;
      if (dr.kind === 'rotate') {
        let ang = U.deg(Math.atan2(pt.y - dr.pv[1], pt.x - dr.pv[0]) - dr.a0) + (dr.o0.rot || 0);
        if (e.shiftKey) ang = Math.round(ang / 15) * 15;
        o.rot = Math.round(ang * 10) / 10;
        // keep the pivot fixed in the image while rotating
      } else if (dr.kind === 'pivot') {
        let tp = pt;
        if (e && e.shiftKey && dr.p0w) { // Shift: the pivot moves in a straight horizontal / vertical line
          const ddx = pt.x - dr.start.x, ddy = pt.y - dr.start.y;
          tp = Math.abs(ddx) >= Math.abs(ddy) ? { x: dr.p0w[0] + ddx, y: dr.p0w[1] } : { x: dr.p0w[0], y: dr.p0w[1] + ddy };
        }
        const [lx, ly] = O.apply(O.invert(O.matrix(dr.o0)), tp.x, tp.y);
        const p0 = O.pivot(dr.o0);
        const L = O.linear(dr.o0);
        const dp = [p0[0] - lx, p0[1] - ly];
        o.pivot = [lx, ly];
        o.tx = (dr.o0.tx || 0) + dp[0] - (L[0] * dp[0] + L[2] * dp[1]);
        o.ty = (dr.o0.ty || 0) + dp[1] - (L[1] * dp[0] + L[3] * dp[1]);
      } else if (dr.kind === 'skew') {
        const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
        const [sx, sy] = O.apply(O.invert(dr.m0), dr.start.x, dr.start.y);
        const c = [dr.o0.x + dr.o0.w / 2, dr.o0.y + dr.o0.h / 2];
        if (dr.fy !== 0) o.skx = U.clamp((dr.o0.skx || 0) + U.deg(Math.atan((lx - sx) / Math.max(10, Math.abs(sy - c[1])))) * Math.sign(dr.fy), -75, 75);
        else o.sky = U.clamp((dr.o0.sky || 0) + U.deg(Math.atan((ly - sy) / Math.max(10, Math.abs(sx - c[0])))) * Math.sign(dr.fx), -75, 75);
        if (e.ctrlKey || e.metaKey) {
          // Ctrl: only the dragged side moves, the opposite side stays where it was
          const opp = dr.fy !== 0 ? [c[0], c[1] - dr.fy * dr.o0.h / 2] : [c[0] - dr.fx * dr.o0.w / 2, c[1]];
          const w0 = O.apply(dr.m0, opp[0], opp[1]);
          const w1 = O.apply(O.matrix(o), opp[0], opp[1]);
          o.tx = (o.tx || 0) + w0[0] - w1[0]; o.ty = (o.ty || 0) + w0[1] - w1[1];
        }
      } else if (dr.kind === 'resize') resizeTo(o, dr, pt, e);
    }
    PV.viewer.requestRender();
  };

  // a pivot the user moved stays at the same place in the image when the shape is resized (until he resets it)
  function keepPivot(o, o0, m0) {
    if (!o0.pivot) return;
    const pw = O.apply(m0, o0.pivot[0], o0.pivot[1]);
    const m = O.matrix(o);
    const p = O.apply(O.invert(m), pw[0], pw[1]);
    const L = O.linear(o);
    o.pivot = p;
    o.tx = m[4] - p[0] + (L[0] * p[0] + L[2] * p[1]);
    o.ty = m[5] - p[1] + (L[1] * p[0] + L[3] * p[1]);
  }

  const NOFLIP = (o) => o.type === 'text' || o.type === 'table' || o.type === 'qr' || !!o.dim;
  function resizeTo(o, dr, pt, e) {
    const o0 = dr.o0;
    const [lx, ly] = O.apply(O.invert(dr.m0), pt.x, pt.y);
    const always = o0.type === 'emoji' || o0.type === 'badge' || o0.type === 'mouse';
    const { x0, x1, y0, y1, sym } = calcBox({ x: o0.x, y: o0.y, w: o0.w, h: o0.h }, dr.fx, dr.fy, { x: lx, y: ly }, e, always && dr.fx !== 0 && dr.fy !== 0);
    const nx = Math.min(x0, x1), ny = Math.min(y0, y1);
    const fw = Math.abs(x1 - x0), fh = Math.abs(y1 - y0);
    const sx = fw / (o0.w || 1), sy = fh / (o0.h || 1);
    // restore geometry from the original, then scale
    Object.assign(o, O.clone(o0));
    O.scaleGeom(o, sx, sy);
    o.x = nx; o.y = ny; o.w = fw; o.h = fh;
    // dragging a handle past the opposite side turns the shape over in that direction
    if (!sym && !NOFLIP(o0)) { o.flx = !!o0.flx !== (dr.fx !== 0 && x1 < x0); o.fly = !!o0.fly !== (dr.fy !== 0 && y1 < y0); }
    if (o.type === 'text') { o.size = o0.size; if (o.box && o.box !== 'none' && dr.fy !== 0) o.minH = fh; }   // a text box keeps the height he drags it to
    o.pivot = null;
    O.sync(o);
    // keep the opposite anchor fixed in the image
    const ax = dr.fx === 0 || sym ? o0.x + o0.w / 2 : dr.fx === -1 ? o0.x + o0.w : o0.x;
    const ay = dr.fy === 0 || sym ? o0.y + o0.h / 2 : dr.fy === -1 ? o0.y + o0.h : o0.y;
    const world0 = O.apply(dr.m0, ax, ay);
    const na = [nx + (dr.fx === 0 || sym ? fw / 2 : dr.fx === -1 ? fw : 0), ny + (dr.fy === 0 || sym ? fh / 2 : dr.fy === -1 ? fh : 0)];
    o.tx = 0; o.ty = 0;
    const w1 = O.apply(O.matrix(o), na[0], na[1]);
    o.tx = world0[0] - w1[0]; o.ty = world0[1] - w1[1];
    keepPivot(o, o0, dr.m0);
  }

  OE.pointerUp = () => {
    const dr = OE.drag;
    OE.drag = null;
    OE.hint = null;
    if (!dr) return;
    const d = doc();
    if (dr.kind === 'marquee') {
      const x0 = Math.min(dr.start.x, dr.cur.x), y0 = Math.min(dr.start.y, dr.cur.y);
      const x1 = Math.max(dr.start.x, dr.cur.x), y1 = Math.max(dr.start.y, dr.cur.y);
      if ((x1 - x0) * d.zoom < 4 && (y1 - y0) * d.zoom < 4) return;
      const ids = d.objects.filter((o) => {
        const b = O.aabb(o);
        return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;
      }).map((o) => o.id);
      OE.setSel(dr.add ? [...new Set(dr.base.concat(ids))] : ids);
      return;
    }
    if (dr.kind === 'imgedit' && !dr.moved) return;
    if (dr.kind === 'move' && !dr.moved) {
      if (dr.copies) { const ids = dr.copies.map((c) => c.id); d.objects = d.objects.filter((q) => !ids.includes(q.id)); OE.setSel([]); }
      return;
    }
    d.commit(dr.kind);
    PV.bus.emit('selchanged'); // refresh numeric fields
    lastKey = '';
    PV.bus.emit('objupdated');
  };

  // ---------- overlay ----------
  OE.drawOverlay = (ctx, d, z) => {
    const IE = imgInfo();
    if (IE) OE.imgOverlay(ctx, IE, z);
    const sel = IE ? [] : OE.selected();
    const px = 1 / z;
    ctx.save();
    ctx.lineWidth = px;
    sel.forEach((o) => {
      const c = O.corners(o);
      ctx.strokeStyle = '#2f7df6';
      ctx.setLineDash([5 * px, 3 * px]);
      ctx.beginPath(); c.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
    });
    if (sel.length === 1) {
      const o = sel[0];
      const hp = handlePoints(o, z);
      const s = 8 * px;
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2f7df6';
      HANDLES.forEach(([id]) => {
        if (o.type === 'text' && (id === 'n' || id === 's') && !(o.box && o.box !== 'none')) return;
        const p = hp[id];
        ctx.beginPath(); ctx.rect(p.x - s / 2, p.y - s / 2, s, s); ctx.fill(); ctx.stroke();
      });
      const top = hp.n;
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(hp.rot.x, hp.rot.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(hp.rot.x, hp.rot.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // text box arms: green control points joined by thin lines
      if (hp.phi || hp.pho) { // handle lines of the selected pen point
        const sp = OE.penSel && o.anchors[OE.penSel.i], wa = sp && O.apply(O.matrix(o), o.x + sp.x, o.y + sp.y);
        if (wa) { ctx.strokeStyle = '#2ecc40'; ctx.lineWidth = px; [hp.phi, hp.pho].forEach((q) => { if (q) { ctx.beginPath(); ctx.moveTo(wa[0], wa[1]); ctx.lineTo(q.x, q.y); ctx.stroke(); } }); }
      }
      Object.keys(hp).filter((k) => hp[k].arm || hp[k].lens).forEach((k) => {
        const p = hp[k];
        if (p.zero) { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2ecc40'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([2 * px, 2 * px]); ctx.beginPath(); ctx.arc(p.x, p.y, 4 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); return; }
        if (p.cnt) { ctx.fillStyle = '#2ecc40'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * px; ctx.beginPath(); ctx.moveTo(p.x, p.y - 7 * px); ctx.lineTo(p.x + 7 * px, p.y); ctx.lineTo(p.x, p.y + 7 * px); ctx.lineTo(p.x - 7 * px, p.y); ctx.closePath(); ctx.fill(); ctx.stroke(); return; }
        if (p.gh && inSelH(o, p.gh)) { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2ecc40'; ctx.lineWidth = 2 * px; ctx.beginPath(); ctx.arc(p.x, p.y, 5.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); return; }
        if (p.pen === 'a') { const on = OE.penSel && OE.penSel.id === o.id && OE.penSel.set.includes(p.pi), sm = O.penSmooth(o.anchors[p.pi]); ctx.fillStyle = on ? '#ffffff' : '#2ecc40'; ctx.strokeStyle = '#2ecc40'; ctx.lineWidth = 1.5 * px; ctx.beginPath(); if (sm) ctx.arc(p.x, p.y, 5 * px, 0, Math.PI * 2); else ctx.rect(p.x - 4.5 * px, p.y - 4.5 * px, 9 * px, 9 * px); ctx.fill(); ctx.stroke(); return; }
        ctx.fillStyle = '#2ecc40'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * px;
        ctx.beginPath(); ctx.arc(p.x, p.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
      ctx.lineWidth = px;
      // value of the handle being dragged
      if (OE.hint && OE.drag && (OE.drag.kind === 'gh' || OE.drag.kind === 'dimpt' || OE.drag.kind === 'penh')) {
        const fs = 13 * px;
        ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.direction = 'ltr';
        const tw = ctx.measureText(OE.hint.text).width, bx = OE.hint.x + 16 * px, by = OE.hint.y - 18 * px;
        ctx.fillStyle = 'rgba(20,24,32,0.92)'; ctx.beginPath(); ctx.roundRect(bx - 6 * px, by - 10 * px, tw + 12 * px, 20 * px, 6 * px); ctx.fill();
        ctx.fillStyle = '#2ecc40'; ctx.fillText(OE.hint.text, bx, by);
      }
      // pivot
      ctx.strokeStyle = '#ff9f1a'; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hp.pivot.x, hp.pivot.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hp.pivot.x - 8 * px, hp.pivot.y); ctx.lineTo(hp.pivot.x + 8 * px, hp.pivot.y);
      ctx.moveTo(hp.pivot.x, hp.pivot.y - 8 * px); ctx.lineTo(hp.pivot.x, hp.pivot.y + 8 * px); ctx.stroke();
    }
    if (sel.length > 1) {
      const { b, pts } = groupHandles(z);
      const s2 = 8 * px;
      ctx.strokeStyle = '#2f7df6'; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.stroke();
      HANDLES.forEach(([id]) => { const p = pts[id]; ctx.beginPath(); ctx.rect(p.x - s2 / 2, p.y - s2 / 2, s2, s2); ctx.fill(); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(pts.n.x, pts.n.y); ctx.lineTo(pts.rot.x, pts.rot.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(pts.rot.x, pts.rot.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    const dr = OE.drag;
    if (dr && dr.kind === 'marquee') {
      ctx.fillStyle = 'rgba(47,125,246,0.15)'; ctx.strokeStyle = '#2f7df6';
      const x = Math.min(dr.start.x, dr.cur.x), y = Math.min(dr.start.y, dr.cur.y);
      ctx.fillRect(x, y, Math.abs(dr.cur.x - dr.start.x), Math.abs(dr.cur.y - dr.start.y));
      ctx.strokeRect(x, y, Math.abs(dr.cur.x - dr.start.x), Math.abs(dr.cur.y - dr.start.y));
    }
    ctx.restore();
  };

  // ---------- panels shared by draw / text / image tools ----------
  const ui = () => PV.ui;

  // fill/stroke/etc. Edits selected objects and the default style for new ones.
  // which look controls really act on each kind of object (the others are hidden so no control is left that does nothing)
  OE.styleCaps = (kind, mode) => ({
    qr: { fill: false, stroke: false, sw: false, dash: false },
    mark: { fill: false, dash: false },
    spiral: { fill: false },
    wave: { fill: false },
    brace: { fill: false },
    polar: { fill: false },
    grid: { fill: false },
    line: { fill: false },
    free: { fill: false },
    mouse: { sw: false, dash: false, fillLabel: 'style_highlight', strokeLabel: 'style_marker' },
    badge: { dash: false, fillLabel: 'style_badge_fill', strokeLabel: 'style_badge_ring' },
    fx: { fill: mode === 'black', dash: false, shadow: false, blur: false },
    spot: { fill: true, stroke: false, sw: false, dash: false, shadow: false, blur: false, fillLabel: 'style_dim_color' },
    lens: { fill: false, dash: false },
    dim: { fill: false },
    scale: { dash: false },
    pbar: { dash: false },
  }[kind] || {});
  OE.stylePanel = (opts = {}) => {
    const caps = opts.caps || {};
    const on = (k) => caps[k] !== false;
    const st = PV.state.style;
    const o = OE.single() || OE.selected()[0] || null;
    const src = o || st;
    const set = (k, v, live) => {
      const sl = OE.selected();
      if (k === 'stroke' && sl.length && sl.every((q) => q.type === 'badge')) PV.state.badgeStroke = v; else st[k] = v;
      OE.mutate((q) => { q[k] = v; });
      if (!live) OE.commit('style');
    };
    const wrap = h('div');
    let fillRow = null, strokeRow = null;
    if (!opts.noFill && on('fill')) {
      fillRow = ui().colorRow({ label: t(caps.fillLabel || 'fill'), checked: !!src.fillOn, value: src.fill,
        onToggle: (v) => { if (opts.keepOne && !v && strokeRow && !strokeRow.cb.checked) { fillRow.setChecked(true); return; } set('fillOn', v); },
        onInput: (v) => { set('fill', v, true); PV.bus.emit('colorschanged'); }, onChange: () => OE.commit('style') });
      wrap.appendChild(fillRow.el);
    }
    if (on('stroke')) {
      strokeRow = ui().colorRow({ label: t(caps.strokeLabel || 'stroke'), checked: !!src.strokeOn, value: src.stroke,
        onToggle: (v) => { if (opts.keepOne && !v && fillRow && !fillRow.cb.checked) { strokeRow.setChecked(true); return; } set('strokeOn', v); },
        onInput: (v) => { set('stroke', v, true); PV.bus.emit('colorschanged'); }, onChange: () => OE.commit('style') });
      wrap.appendChild(strokeRow.el);
    }
    if (on('sw')) wrap.appendChild(ui().slider({ label: t('stroke_width'), min: 0, max: 60, value: src.sw, onInput: (v) => set('sw', v, true), onChange: () => OE.commit('style') }).el);
    if (!opts.noDash && on('dash')) {
      wrap.appendChild(ui().select({
        label: t('line_style'), value: src.dash, onChange: (v) => set('dash', v),
        options: [{ v: 'solid', l: t('solid') }, { v: 'dash', l: t('dashed') }, { v: 'dot', l: t('dotted') }],
      }).el);
    }
    wrap.appendChild(ui().slider({ label: t('opacity'), min: 5, max: 100, value: Math.round(src.opacity * 100), unit: '%', onInput: (v) => set('opacity', v / 100, true), onChange: () => OE.commit('style') }).el);
    if (on('blur')) wrap.appendChild(ui().slider({ label: t('blur'), min: 0, max: 30, value: src.blur, onInput: (v) => set('blur', v, true), onChange: () => OE.commit('style') }).el);
    if (on('shadow')) {
    wrap.appendChild(ui().check({ label: t('shadow'), value: src.shadow, onChange: (v) => set('shadow', v) }).el);
    wrap.appendChild(ui().slider({ label: t('shadow_blur'), min: 0, max: 60, value: src.shBlur, onInput: (v) => set('shBlur', v, true), onChange: () => OE.commit('style') }).el);
    wrap.appendChild(ui().slider({ label: t('shadow_x'), min: -40, max: 40, value: src.shDx, onInput: (v) => set('shDx', v, true), onChange: () => OE.commit('style') }).el);
    wrap.appendChild(ui().slider({ label: t('shadow_y'), min: -40, max: 40, value: src.shDy, onInput: (v) => set('shDy', v, true), onChange: () => OE.commit('style') }).el);
    }
    return ui().section(t('appearance'), wrap);
  };

  OE.keepRatio = true;
  OE.transformPanel = () => {
    const o = OE.single();
    if (!o) return OE.selected().length > 1 ? ui().section(t('transform'), h('div', { class: 'hint' }, t('group_hint'))) : h('div');
    const wrap = h('div');
    const noH = o.type === 'text' || o.type === 'table';
    const setWH = (nw, nh) => { OE.mutate((q) => { q.w = Math.max(1, nw); if (!noH) q.h = Math.max(1, nh); }); OE.commit('size'); };
    const w = ui().num({ label: t('width'), value: Math.round(o.w), min: 1, onChange: (v) => {
      const r = o.h / (o.w || 1);
      const nh = OE.keepRatio && !noH ? Math.max(1, Math.round(v * r)) : o.h;
      setWH(v, nh); if (!noH) hh.set(Math.round(nh));
    } });
    const hh = ui().num({ label: t('height'), value: Math.round(o.h), min: 1, onChange: (v) => {
      const r = o.w / (o.h || 1);
      const nw = OE.keepRatio ? Math.max(1, Math.round(v * r)) : o.w;
      setWH(nw, v); w.set(Math.round(nw));
    } });
    if (noH) wrap.appendChild(ui().row(w.el));
    else {
      const linkBtn = ui().btn({ icon: 'link', title: t('keep_ratio'), cls: 'icononly mini' + (OE.keepRatio ? ' on' : ''), onClick: () => { OE.keepRatio = !OE.keepRatio; linkBtn.classList.toggle('on', OE.keepRatio); } });
      const swapBtn = ui().btn({ icon: 'swapwh', title: t('swap_wh'), cls: 'icononly mini', onClick: () => { const a = o.w, b = o.h; setWH(b, a); w.set(Math.round(b)); hh.set(Math.round(a)); } });
      wrap.appendChild(h('div', { class: 'ratiorow' }, w.el, h('div', { class: 'rbtns' }, linkBtn, swapBtn), hh.el));
    }
    const rot = ui().slider({ label: t('rotation'), min: -180, max: 180, value: Math.round(o.rot || 0), unit: '°', onInput: (v) => OE.mutate((q) => { q.rot = v; }), onChange: () => OE.commit('rotate') });
    const sx = ui().slider({ label: t('skew_x'), min: -70, max: 70, value: Math.round(o.skx || 0), unit: '°', onInput: (v) => OE.mutate((q) => { q.skx = v; }), onChange: () => OE.commit('skew') });
    const sy = ui().slider({ label: t('skew_y'), min: -70, max: 70, value: Math.round(o.sky || 0), unit: '°', onInput: (v) => OE.mutate((q) => { q.sky = v; }), onChange: () => OE.commit('skew') });
    wrap.appendChild(rot.el); wrap.appendChild(sx.el); wrap.appendChild(sy.el);
    wrap.appendChild(ui().row(
      ui().btn({ label: t('reset_pivot'), icon: 'refresh', cls: 'compact tight', onClick: () => { OE.mutate((q) => { q.pivot = null; }); OE.commit('pivot'); } }),
      ui().btn({ label: t('reset_transform'), icon: 'undo', cls: 'compact tight', onClick: () => { OE.mutate((q) => { if (q.type !== 'text' && q.type !== 'table' && q.w0 && q.h0 && (q.w0 !== q.w || q.h0 !== q.h)) { O.scaleGeom(q, q.w0 / (q.w || 1), q.h0 / (q.h || 1)); q.w = q.w0; q.h = q.h0; } q.rot = 0; q.skx = 0; q.sky = 0; q.pivot = null; q.tx = 0; q.ty = 0; }); OE.commit('transform'); PV.bus.emit('selchanged'); lastKey = ''; } })));
    wrap.appendChild(h('div', { class: 'hint' }, t('transform_hint')));
    return ui().section(t('obj_dimensions'), wrap);
  };

  // a titled group: the name on its own line, its buttons underneath
  const grp = (label, ...kids) => h('div', { class: 'agroup' }, h('div', { class: 'agtitle' }, label), ...kids);
  const mergeBlock = (sel) => {
    const ok = sel.length >= 2;
    const mb = (op, icon) => ui().btn({ icon, title: t('merge_' + op) + ' — ' + t('merge_' + op + '_tip'), cls: 'icononly' + (ok ? '' : ' disabled'), onClick: () => ok && PV.merge(op) });
    return h('div', null,
      grp(t('merge_shapes'), h('div', { class: 'btnrow tight' }, mb('union', 'mergeunion'), mb('intersect', 'mergeintersect'), mb('exclude', 'mergeexclude'), mb('fragment', 'mergefragment'), mb('subtract', 'mergesubtract'))),
      ok ? null : h('div', { class: 'hint' }, t('merge_need_two')));
  };

  // ---------- repeat: copies in a row / column / around the pivot ----------
  const rep = { kind: 'h', count: 3, gap: 20, ang: 60, keep: false };
  OE.repeat = (kind = rep.kind) => {
    const d = doc();
    const sel = OE.selected();
    if (!sel.length) return;
    const ids = [];
    sel.forEach((o0) => {
      const bb = O.aabb(o0);
      const n = Math.max(1, Math.round(rep.count));
      for (let i = 1; i <= n; i++) {
        const c = O.clone(o0); c.id = U.uid();
        if (kind === 'h' || kind === 'v') {
          const dx = kind === 'h' ? i * (bb.w + rep.gap) : 0, dy = kind === 'v' ? i * (bb.h + rep.gap) : 0;
          c.x += dx; c.y += dy; if (c.pivot) c.pivot = [c.pivot[0] + dx, c.pivot[1] + dy];
          O.sync(c);
        } else {
          const a = U.rad(rep.ang * i);
          if (rep.keep) {
            const P = O.apply(O.matrix(o0), ...O.pivot(o0)), C = centerOf(o0);
            const vx = C[0] - P[0], vy = C[1] - P[1];
            setCenter(c, P[0] + vx * Math.cos(a) - vy * Math.sin(a), P[1] + vx * Math.sin(a) + vy * Math.cos(a));
          } else { c.rot = Math.round((((c.rot || 0) + rep.ang * i) % 360) * 10) / 10; O.sync(c); }
        }
        d.objects.push(c); ids.push(c.id);
      }
    });
    d.commit('repeat');
    OE.setSel(ids.concat(sel.map((o) => o.id)));
  };
  const withTip = (el, key) => { el.title = t(key); return el; };
  const repeatBlock = () => {
    const box = h('div');
    const build = () => {
      const circ = rep.kind === 'r';
      box.innerHTML = '';
      const kind = ui().select({ label: t('repeat_kind'), value: rep.kind, options: [{ v: 'h', l: t('repeat_k_h') }, { v: 'v', l: t('repeat_k_v') }, { v: 'r', l: t('repeat_k_r') }], onChange: (v) => { rep.kind = v; build(); } });
      const cnt = ui().calc({ label: t('repeat_count'), value: rep.count, min: 1, max: 500, onChange: (v) => { rep.count = v; } });
      const gap = circ
        ? withTip(ui().calc({ label: t('repeat_angle'), value: rep.ang, onChange: (v) => { rep.ang = v; } }).el, 'repeat_angle_tip')
        : withTip(ui().calc({ label: t('repeat_gap'), value: rep.gap, onChange: (v) => { rep.gap = v; } }).el, 'repeat_gap_tip');
      const rot = ui().check({ label: t('repeat_rot'), value: !rep.keep, onChange: (v) => { rep.keep = !v; } });
      rot.el.style.opacity = circ ? '' : '0.45'; rot.el.style.pointerEvents = circ ? '' : 'none';
      box.appendChild(h('div', { class: 'repeatrow3' }, kind.el, cnt.el, gap));
      box.appendChild(rot.el);
      box.appendChild(h('div', { class: 'btnrow' },
        ui().btn({ label: t('repeat_apply'), icon: 'copy', onClick: () => OE.repeat() }),
        ui().btn({ label: t('undo'), icon: 'undo', onClick: () => { const d = doc(); if (d && d.canUndo()) { d.undo(); PV.viewer.requestRender(); } } })));
      if (circ) box.appendChild(h('div', { class: 'hint' }, t('repeat_hint')));
    };
    build();
    return box;
  };

  // ---------- pattern: copies of the selected object spread over the picture ----------
  const typeName = (q) => { const k = 'sub_' + q.type; const v = PV.t(k); return v === k ? q.type : v; };
  const patternBlock = () => {
    const d = doc();
    const box = h('div');
    const redraw = () => { PV.viewer.requestRender(); };
    const build = () => {
      box.innerHTML = '';
      const o = OE.single();
      if (!o) return;
      if (!o.pat) {
        box.appendChild(h('div', { class: 'btnrow' }, ui().btn({ label: t('pattern'), icon: 'pattern', title: t('pattern_tip'), onClick: () => { o.pat = O.patDefaults(); OE.patCur = null; d.commit('pattern'); redraw(); build(); } })));
        return;
      }
      const P = o.pat;
      P.ov = P.ov || {};
      const info = h('div', { class: 'hint' });
      const upd = () => {
        const r = O.patInstances(o, d.w, d.h);
        info.textContent = t('pattern_count', r.list.filter((q) => !q.hide).length + 1) + (r.tooMany ? ' — ' + t('pattern_toomany', O.PAT_MAX) : '');
      };
      const live = () => { redraw(); upd(); };
      const sl = (label, key, min, max, unit) => ui().slider({ label: t(label), min, max, value: P[key], unit: unit || '', onInput: (v) => { P[key] = v; live(); }, onChange: () => d.commit('pattern') }).el;
      const ck = (label, key) => ui().check({ label: t(label), value: !!P[key], onChange: (v) => { P[key] = v; d.commit('pattern'); live(); } }).el;
      const others = d.objects.filter((q) => q.id !== o.id);
      const pick = (label, list, cur, onPick) => ui().select({
        label: t(label), value: cur || '', options: [{ v: '', l: '—' }].concat(list.map((q) => ({ v: q.id, l: `${d.objects.indexOf(q) + 1} · ${typeName(q)}` }))),
        onChange: (v) => onPick(v || null),
      }).el;
      const moveToStart = () => {
        const path = O.pathOf(O.byId(P.pid));
        if (!path) return;
        const [cx, cy] = O.patCentre(o), p0 = path.pts[0];
        o.tx = (o.tx || 0) + (p0[0] - cx); o.ty = (o.ty || 0) + (p0[1] - cy);
      };
      box.appendChild(ui().select({ label: t('pattern_mode'), value: P.mode, options: [
        { v: 'count', l: t('pattern_count_mode') }, { v: 'grid', l: t('pattern_grid') }, { v: 'diag', l: t('pattern_diag') },
        { v: 'random', l: t('pattern_random') }, { v: 'circ', l: t('pattern_circ') }, { v: 'path', l: t('pattern_path') }],
      onChange: (v) => { P.mode = v; if (v === 'diag' && !P.ang) P.ang = 45; if (v === 'path' && P.n > 100) P.n = 12; P.ov = {}; OE.patCur = null; d.commit('pattern'); redraw(); build(); PV.bus.emit('selchanged'); } }).el);
      if (P.mode === 'count') {
        box.appendChild(sl('pattern_cols', 'cols', 1, 50));
        box.appendChild(sl('pattern_rows', 'rows', 1, 50));
        box.appendChild(sl('pattern_gx', 'gx', -200, 400, 'px'));
        box.appendChild(sl('pattern_gy', 'gy', -200, 400, 'px'));
        box.appendChild(sl('pattern_brick', 'off', 0, 100, '%'));
        // where the first copy (the original) sits, measured from the top-left corner of the picture
        const b0 = O.aabb(o);
        const mv = (axis) => (v) => { const b = O.aabb(o); if (axis === 'x') o.tx = (o.tx || 0) + (v - b.x); else o.ty = (o.ty || 0) + (v - b.y); live(); };
        box.appendChild(ui().slider({ label: t('pattern_startx'), min: 0, max: d.w, value: Math.round(b0.x), unit: 'px', onInput: mv('x'), onChange: () => d.commit('pattern') }).el);
        box.appendChild(ui().slider({ label: t('pattern_starty'), min: 0, max: d.h, value: Math.round(b0.y), unit: 'px', onInput: mv('y'), onChange: () => d.commit('pattern') }).el);
        box.appendChild(h('div', { class: 'hint' }, t('pattern_start_hint')));
      } else if (P.mode === 'grid' || P.mode === 'diag') {
        box.appendChild(sl('pattern_gx', 'gx', -200, 400, 'px'));
        box.appendChild(sl('pattern_gy', 'gy', -200, 400, 'px'));
        if (P.mode === 'diag') box.appendChild(sl('pattern_angle', 'ang', -90, 90, '°'));
        box.appendChild(sl('pattern_brick', 'off', 0, 100, '%'));
      } else if (P.mode === 'random') {
        box.appendChild(sl('pattern_n', 'n', 1, 500));
      } else if (P.mode === 'circ') {
        box.appendChild(sl('pattern_n', 'n', 2, 200));
        box.appendChild(sl('pattern_cx', 'cx', 0, 100, '%'));
        box.appendChild(sl('pattern_cy', 'cy', 0, 100, '%'));
        box.appendChild(ck('pattern_turn', 'turn'));
      } else {
        box.appendChild(pick('pattern_pathobj', others.filter((q) => O.pathOf(q)), P.pid, (v) => { P.pid = v; P.ov = {}; if (v) moveToStart(); d.commit('pattern'); redraw(); build(); }));
        box.appendChild(sl('pattern_n', 'n', 2, 300));
        box.appendChild(ck('pattern_orient', 'orient'));
        box.appendChild(h('div', { class: 'btnrow' }, ui().btn({ label: t('pattern_tostart'), icon: 'up', onClick: () => { moveToStart(); d.commit('pattern'); live(); } })));
        box.appendChild(h('div', { class: 'hint' }, t('pattern_path_hint')));
      }
      // mirror every second copy
      box.appendChild(ck('pattern_flipx', 'fx'));
      box.appendChild(ck('pattern_flipy', 'fy'));
      // the area the copies are limited to
      box.appendChild(ui().select({ label: t('pattern_area'), value: P.reg || 'image', options: [{ v: 'image', l: t('pattern_a_image') }, { v: 'shape', l: t('pattern_a_shape') }, { v: 'sel', l: t('pattern_a_sel') }],
        onChange: (v) => { P.reg = v; d.commit('pattern'); redraw(); build(); } }).el);
      if (P.reg === 'shape') box.appendChild(pick('pattern_shapeobj', others, P.rid, (v) => { P.rid = v; d.commit('pattern'); redraw(); build(); }));
      if (P.reg === 'sel') {
        box.appendChild(h('div', { class: 'btnrow' }, ui().btn({ label: t('pattern_usesel'), icon: 'check', onClick: () => {
          if (!d.mask) { PV.ui.toast(t('pattern_nosel')); return; }
          const id = U.uid(); O.maskStore.set(id, U.copyCanvas(d.mask)); P.rm = id; d.commit('pattern'); redraw(); build();
        } })));
        box.appendChild(h('div', { class: 'hint' }, P.rm ? t('pattern_sel_ok') : t('pattern_sel_none')));
      }
      box.appendChild(h('div', { class: 'ptitle sub' }, t('pattern_vary')));
      box.appendChild(sl('pattern_vs', 'vs', 0, 90, '%'));
      box.appendChild(sl('pattern_vr', 'vr', 0, 180, '°'));
      box.appendChild(sl('pattern_vo', 'vo', 0, 90, '%'));
      box.appendChild(h('div', { class: 'btnrow' },
        ui().btn({ label: t('pattern_reseed'), icon: 'shuffle', title: t('pattern_reseed_tip'), onClick: () => { P.seed = 1 + Math.floor(Math.random() * 99999); d.commit('pattern'); live(); } })));
      const hiddenAny = Object.values(P.ov).some((v) => v && v.hide);
      if (hiddenAny) box.appendChild(h('div', { class: 'btnrow' }, ui().btn({ label: t('pattern_showall'), icon: 'layers', onClick: () => { Object.values(P.ov).forEach((v) => { if (v) delete v.hide; }); d.commit('pattern copy'); live(); build(); } })));
      box.appendChild(info);
      box.appendChild(h('div', { class: 'btnrow' },
        ui().btn({ label: t('pattern_remove'), icon: 'close', onClick: () => { o.pat = null; OE.patCur = null; d.commit('pattern off'); redraw(); build(); } }),
        ui().btn({ label: t('pattern_break'), icon: 'copy', title: t('pattern_break_tip'), onClick: () => {
          const copies = O.patBreak(o, d.w, d.h);
          o.pat = null; OE.patCur = null;
          d.objects.splice(d.objects.indexOf(o), 0, ...copies);
          d.commit('pattern break'); redraw(); build();
        } })));
      upd();
    };
    build();
    return box;
  };

  // ---------- picture frame: pick a shape on the board as the frame of an inserted picture ----------
  const FRAME_NO = ['line', 'arrow', 'free', 'image', 'lens', 'fx', 'spot', 'qr', 'mouse', 'scale', 'pbar', 'brace', 'mark', 'wave', 'grid', 'spiral', 'polar', 'table', 'badge'];
  OE.frameOk = (q, img) => q !== img && !FRAME_NO.includes(q.type) && !(q.type === 'pen' && !q.closed);
  OE.framePanel = (img) => {
    const d = doc();
    const wrap = h('div');
    const rebuild = () => { PV.tools.renderPanel(); PV.viewer.requestRender(); };
    const F = O.frameOf(img);
    const FRAME_SUBS = ['rect', 'tri', 'trap', 'para', 'rhomb', 'polygon', 'star', 'ellipse', 'heart', 'plus', 'crescent', 'cloud', 'flower', 'cog', 'barrow'];
    // the list holds the closed shapes of the Shape tool: choosing one makes a new frame of that kind around the picture
    // a frame made from this list is replaced by the next choice; a shape picked from the board is only unlinked (it is the user's own)
    const dropOld = () => { const Fo = O.frameOf(img); if (Fo && Fo.fauto && !d.objects.some((q) => q !== img && q.frame === Fo.id)) d.objects = d.objects.filter((q) => q !== Fo); };
    wrap.appendChild(ui().select({
      label: t('frame_shape'), value: '',
      options: [{ v: '', l: F ? '✔ ' + typeName(F) : '—' }].concat(FRAME_SUBS.map((s2) => ({ v: s2, l: t('sub_' + s2) }))),
      onChange: (v) => {
        if (!v) return;
        const o = PV.tools.makeFrameShape(v, img);
        if (!o) return;
        o.fauto = true;
        dropOld();
        const i = d.objects.indexOf(img);
        d.objects.splice(Math.max(0, i), 0, o);   // just under the picture
        OE.mutate((q) => { q.frame = o.id; });
        d.commit('frame'); rebuild();
      },
    }).el);
    wrap.appendChild(ui().btn({ label: OE.framePick ? t('frame_picking') : t('frame_pick'), icon: 'select', cls: OE.framePick ? 'on' : '', onClick: () => {
      OE.framePick = OE.framePick ? null : img.id; PV.viewer.canvas.style.cursor = OE.framePick ? 'crosshair' : ''; if (OE.framePick) PV.ui.toast(t('frame_pick_hint')); PV.tools.renderPanel();
    } }));
    if (F) {
      const set = (k, v, live) => { OE.mutate((q) => { q[k] = v; }); if (!live) d.commit('frame'); PV.viewer.requestRender(); };
      wrap.appendChild(ui().select({
        label: t('frame_fit'), value: img.fit || 'cover',
        options: [{ v: 'cover', l: t('fit_cover') }, { v: 'contain', l: t('fit_contain') }, { v: 'stretch', l: t('fit_stretch') }, { v: 'orig', l: t('fit_orig') }, { v: 'tile', l: t('fit_tile') }],
        onChange: (v) => set('fit', v),
      }).el);
      const sl = (label, k, min, max, def, unit) => wrap.appendChild(ui().slider({ label: t(label), min, max, value: img[k] == null ? def : img[k], unit, onInput: (v) => set(k, v, true), onChange: () => d.commit('frame') }).el);
      sl('frame_zoom', 'fz', 10, 1000, 100, '%');
      sl('frame_w', 'fsx', 10, 400, 100, '%');
      sl('frame_h', 'fsy', 10, 400, 100, '%');
      sl('frame_ox', 'fox', -200, 200, 0, '%');
      sl('frame_oy', 'foy', -200, 200, 0, '%');
      sl('frame_rot', 'frot', -180, 180, 0, '°');
      sl('frame_skx', 'fskx', -75, 75, 0, '°');
      sl('frame_sky', 'fsky', -75, 75, 0, '°');
      wrap.appendChild(ui().btn({ label: t('frame_reset'), icon: 'undo', onClick: () => { OE.mutate((q) => { q.fz = 100; q.fsx = 100; q.fsy = 100; q.fox = 0; q.foy = 0; q.frot = 0; q.fskx = 0; q.fsky = 0; q.fflx = false; q.ffly = false; }); d.commit('frame'); rebuild(); } }));
      wrap.appendChild(h('div', { class: 'hint' }, t('frame_edit_hint')));
      // border of the frame (colour, width, style), drawn over the picture
      const bdr = h('div');
      bdr.appendChild(ui().colorRow({ label: t('frame_border'), checked: !!img.fbOn, value: img.fbCol || '#ffffff',
        onToggle: (v) => { set('fbOn', v); if (v && !(img.fbW > 0)) set('fbW', 6); rebuild(); },
        onInput: (v) => set('fbCol', v, true), onChange: () => d.commit('frame') }).el);
      bdr.appendChild(ui().slider({ label: t('stroke_width'), min: 0, max: 60, value: img.fbW == null ? 6 : img.fbW, onInput: (v) => set('fbW', v, true), onChange: () => d.commit('frame') }).el);
      bdr.appendChild(ui().select({ label: t('line_style'), value: img.fbDash || 'solid', onChange: (v) => set('fbDash', v),
        options: [{ v: 'solid', l: t('solid') }, { v: 'dash', l: t('dashed') }, { v: 'dot', l: t('dotted') }] }).el);
      wrap.appendChild(bdr);
      wrap.appendChild(ui().btn({ label: t('frame_release'), icon: 'undo', onClick: () => { OE.imgEdit = null; OE.mutate((q) => { q.frame = null; const r = q.img.height / q.img.width; q.h = q.w * r; O.sync(q); }); d.commit('frame'); rebuild(); } }));
    }
    return ui().section(t('frame_title'), wrap);
  };
  // the next click on a shape (image tool) makes it the frame
  OE.framePickAt = (pt) => {
    if (!OE.framePick) return false;
    const d = doc(), img = d.objects.find((q) => q.id === OE.framePick);
    OE.framePick = null; PV.viewer.canvas.style.cursor = '';
    if (!img) return true;
    for (let i = d.objects.length - 1; i >= 0; i--) {
      const q = d.objects[i];
      if (OE.frameOk(q, img) && O.hit(q, pt.x, pt.y, d.zoom)) { const Fo = O.frameOf(img); if (Fo && Fo !== q && Fo.fauto && !d.objects.some((z2) => z2 !== img && z2.frame === Fo.id)) d.objects = d.objects.filter((z2) => z2 !== Fo); OE.setSel([img.id]); OE.mutate((x) => { x.frame = q.id; }); d.commit('frame'); break; }
    }
    PV.tools.renderPanel(); PV.viewer.requestRender();
    return true;
  };

  OE.arrangePanel = (opts = {}) => {
    const d = doc();
    const sel = OE.selected();
    if (!sel.length) return h('div');
    const reorder = (fn) => { fn(); d.commit('arrange'); PV.viewer.requestRender(); };
    const idxOf = (o) => d.objects.indexOf(o);
    const front = () => reorder(() => { const s = sel.slice().sort((a, b) => idxOf(a) - idxOf(b)); d.objects = d.objects.filter((o) => !sel.includes(o)).concat(s); });
    const back = () => reorder(() => { const s = sel.slice().sort((a, b) => idxOf(a) - idxOf(b)); d.objects = s.concat(d.objects.filter((o) => !sel.includes(o))); });
    const fwd = () => reorder(() => { const a = d.objects; for (let i = a.length - 2; i >= 0; i--) if (sel.includes(a[i]) && !sel.includes(a[i + 1])) [a[i], a[i + 1]] = [a[i + 1], a[i]]; });
    const bwd = () => reorder(() => { const a = d.objects; for (let i = 1; i < a.length; i++) if (sel.includes(a[i]) && !sel.includes(a[i - 1])) [a[i], a[i - 1]] = [a[i - 1], a[i]]; });

    const boxes = () => sel.map((o) => ({ o, b: O.aabb(o) }));
    const moveBy = (o, dx, dy) => { o.x += dx; o.y += dy; if (o.pivot) o.pivot = [o.pivot[0] + dx, o.pivot[1] + dy]; };
    const align = (kind) => reorder(() => {
      const bs = boxes();
      let ref;
      if (bs.length === 1) ref = { x: 0, y: 0, w: d.w, h: d.h };
      else {
        const x0 = Math.min(...bs.map((q) => q.b.x)), y0 = Math.min(...bs.map((q) => q.b.y));
        ref = { x: x0, y: y0, w: Math.max(...bs.map((q) => q.b.x + q.b.w)) - x0, h: Math.max(...bs.map((q) => q.b.y + q.b.h)) - y0 };
      }
      bs.forEach(({ o, b }) => {
        if (kind === 'l') moveBy(o, ref.x - b.x, 0);
        if (kind === 'c') moveBy(o, ref.x + ref.w / 2 - (b.x + b.w / 2), 0);
        if (kind === 'r') moveBy(o, ref.x + ref.w - (b.x + b.w), 0);
        if (kind === 't') moveBy(o, 0, ref.y - b.y);
        if (kind === 'm') moveBy(o, 0, ref.y + ref.h / 2 - (b.y + b.h / 2));
        if (kind === 'b') moveBy(o, 0, ref.y + ref.h - (b.y + b.h));
      });
    });
    const distribute = (horiz) => reorder(() => {
      const bs = boxes().sort((a, b) => (horiz ? a.b.x - b.b.x : a.b.y - b.b.y));
      if (bs.length < 3) return;
      const first = bs[0].b, last = bs[bs.length - 1].b;
      const total = bs.reduce((a, q) => a + (horiz ? q.b.w : q.b.h), 0);
      const span = horiz ? last.x + last.w - first.x : last.y + last.h - first.y;
      const gap = (span - total) / (bs.length - 1);
      let pos = horiz ? first.x : first.y;
      bs.forEach(({ o, b }) => {
        if (horiz) moveBy(o, pos - b.x, 0); else moveBy(o, 0, pos - b.y);
        pos += (horiz ? b.w : b.h) + gap;
      });
    });
    // rotate 90 degrees / flip the selection (a group turns around the centre of the whole group)
    const turn = (kind) => reorder(() => {
      const bs = boxes();
      const x0 = Math.min(...bs.map((q) => q.b.x)), y0 = Math.min(...bs.map((q) => q.b.y));
      const cx = (x0 + Math.max(...bs.map((q) => q.b.x + q.b.w))) / 2, cy = (y0 + Math.max(...bs.map((q) => q.b.y + q.b.h))) / 2;
      sel.forEach((o) => {
        const pv = O.pivot(o), pw = [pv[0] + (o.tx || 0), pv[1] + (o.ty || 0)];
        let nw;
        if (kind === 'rl' || kind === 'rr') {
          const s = kind === 'rr' ? 1 : -1;
          o.rot = ((((o.rot || 0) + 90 * s + 180) % 360) + 360) % 360 - 180;
          nw = [cx - s * (pw[1] - cy), cy + s * (pw[0] - cx)];
        } else {
          const hz = kind === 'fh';
          if (!NOFLIP(o)) { o.rot = -(o.rot || 0); o.skx = -(o.skx || 0); o.sky = -(o.sky || 0); if (hz) o.flx = !o.flx; else o.fly = !o.fly; }
          nw = hz ? [2 * cx - pw[0], pw[1]] : [pw[0], 2 * cy - pw[1]];
        }
        o.tx = (o.tx || 0) + nw[0] - pw[0]; o.ty = (o.ty || 0) + nw[1] - pw[1];
        O.sync(o);
      });
    });
    const ib = (icon, title, fn) => ui().btn({ icon, title, onClick: fn, cls: 'icononly' });
    // one line per group: a short name, then its buttons
    const line = (label, ...btns) => grp(label, h('div', { class: 'btnrow tight' }, ...btns));
    const patternPart = () => ui().section(null, sel.length === 1 ? patternBlock() : null, repeatBlock());
    if (opts.part === 'pattern') return ui().section(null, sel.length === 1 ? patternBlock() : null);
    const rows = [
      line(t('turn_flip'), ib('rotl', t('rotate_left'), () => turn('rl')), ib('rotr', t('rotate_right'), () => turn('rr')), ib('fliph', t('flip_h'), () => turn('fh')), ib('flipv', t('flip_v'), () => turn('fv'))),
      line(t('layers'), ib('front', t('bring_front'), front), ib('moveup', t('bring_forward'), fwd), ib('movedown', t('send_backward'), bwd), ib('back2', t('send_back'), back)),
      line(t('align'), ib('alignL', t('align_left'), () => align('l')), ib('alignCx', t('align_center'), () => align('c')), ib('alignR', t('align_right'), () => align('r')),
        ib('alignT', t('align_top'), () => align('t')), ib('alignM', t('align_middle'), () => align('m')), ib('alignB', t('align_bottom'), () => align('b'))),
      line(t('distribute'), ib('distH', t('distribute_h'), () => distribute(true)), ib('distV', t('distribute_v'), () => distribute(false))),
      opts.merge || sel.length > 1 ? mergeBlock(sel) : null,
    ];
    if (opts.part === 'arrange') return ui().section(null, ...rows, grp(t('repeat'), repeatBlock()));
    return ui().section(t('arrange'), ...rows, patternPart());
  };

  PV.oe = OE;
})();
