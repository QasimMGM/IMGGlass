// Vector objects drawn on top of the image: shapes, arrows, pen paths, text, emoji, badges, images
(function () {
  const U = PV.util;
  const O = {};
  const mctx = U.makeCanvas(4, 4).getContext('2d');
  const RTL_RE = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

  O.FONTS = ['Segoe UI', 'Tahoma', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Calibri', 'Courier New', 'Impact',
    'Comic Sans MS', 'Traditional Arabic', 'Simplified Arabic', 'Arabic Typesetting'];

  O.styleDefaults = () => ({
    fill: '#ffffff', stroke: '#000000', sw: 3, fillOn: true, strokeOn: true, dash: 'solid', opacity: 1,
    shadow: false, shBlur: 8, shDx: 3, shDy: 3, shColor: '#000000', blur: 0,
    gradient: false, g2: '#ff5a5f', gAngle: 0, gType: 'linear', gstops: null,
  });

  // ---------- matrix helpers: [a b c d e f], x' = a x + c y + e ----------
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  O.apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  O.invert = (m) => {
    const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
    const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  };

  O.pivot = (o) => (o.pivot ? o.pivot : [o.x + o.w / 2, o.y + o.h / 2]);
  O.linear = (o) => {
    const r = U.rad(o.rot || 0);
    const R = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
    const K = [1, Math.tan(U.rad(o.sky || 0)), Math.tan(U.rad(o.skx || 0)), 1, 0, 0];
    const F = [o.flx ? -1 : 1, 0, 0, o.fly ? -1 : 1, 0, 0];
    return mul(mul(R, K), F);
  };
  O.matrix = (o) => {
    const L = O.linear(o);
    const [px, py] = O.pivot(o);
    return [L[0], L[1], L[2], L[3],
      (o.tx || 0) + px - (L[0] * px + L[2] * py),
      (o.ty || 0) + py - (L[1] * px + L[3] * py)];
  };
  O.corners = (o) => {
    const m = O.matrix(o);
    return [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]].map((p) => O.apply(m, p[0], p[1]));
  };
  O.aabb = (o) => {
    const c = O.corners(o);
    const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };

  // ---------- creation ----------
  O.make = (type, props) => Object.assign({
    id: U.uid(), type, x: 0, y: 0, w: 10, h: 10, rot: 0, skx: 0, sky: 0, tx: 0, ty: 0, pivot: null,
  }, O.styleDefaults(), JSON.parse(JSON.stringify(TYPE_DEFAULTS[type] || {})), props || {});

  const TYPE_DEFAULTS = {
    rect: { radius: 0 },
    compound: { rings: [] },
    ellipse: { hole: 0, s1: 0, s2: 360 },
    polygon: { sides: 5, star: false, inner: 0.45 },
    arc: { a1: 200, a2: 340, mode: 'open' },
    line: { pts: [[0, 0], [10, 10]], fillOn: false },
    arrow: { pts: [[0, 0], [10, 10]], head: 'single', fillOn: false },
    pen: { anchors: [], closed: false },
    free: { pts: [], fillOn: false },
    text: {
      text: '', font: 'Segoe UI', size: 32, bold: false, italic: false, underline: false, align: 'start', dir: 'auto',
      lh: 1.3, pad: 6, bgOn: false, bg: '#000000', fill: '#ffffff', strokeOn: false, stroke: '#000000', sw: 2,
      // text box: 'none' | 'rect' | 'round' | 'ellipse', its border, and pointer arms (callouts) with base points on the outline
      box: 'none', boxR: 24, bline: true, bcol: '#1a1a1a', bsw: 3, arms: [null, null],
    },
    table: {
      rows: 3, cols: 3, cells: [['', '', ''], ['', '', ''], ['', '', '']], font: 'Segoe UI', size: 22, lh: 1.3, pad: 8,
      fill: '#ffffff', stroke: '#ffffff', sw: 2, strokeOn: true, fillOn: true, bg: '#1c2230', hbg: '#2f7df6', header: true,
      dir: 'auto', align: 'start', bold: false, italic: false,
    },
    emoji: { ch: '😀' },
    lens: { mag: 2.5, sx: 0, sy: 0, aw: 45 },
    fx: { mode: 'blur', amt: 12, shape: 'rect' },
    spot: { dim: 65, shape: 'rect', feather: 0 },
    brace: { style: 'curly', fillOn: false },
    mark: { kind: 'check', ring: false, fillOn: false },
    cloud: { bumps: 8, pf: 18 },
    wave: { per: 3, style: 'wave', fillOn: false },
    scale: { segs: 4, unit: 'px', dec: 0, fs: 22, k: 1, ulabel: '' },
    grid: { cols: 4, rows: 4, fillOn: false },
    pbar: { val: 65, round: true, txt: true, track: '#d9dde5' },
    spiral: { turns: 4, a1: 0, a2: 360, fillOn: false },
    polar: { rings: 5, spokes: 8, a1: 0, a2: 360, fillOn: false },
    cog: { teeth: 12, holeP: 30, rootP: 78, tipP: 35, gapP: 30 },
    qr: { text: 'IMGGlass', ec: 'M', qm: 2, qfg: '#000000', qbg: '#ffffff', bgOn: true },
    badge: { n: 1, fill: '#e5484d', stroke: '#ffffff', sw: 2 },
    mouse: { click: 'left', fill: '#ffd43b', stroke: '#e5484d', sw: 3 },
    image: { img: null, radius: 0, strokeOn: false, shadow: false },
  };

  O.clone = (o) => {
    const { img, ...rest } = o;
    const c = JSON.parse(JSON.stringify(rest));
    if (img !== undefined) c.img = img;
    return c;
  };
  O.cloneAll = (list) => list.map(O.clone);

  // ---------- text layout ----------
  O.textDir = (o) => (o.dir === 'rtl' || (o.dir !== 'ltr' && RTL_RE.test(o.text || '')) ? 'rtl' : 'ltr');
  O.fontStr = (o) => `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${o.size}px "${o.font}", "Segoe UI", Tahoma, Arial, sans-serif`;

  // an oval text box keeps the words away from its curved sides
  const oval = (o) => o.box === 'ellipse' || o.box === 'cloud';
  O.textInset = (o) => (oval(o) ? o.w * 0.13 : 0);

  // ----- text box: outline point for a base position given as fractions of the box, and the arms in object space -----
  O.boxSnap = (o, fx, fy) => {
    const w = o.w, h = o.h;
    let px = fx * w, py = fy * h;
    if (oval(o)) {
      let dx = (px - w / 2) / (w / 2), dy = (py - h / 2) / (h / 2);
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      px = w / 2 + (w / 2) * dx; py = h / 2 + (h / 2) * dy;
    } else {
      px = U.clamp(px, 0, w); py = U.clamp(py, 0, h);
      const dl = [px, w - px, py, h - py], m = Math.min(...dl), i = dl.indexOf(m);
      if (i === 0) px = 0; else if (i === 1) px = w; else if (i === 2) py = 0; else py = h;
    }
    return [px / (w || 1), py / (h || 1), o.x + px, o.y + py];
  };
  // the two "dormant" green dots of a text box sit on the bottom edge; dragging one outwards turns it into an arm
  O.armSlot = (o, i) => { const s = O.boxSnap(o, i === 0 ? 0.28 : 0.72, 1); return { f: [s[0], s[1]], p: [s[2], s[3]] }; };
  O.insideBox = (o, x, y, margin) => {
    const m = margin || 0;
    if (oval(o)) { const dx = (x - (o.x + o.w / 2)) / (o.w / 2 + m || 1), dy = (y - (o.y + o.h / 2)) / (o.h / 2 + m || 1); return dx * dx + dy * dy <= 1; }
    return x >= o.x - m && x <= o.x + o.w + m && y >= o.y - m && y <= o.y + o.h + m;
  };
  O.armPts = (o, arm) => {
    const a = O.boxSnap(o, arm.a[0], arm.a[1]), b = O.boxSnap(o, arm.b[0], arm.b[1]);
    return { a: [a[2], a[3]], b: [b[2], b[3]], t: [o.x + arm.t[0], o.y + arm.t[1]] };
  };
  O.boxPath = (ctx, o) => {
    if (o.box === 'cloud') {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rx = Math.abs(o.w / 2), ry = Math.abs(o.h / 2), n = 9, pf = 0.14, ri = 1 - pf;
      const P = (a, f) => [cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f];
      let p = P(-Math.PI / 2, ri); ctx.moveTo(p[0], p[1]);
      for (let i = 1; i <= n; i++) {
        const a0 = -Math.PI / 2 + ((i - 1) / n) * Math.PI * 2, a1 = -Math.PI / 2 + (i / n) * Math.PI * 2;
        const c = P((a0 + a1) / 2, ri + pf * 1.9), e = P(a1, ri);
        ctx.quadraticCurveTo(c[0], c[1], e[0], e[1]);
      }
      ctx.closePath();
    } else if (o.box === 'ellipse') ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2);
    else if (o.box === 'round') ctx.roundRect(o.x, o.y, o.w, o.h, Math.min(o.boxR, o.w / 2, o.h / 2));
    else ctx.rect(o.x, o.y, o.w, o.h);
  };

  O.layoutText = (o, ctx) => {
    ctx = ctx || mctx;
    ctx.save();
    ctx.font = O.fontStr(o);
    const maxW = Math.max(10, o.w - 2 * o.pad - 2 * O.textInset(o));
    const lines = [];
    const paras = String(o.text || '').split('\n');
    for (const para of paras) {
      if (para === '') { lines.push({ text: '', w: 0 }); continue; }
      const words = para.split(' ');
      let cur = '';
      const pushLine = (s) => lines.push({ text: s, w: ctx.measureText(s).width });
      for (const wd of words) {
        const test = cur ? cur + ' ' + wd : wd;
        if (ctx.measureText(test).width <= maxW || !cur) {
          if (!cur && ctx.measureText(wd).width > maxW) {
            // very long word: break by characters
            let piece = '';
            for (const ch of wd) {
              if (ctx.measureText(piece + ch).width > maxW && piece) { pushLine(piece); piece = ch; } else piece += ch;
            }
            cur = piece;
          } else cur = test;
        } else { pushLine(cur); cur = wd; }
      }
      pushLine(cur);
    }
    ctx.restore();
    const lh = o.size * o.lh;
    const content = Math.max(lh, lines.length * lh);
    o.h = Math.max((oval(o) ? content * 1.3 : content) + 2 * o.pad, o.box && o.box !== 'none' ? (o.minH || 0) : 0);
    return { lines, lh, oy: (o.h - 2 * o.pad - lines.length * lh) / 2 };
  };

  // ---------- drawing ----------
  function dashFor(o) {
    if (o.dash === 'dash') return [o.sw * 3, o.sw * 2];
    if (o.dash === 'dot') return [0.1, o.sw * 2];
    return [];
  }

  const hex2rgb = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => { const [r, g, b] = hex2rgb(c); return `rgba(${r},${g},${b},${a})`; };
  O.rgba = rgba;
  // stops of a gradient: [{p, c, a, m}] (position 0..1, colour, opacity, midpoint to the next stop)
  O.gradStops = (o) => {
    if (o.gstops && o.gstops.length >= 2) return o.gstops.slice().sort((x, y) => x.p - y.p);
    return [{ p: 0, c: o.fill, a: 1, m: 0.5 }, { p: 1, c: o.g2, a: 1, m: 0.5 }];
  };
  // adds every stop to a canvas gradient, expanding midpoints into a few helper stops
  O.addStops = (g, stops) => {
    const lerp = (a, b, k) => a + (b - a) * k;
    stops.forEach((s, i) => {
      g.addColorStop(U.clamp(s.p, 0, 1), rgba(s.c, s.a));
      const n = stops[i + 1];
      if (!n) return;
      const m = U.clamp(s.m == null ? 0.5 : s.m, 0.05, 0.95);
      if (Math.abs(m - 0.5) < 0.001) return;
      const pw = Math.log(0.5) / Math.log(m);
      const c1 = hex2rgb(s.c), c2 = hex2rgb(n.c);
      for (let k = 1; k < 8; k++) {
        const x = k / 8, y = Math.pow(x, pw);
        g.addColorStop(U.clamp(lerp(s.p, n.p, x), 0, 1), `rgba(${Math.round(lerp(c1[0], c2[0], y))},${Math.round(lerp(c1[1], c2[1], y))},${Math.round(lerp(c1[2], c2[2], y))},${lerp(s.a, n.a, y)})`);
      }
    });
  };
  O.makeGradient = (ctx, o) => {
    const a = U.rad(o.gAngle || 0), cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    let g;
    if (o.gType === 'radial') g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(o.w, o.h) / 2 || 1);
    else {
      const len = (Math.abs(o.w * Math.cos(a)) + Math.abs(o.h * Math.sin(a))) / 2 || 1;
      g = ctx.createLinearGradient(cx - Math.cos(a) * len, cy - Math.sin(a) * len, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    }
    O.addStops(g, O.gradStops(o));
    return g;
  };

  function paintStyle(ctx, o) {
    let fs = o.fill;
    if (o.gradient) fs = O.makeGradient(ctx, o);
    ctx.fillStyle = fs;
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = o.sw;
    ctx.lineJoin = 'round';
    ctx.lineCap = o.dash === 'dot' ? 'round' : 'butt';
    ctx.setLineDash(dashFor(o));
  }

  function finish(ctx, o, fillable = true) {
    if (fillable && o.fillOn) ctx.fill();
    if (o.strokeOn && o.sw > 0) ctx.stroke();
  }

  // points of the sampled / compound polygon shapes, always fitted to the object's box
  function fitTo(pts, o) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    const sx = o.w / ((x1 - x0) || 1), sy = o.h / ((y1 - y0) || 1);
    return pts.map((p) => [o.x + (p[0] - x0) * sx, o.y + (p[1] - y0) * sy]);
  }
  // bent block arrow: the centre line is a quadratic curve (start, control point, end) like the Line tool's bend.
  // bb = how far the control point lies above / below the straight line, bbs = how far it slides toward the tail / head.
  function barrowBend(o, pts, cx, cy) {
    const bb = Math.max(-100, Math.min(100, o.bb || 0)) / 100, bs = Math.max(-0.6, Math.min(0.6, o.bbs || 0));
    const x0 = o.x, x1 = o.x + o.w, C = [cx + bs * o.w, cy - bb * o.h];
    const bz = (t) => { const u = 1 - t; return [u * u * x0 + 2 * u * t * C[0] + t * t * x1, u * u * cy + 2 * u * t * C[1] + t * t * cy]; };
    const NS = 120, cum = [0], smp = [bz(0)];
    for (let i = 1; i <= NS; i++) { const q = bz(i / NS); smp.push(q); cum.push(cum[i - 1] + Math.hypot(q[0] - smp[i - 1][0], q[1] - smp[i - 1][1])); }
    const tot = cum[NS] || 1;
    const at = (f) => {   // point and unit normal at the fraction f of the curve's length
      const L = Math.max(0, Math.min(1, f)) * tot; let i = 1; while (i < NS && cum[i] < L) i++;
      const sg = cum[i] - cum[i - 1] || 1, k = (L - cum[i - 1]) / sg, a = smp[i - 1], b = smp[i];
      const tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1;
      return [a[0] + tx * k, a[1] + ty * k, -ty / tl, tx / tl];
    };
    const dense = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], n = 14;
      for (let k = 0; k < n; k++) dense.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
    }
    const warp = (p) => { const r = at((p[0] - x0) / (o.w || 1)), v = p[1] - cy; return [r[0] + v * r[2], r[1] + v * r[3]]; };
    const bent = dense.map(warp);
    return { pts: bent };
  }
  // where the middle of the bent block arrow's centre line lies (local coordinates): the bend handle sits beside it
  O.barrowMid = (o) => [o.x + o.w / 2 + 0.5 * Math.max(-0.6, Math.min(0.6, o.bbs || 0)) * o.w, o.y + o.h / 2 - 0.5 * (Math.max(-100, Math.min(100, o.bb || 0)) / 100) * o.h];
  function shapePts(o) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, N = 96;
    if (o.shape === 'heart') {
      const pts = [];
      for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2; pts.push([16 * Math.pow(Math.sin(t), 3), -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); }
      return fitTo(pts, o);
    }
    if (o.shape === 'flower') {
      const n = Math.max(3, Math.round(o.n || 8)), dep = Math.max(0.05, Math.min(0.95, (o.dep == null ? 45 : o.dep) / 100)), pts = [];
      for (let i = 0; i < 240; i++) { const t = (i / 240) * Math.PI * 2, r = 1 - dep + dep * Math.abs(Math.cos((n * t) / 2)); pts.push([Math.cos(t - Math.PI / 2) * r, Math.sin(t - Math.PI / 2) * r]); }
      return fitTo(pts, o);
    }
    if (o.shape === 'crescent') {
      const r2 = Math.max(0.5, Math.min(1, (o.ir == null ? 85 : o.ir) / 100));
      let d = (o.cut == null ? 40 : o.cut) / 100;
      d = Math.max(Math.abs(1 - r2) + 0.03, Math.min(1 + r2 - 0.03, Math.max(0.05, d)));
      const x0 = (1 - r2 * r2 + d * d) / (2 * d), y0 = Math.sqrt(Math.max(0, 1 - x0 * x0));
      const th = Math.atan2(y0, x0), pts = [];
      const M = 64;
      for (let i = 0; i <= M; i++) { const a = th + ((Math.PI * 2 - 2 * th) * i) / M; pts.push([Math.cos(a), Math.sin(a)]); }
      const as = Math.atan2(-y0, x0 - d), ae = Math.atan2(y0, x0 - d) - Math.PI * 2;
      for (let i = 1; i < M; i++) { const a = as + ((ae - as) * i) / M; pts.push([d + Math.cos(a) * r2, Math.sin(a) * r2]); }
      return fitTo(pts, o);
    }
    if (o.shape === 'plus') {
      const tv = Math.max(0.1, Math.min(0.9, (o.thv == null ? (o.th == null ? 34 : o.th) : o.thv) / 100)), thh = Math.max(0.1, Math.min(0.9, (o.thh == null ? (o.th == null ? 34 : o.th) : o.thh) / 100)), aw = o.w * tv, ah = o.h * thh;
      const x = o.x, y = o.y, X = o.x + o.w, Y = o.y + o.h, l = cx - aw / 2, r = cx + aw / 2, t = cy - ah / 2, b = cy + ah / 2;
      return [[l, y], [r, y], [r, t], [X, t], [X, b], [r, b], [r, Y], [l, Y], [l, b], [x, b], [x, t], [l, t]];
    }
    // block arrow (pointing right; rotate the object to turn it); head length hl, head height hw, optional bend bb
    const bw = Math.max(0.1, Math.min(0.95, (o.bw == null ? 50 : o.bw) / 100)), hl = Math.max(0.1, Math.min(0.8, (o.hl == null ? 45 : o.hl) / 100));
    const hh = (o.h * Math.max(0.2, Math.min(1, (o.hw == null ? 100 : o.hw) / 100))) / 2;
    const sh = Math.min(hh, (o.h * bw) / 2), hlen = Math.min(o.w * hl, o.w * (o.dbl ? 0.5 : 1)), x = o.x, y = cy - hh, X = o.x + o.w, Y = cy + hh;
    let pts = o.dbl
      ? [[x, cy], [x + hlen, y], [x + hlen, cy - sh], [X - hlen, cy - sh], [X - hlen, y], [X, cy], [X - hlen, Y], [X - hlen, cy + sh], [x + hlen, cy + sh], [x + hlen, Y]]
      : [[x, cy - sh], [X - hlen, cy - sh], [X - hlen, y], [X, cy], [X - hlen, Y], [X - hlen, cy + sh], [x, cy + sh]];
    const bb = Math.max(-100, Math.min(100, o.bb || 0)) / 100, bs = Math.max(-0.6, Math.min(0.6, o.bbs || 0));
    if (bb || bs) return barrowBend(o, pts, cx, cy).pts;
    return pts;
  }

  function polyPoints(o) {
    if (o.shape === 'trap') {
      const tw = o.w * Math.max(0, Math.min(1, o.top == null ? 0.6 : o.top));
      const slack = (o.w - tw) / 2, l = o.x + slack + (o.skew || 0) / 100 * slack;
      return [[l, o.y], [l + tw, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
    }
    if (o.shape === 'heart' || o.shape === 'crescent' || o.shape === 'flower' || o.shape === 'plus' || o.shape === 'barrow') return shapePts(o);
    if (o.shape === 'tri') {
      const g = Math.max(-100, Math.min(100, o.ax || 0)) / 100;
      return [[o.x + o.w / 2 + g * o.w / 2, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
    }
    if (o.shape === 'rhomb') {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, g = (v) => Math.max(-90, Math.min(90, v || 0)) / 100;
      return [[cx + g(o.ax) * o.w / 2, o.y], [o.x + o.w, cy + g(o.rv) * o.h / 2], [cx, o.y + o.h], [o.x, cy + g(o.lv) * o.h / 2]];
    }
    if (o.shape === 'para') {
      const d = Math.abs(o.skew == null ? 30 : o.skew) / 100 * o.w;
      return (o.skew == null ? 30 : o.skew) >= 0
        ? [[o.x + d, o.y], [o.x + o.w, o.y], [o.x + o.w - d, o.y + o.h], [o.x, o.y + o.h]]
        : [[o.x, o.y], [o.x + o.w - d, o.y], [o.x + o.w, o.y + o.h], [o.x + d, o.y + o.h]];
    }
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rx = o.w / 2, ry = o.h / 2;
    const pts = [];
    const n = Math.max(3, o.sides | 0);
    const total = o.star ? n * 2 : n;
    for (let i = 0; i < total; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / total;
      const k = o.star && i % 2 === 1 ? o.inner : 1;
      pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
    }
    return pts;
  }

  O.polyPoints = polyPoints;
  const ROUNDABLE = (o) => !o.shape || o.shape === 'tri' || o.shape === 'trap' || o.shape === 'para' || o.shape === 'rhomb';
  O.roundable = ROUNDABLE;
  // radius of every corner of a polygon-like shape (own radii for the 4-corner shapes, outer/inner for stars, one for the rest)
  O.cornerRadii = (o, n) => {
    if (o.shape === 'trap' || o.shape === 'para' || o.shape === 'rhomb') return o.rr ? o.rr : new Array(n).fill(o.crn || 0);
    if (o.star) return Array.from({ length: n }, (_, i) => (i % 2 ? o.ri : o.ro) || 0);
    return new Array(n).fill(o.crn || 0);
  };
  function roundedPath(ctx, pts, rad) {
    const n = pts.length;
    const rs = pts.map((v, i) => {
      const r = rad[i] || 0;
      if (r <= 0) return 0;
      const p = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
      const ax = p[0] - v[0], ay = p[1] - v[1], bx = q[0] - v[0], by = q[1] - v[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (!la || !lb) return 0;
      const th = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)))), tn = Math.tan(th / 2);
      return tn < 1e-6 ? 0 : Math.min(r, (Math.min(la, lb) / 2) * tn);
    });
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m0 = mid(pts[n - 1], pts[0]);
    ctx.moveTo(m0[0], m0[1]);
    pts.forEach((v, i) => { const m = mid(v, pts[(i + 1) % n]); ctx.arcTo(v[0], v[1], m[0], m[1], rs[i]); });
    ctx.closePath();
  }

  function penPath(ctx, o) {
    const a = o.anchors;
    if (!a.length) return;
    ctx.moveTo(o.x + a[0].x, o.y + a[0].y);
    const seg = (p, q) => ctx.bezierCurveTo(
      o.x + p.x + p.o[0], o.y + p.y + p.o[1], o.x + q.x + q.i[0], o.y + q.y + q.i[1], o.x + q.x, o.y + q.y);
    for (let i = 0; i < a.length - 1; i++) seg(a[i], a[i + 1]);
    if (o.closed && a.length > 1) { seg(a[a.length - 1], a[0]); ctx.closePath(); }
  }

  function freePath(ctx, o) {
    const p = o.pts;
    if (!p.length) return;
    ctx.moveTo(o.x + p[0][0], o.y + p[0][1]);
    if (p.length < 3) { p.forEach((q) => ctx.lineTo(o.x + q[0], o.y + q[1])); return; }
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      ctx.quadraticCurveTo(o.x + p[i][0], o.y + p[i][1], o.x + mx, o.y + my);
    }
    const l = p[p.length - 1];
    ctx.lineTo(o.x + l[0], o.y + l[1]);
  }

  function drawArrow(ctx, o) {
    const p0 = [o.x + o.pts[0][0], o.y + o.pts[0][1]], p1 = [o.x + o.pts[1][0], o.y + o.pts[1][1]];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const hs = Math.min(len * 0.6, Math.max(10, o.sw * 4.5) * (o.hsc || 1));
    ctx.strokeStyle = o.stroke; ctx.fillStyle = o.stroke;
    if (o.head === 'block') {
      const sw = Math.max(8, o.sw * 3), hw = sw * 1.2;
      const hl = Math.min(len * 0.6, hw * 1.4);
      ctx.fillStyle = o.fill; ctx.strokeStyle = o.stroke;
      ctx.beginPath();
      ctx.moveTo(p0[0] + nx * sw / 2, p0[1] + ny * sw / 2);
      ctx.lineTo(p1[0] - ux * hl + nx * sw / 2, p1[1] - uy * hl + ny * sw / 2);
      ctx.lineTo(p1[0] - ux * hl + nx * hw, p1[1] - uy * hl + ny * hw);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p1[0] - ux * hl - nx * hw, p1[1] - uy * hl - ny * hw);
      ctx.lineTo(p1[0] - ux * hl - nx * sw / 2, p1[1] - uy * hl - ny * sw / 2);
      ctx.lineTo(p0[0] - nx * sw / 2, p0[1] - ny * sw / 2);
      ctx.closePath();
      if (o.fillOn) ctx.fill();
      if (o.strokeOn && o.sw > 0) ctx.stroke();
      return;
    }
    // end tangents: a straight arrow has one direction; a bent one (o.bend) follows its curve
    const bend = o.bend || 0, bsk = o.bsk || 0;
    const C = bend || bsk ? [(p0[0] + p1[0]) / 2 + nx * bend * len + ux * bsk * len, (p0[1] + p1[1]) / 2 + ny * bend * len + uy * bsk * len] : null;
    const dirTo = (from, to) => { const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [(to[0] - from[0]) / l, (to[1] - from[1]) / l]; };
    const d1 = C ? dirTo(C, p1) : [ux, uy], d0 = C ? dirTo(C, p0) : [-ux, -uy]; // outward directions at the two ends
    const tri = (tip, d) => {
      const px = -d[1], py = d[0];
      ctx.beginPath();
      ctx.moveTo(tip[0], tip[1]);
      ctx.lineTo(tip[0] - d[0] * hs + px * hs * (o.hwr || 0.45), tip[1] - d[1] * hs + py * hs * (o.hwr || 0.45));
      ctx.lineTo(tip[0] - d[0] * hs - px * hs * (o.hwr || 0.45), tip[1] - d[1] * hs - py * hs * (o.hwr || 0.45));
      ctx.closePath();
      ctx.fill();
    };
    const open = (tip, d) => {
      const px = -d[1], py = d[0];
      ctx.beginPath();
      ctx.moveTo(tip[0] - d[0] * hs + px * hs * (o.hwr || 0.5), tip[1] - d[1] * hs + py * hs * (o.hwr || 0.5));
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(tip[0] - d[0] * hs - px * hs * (o.hwr || 0.5), tip[1] - d[1] * hs - py * hs * (o.hwr || 0.5));
      ctx.stroke();
    };
    const filled = o.head === 'single' || o.head === 'double';
    const trim = filled ? hs * 0.8 : 0;
    const a = [p0[0] - (o.head === 'double' ? d0[0] * trim : 0), p0[1] - (o.head === 'double' ? d0[1] * trim : 0)];
    const b = [p1[0] - d1[0] * trim, p1[1] - d1[1] * trim];
    ctx.beginPath(); ctx.moveTo(a[0], a[1]);
    if (C) ctx.quadraticCurveTo(C[0], C[1], b[0], b[1]); else ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (o.head === 'none') return;
    if (filled) { tri(p1, d1); if (o.head === 'double') tri(p0, d0); } else { open(p1, d1); if (o.head === 'openboth') open(p0, d0); }
  }

  // ---- dimension line: arrows at both ends, end ticks, and the measured length written along it ----
  const DIM_PX = { px: 1, mm: 25.4 / 96, cm: 2.54 / 96, in: 1 / 96 };
  O.dimAngle = (o) => {
    const A = o.pts[0], V = o.pts[1], B = o.pts[2];
    let d = Math.abs(Math.atan2(A[1] - V[1], A[0] - V[0]) - Math.atan2(B[1] - V[1], B[0] - V[0]));
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  };
  O.lenText = (o, len) => {
    const unit = o.unit || 'px';
    const k = unit === 'custom' ? (o.k || 1) : DIM_PX[unit] || 1;
    const dec = Math.max(0, Math.min(4, o.dec == null ? 0 : o.dec | 0));
    const lab = unit === 'custom' ? (o.ulabel || '') : unit;
    return (len * k).toFixed(dec) + (lab ? ' ' + lab : '');
  };
  O.contrast = (col) => {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(col || '#000'));
    const lum = m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) : 0;
    return lum > 150 ? '#000000' : '#ffffff';
  };
  O.dimText = (o) => {
    if (o.pts.length === 3) return (O.dimAngle(o) * 180 / Math.PI).toFixed(Math.max(0, Math.min(4, o.dec == null ? 0 : o.dec | 0))) + '°';
    const len = Math.hypot(o.pts[1][0] - o.pts[0][0], o.pts[1][1] - o.pts[0][1]);
    const unit = o.unit || 'px';
    const k = unit === 'custom' ? (o.k || 1) : DIM_PX[unit] || 1;
    const dec = Math.max(0, Math.min(4, o.dec == null ? 0 : o.dec | 0));
    const lab = unit === 'custom' ? (o.ulabel || '') : unit;
    return (len * k).toFixed(dec) + (lab ? ' ' + lab : '');
  };
  // text plate shared by linear and angle dimensions: drawn at (x, y) rotated by ang (kept upright)
  function dimLabel(ctx, o, x, y, ang, txt, lift) {
    const fs = Math.max(6, o.fs || 28);
    if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang);
    ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(txt).width;
    const py = lift ? -(fs * 0.5 + Math.max(4, o.sw) + 4) : 0;
    if (o.plate !== false) {
      ctx.fillStyle = o.stroke;
      ctx.beginPath(); ctx.roundRect(-tw / 2 - fs * 0.35, py - fs * 0.65, tw + fs * 0.7, fs * 1.3, fs * 0.3); ctx.fill();
    }
    let tc = o.tcol;
    if (!tc) {
      const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(o.stroke || '#000'));
      const lum = m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) : 0;
      tc = lum > 150 ? '#000000' : '#ffffff';
    }
    ctx.fillStyle = tc; ctx.direction = 'ltr';
    ctx.fillText(txt, 0, py);
    ctx.restore();
  }
  function drawAngleDim(ctx, o) {
    const P = o.pts.map((p) => [o.x + p[0], o.y + p[1]]);
    const [A, V, B] = P;
    const la = Math.hypot(A[0] - V[0], A[1] - V[1]), lb = Math.hypot(B[0] - V[0], B[1] - V[1]);
    if (la < 2 || lb < 2) return;
    ctx.strokeStyle = o.stroke; ctx.fillStyle = o.stroke; ctx.setLineDash([]); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(V[0], V[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    const a1 = Math.atan2(A[1] - V[1], A[0] - V[0]), a2 = Math.atan2(B[1] - V[1], B[0] - V[0]);
    let diff = a2 - a1; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
    const r = Math.min(la, lb) * 0.55;
    ctx.beginPath(); ctx.arc(V[0], V[1], r, a1, a1 + diff, diff < 0); ctx.stroke();
    // small arrow heads on the arc ends
    const hs = Math.min(r * 0.4, Math.max(8, o.sw * 4));
    [[a1, diff >= 0 ? 1 : -1], [a1 + diff, diff >= 0 ? -1 : 1]].forEach(([a, dir]) => {
      const tx = V[0] + Math.cos(a) * r, ty = V[1] + Math.sin(a) * r;
      const tx2 = -Math.sin(a) * dir, ty2 = Math.cos(a) * dir; // tangent pointing away from the arc
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.lineTo(tx + tx2 * hs + Math.cos(a) * hs * 0.32, ty + ty2 * hs + Math.sin(a) * hs * 0.32);
      ctx.lineTo(tx + tx2 * hs - Math.cos(a) * hs * 0.32, ty + ty2 * hs - Math.sin(a) * hs * 0.32);
      ctx.closePath(); ctx.fill();
    });
    const mid = a1 + diff / 2, fs = Math.max(6, o.fs || 28);
    dimLabel(ctx, o, V[0] + Math.cos(mid) * (r + fs * 1.1), V[1] + Math.sin(mid) * (r + fs * 1.1), 0, O.dimText(o), false);
  }
  function drawDim(ctx, o) {
    if (o.pts.length === 3) { drawAngleDim(ctx, o); return; }
    const p0 = [o.x + o.pts[0][0], o.y + o.pts[0][1]], p1 = [o.x + o.pts[1][0], o.y + o.pts[1][1]];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const hs = Math.min(len * 0.45, Math.max(9, o.sw * 4.5));
    ctx.strokeStyle = o.stroke; ctx.fillStyle = o.stroke;
    ctx.setLineDash([]); ctx.lineCap = 'butt';
    const ext = Math.max(0, o.ext == null ? 24 : o.ext) / 2;
    ctx.beginPath(); ctx.moveTo(p0[0] + ux * hs * 0.8, p0[1] + uy * hs * 0.8); ctx.lineTo(p1[0] - ux * hs * 0.8, p1[1] - uy * hs * 0.8); ctx.stroke();
    if (ext > 0) {
      ctx.beginPath();
      [p0, p1].forEach((p) => { ctx.moveTo(p[0] - nx * ext, p[1] - ny * ext); ctx.lineTo(p[0] + nx * ext, p[1] + ny * ext); });
      ctx.stroke();
    }
    const tri = (tip, dir) => {
      ctx.beginPath(); ctx.moveTo(tip[0], tip[1]);
      ctx.lineTo(tip[0] - dir * ux * hs + nx * hs * 0.32, tip[1] - dir * uy * hs + ny * hs * 0.32);
      ctx.lineTo(tip[0] - dir * ux * hs - nx * hs * 0.32, tip[1] - dir * uy * hs - ny * hs * 0.32);
      ctx.closePath(); ctx.fill();
    };
    tri(p1, 1); tri(p0, -1);
    // the text, kept upright, centred above the line
    const fs = Math.max(6, o.fs || 28);
    const txt = O.dimText(o);
    let ang = Math.atan2(dy, dx);
    if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
    ctx.save();
    ctx.translate((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
    ctx.rotate(ang);
    ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(txt).width;
    const py = -(fs * 0.5 + Math.max(4, o.sw) + 4);
    if (o.plate !== false) {
      ctx.fillStyle = o.stroke;
      ctx.beginPath(); ctx.roundRect(-tw / 2 - fs * 0.35, py - fs * 0.65, tw + fs * 0.7, fs * 1.3, fs * 0.3); ctx.fill();
    }
    let tc = o.tcol;
    if (!tc) { // automatic: dark text on a light plate, light text on a dark plate
      const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(o.stroke || '#000'));
      const lum = m ? (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) : 0;
      tc = lum > 150 ? '#000000' : '#ffffff';
    }
    ctx.fillStyle = tc;
    ctx.direction = 'ltr';
    ctx.fillText(txt, 0, py);
    ctx.restore();
  }

  // ---- magnifier lens: a round window showing the picture (and everything below it) magnified around the tip of its pointed arm ----
  const lensGeom = (o) => {
    const rx = o.w / 2, ry = o.h / 2, cx = o.x + rx, cy = o.y + ry, rr = Math.min(rx, ry);
    const dx = o.sx - cx, dy = o.sy - cy, dist = Math.hypot(dx, dy);
    const ux = dist ? dx / dist : 1, uy = dist ? dy / dist : 0;
    const bw = Math.min(rr * 0.95, rr * Math.max(5, o.aw == null ? 45 : o.aw) / 100);
    return { cx, cy, rr, dist, ux, uy, nx: -uy, ny: ux, bw };
  };
  O.lensGeom = lensGeom;
  function drawLens(ctx, o, k) {
    const d = PV.state && PV.state.cur;
    if (!d || !(o.w > 1) || !(o.h > 1)) return;
    const mag = Math.max(1.1, o.mag || 2.5);
    const hw = o.w / 2 / mag, hh = o.h / 2 / mag;
    const G = lensGeom(o);
    ctx.save();
    ctx.setLineDash([]);
    // the pointed arm: from two points of the circle to the tip (the spot being magnified)
    if (G.dist > G.rr * 1.02) {
      const back = Math.sqrt(Math.max(0, G.rr * G.rr - G.bw * G.bw)) * 0.85;
      const bx = G.cx + G.ux * back, by = G.cy + G.uy * back;
      ctx.fillStyle = o.stroke;
      ctx.beginPath();
      ctx.moveTo(o.sx, o.sy);
      ctx.lineTo(bx + G.nx * G.bw, by + G.ny * G.bw);
      ctx.lineTo(bx - G.nx * G.bw, by - G.ny * G.bw);
      ctx.closePath(); ctx.fill();
    }
    // the magnified picture: base + every object below the lens
    const idx = d.objects.findIndex((q) => q.id === o.id);
    const tw = Math.max(2, Math.min(2048, Math.ceil(o.w * k))), th = Math.max(2, Math.min(2048, Math.ceil(o.h * k)));
    const tmp = U.makeCanvas(tw, th), t = tmp.getContext('2d');
    t.imageSmoothingQuality = 'high';
    const sc = tw / (hw * 2), sc2 = th / (hh * 2);
    t.setTransform(sc, 0, 0, sc2, -(o.sx - hw) * sc, -(o.sy - hh) * sc2);
    t.fillStyle = '#ffffff'; t.fillRect(-1e5, -1e5, 2e5, 2e5);
    t.drawImage(d.base, 0, 0);
    if (idx > 0) O.renderAll(t, d.objects.slice(0, idx), sc);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(G.cx, G.cy, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(tmp, o.x, o.y, o.w, o.h);
    ctx.restore();
    if (o.sw > 0) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.sw; ctx.beginPath(); ctx.ellipse(G.cx, G.cy, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  // ---- spiral / polar grid / cog / QR code ----
  const BOX = (o) => ({ cx: o.x + o.w / 2, cy: o.y + o.h / 2, rx: Math.abs(o.w / 2), ry: Math.abs(o.h / 2) });
  function drawSpiral(ctx, o) {
    const { cx, cy, rx, ry } = BOX(o);
    const turns = Math.max(1, o.turns || 4), a1 = o.a1 || 0;
    let last = (((o.a2 == null ? 360 : o.a2) - a1) % 360 + 360) % 360; if (last === 0) last = 360;
    const sweep = (turns - 1) * 360 + last;
    const N = Math.max(24, Math.ceil(sweep / 3));
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const tt = i / N, ang = U.rad(a1 + tt * sweep - 90);
      const x = cx + Math.cos(ang) * rx * tt, y = cy + Math.sin(ang) * ry * tt;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    finish(ctx, o, false);
  }
  function drawPolar(ctx, o) {
    const { cx, cy, rx, ry } = BOX(o);
    const rings = Math.max(1, o.rings || 5), spokes = Math.max(0, o.spokes == null ? 8 : o.spokes);
    const a1 = o.a1 || 0;
    let span = (((o.a2 == null ? 360 : o.a2) - a1) % 360 + 360) % 360; if (span === 0) span = 360;
    const full = span >= 359.99;
    ctx.beginPath();
    for (let i = 1; i <= rings; i++) {
      const f = i / rings;
      ctx.moveTo(cx + Math.cos(U.rad(a1 - 90)) * rx * f, cy + Math.sin(U.rad(a1 - 90)) * ry * f);
      ctx.ellipse(cx, cy, rx * f, ry * f, 0, U.rad(a1 - 90), U.rad(a1 - 90 + span));
    }
    const nl = spokes === 0 ? 0 : (full ? spokes : spokes + 1);
    for (let i = 0; i < nl; i++) {
      const ang = U.rad(a1 - 90 + (spokes ? (span * i) / spokes : 0));
      ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry);
    }
    finish(ctx, o, false);
  }
  function drawCog(ctx, o) {
    const { cx, cy, rx, ry } = BOX(o);
    const N = Math.max(3, Math.round(o.teeth || 12));
    const holeF = U.clamp((o.holeP == null ? 30 : o.holeP) / 100, 0, 0.95);
    const rootF = U.clamp((o.rootP == null ? 78 : o.rootP) / 100, 0.05, 0.98);
    const pitch = (Math.PI * 2) / N;
    const tipHalf = pitch * U.clamp((o.tipP == null ? 35 : o.tipP) / 100, 0, 1) / 2;
    const baseHalf = pitch * (1 - U.clamp((o.gapP == null ? 30 : o.gapP) / 100, 0, 1)) / 2;
    const pt = (a, f) => [cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f];
    ctx.beginPath();
    const tr = Math.max(0, o.tr || 0), gr = Math.max(0, o.gr || 0);
    const pts = [], rad = [];
    const add = (p, r) => { pts.push(p); rad.push(r || 0); };
    for (let i = 0; i < N; i++) {
      const phi = i * pitch - Math.PI / 2;
      add(pt(phi - baseHalf, rootF), gr); add(pt(phi - tipHalf, 1), tr); add(pt(phi + tipHalf, 1), tr); add(pt(phi + baseHalf, rootF), gr);
      // the bottom of the gap follows the root circle
      const from = phi + baseHalf, to = phi + pitch - baseHalf;
      const steps = Math.max(0, Math.ceil((to - from) / U.rad(gr > 0 ? 25 : 6)) - 1);
      for (let k2 = 1; k2 <= steps; k2++) add(pt(from + ((to - from) * k2) / (steps + 1), rootF), 0);
    }
    if (tr > 0 || gr > 0) roundedPath(ctx, pts, rad);
    else { pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); }
    if (holeF > 0 && holeF < rootF) { ctx.moveTo(cx + rx * holeF, cy); ctx.ellipse(cx, cy, rx * holeF, ry * holeF, 0, 0, Math.PI * 2, true); }
    ctx.lineJoin = 'round';
    finish(ctx, o);
  }
  const rcShape = (ctx, shape, x, y, w, h) => {
    ctx.beginPath();
    if (shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    else if (shape === 'round') ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.18);
    else ctx.rect(x, y, w, h);
  };
  // blur / pixelate / cover a region of the picture (and of the objects below it)
  function drawFx(ctx, o, k) {
    const d = PV.state && PV.state.cur;
    if (!d || !(o.w > 1) || !(o.h > 1)) return;
    if (o.mode === 'black') { rcShape(ctx, o.shape, o.x, o.y, o.w, o.h); ctx.fillStyle = o.fill; ctx.fill(); if (o.strokeOn && o.sw > 0) ctx.stroke(); return; }
    const idx = d.objects.findIndex((q) => q.id === o.id);
    const below = idx > 0 ? d.objects.slice(0, idx) : [];
    const amt = Math.max(1, o.amt || 12);
    const src = (x, y, w, h, sc) => {
      const tw = Math.max(1, Math.min(4096, Math.ceil(w * sc))), th = Math.max(1, Math.min(4096, Math.ceil(h * sc)));
      const c = U.makeCanvas(tw, th), t = c.getContext('2d');
      t.setTransform(tw / w, 0, 0, th / h, -x * (tw / w), -y * (th / h));
      t.fillStyle = '#ffffff'; t.fillRect(x - 1, y - 1, w + 2, h + 2);
      t.drawImage(d.base, 0, 0);
      if (below.length) O.renderAll(t, below, tw / w);
      return c;
    };
    ctx.save();
    rcShape(ctx, o.shape, o.x, o.y, o.w, o.h); ctx.clip();
    if (o.mode === 'pixel') {
      const bs = Math.max(2, amt), sw = Math.max(1, Math.ceil(o.w / bs)), sh = Math.max(1, Math.ceil(o.h / bs));
      const small = src(o.x, o.y, sw * bs, sh * bs, 1 / bs);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, o.x, o.y, sw * bs, sh * bs);
    } else {
      const m = Math.ceil(amt * 2.2);
      const c = src(o.x - m, o.y - m, o.w + 2 * m, o.h + 2 * m, k);
      ctx.filter = `blur(${amt * k}px)`;
      ctx.drawImage(c, o.x - m, o.y - m, o.w + 2 * m, o.h + 2 * m);
    }
    ctx.restore();
    if (o.strokeOn && o.sw > 0) { rcShape(ctx, o.shape, o.x, o.y, o.w, o.h); ctx.stroke(); }
  }
  // darken everything except one area
  function drawSpot(ctx, o, k) {
    const d = PV.state && PV.state.cur;
    const W = d ? d.w : 4000, H = d ? d.h : 4000, E = 6000;
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, (o.dim == null ? 65 : o.dim) / 100));
    if (o.feather > 0) ctx.filter = `blur(${o.feather * k}px)`;
    ctx.fillStyle = o.fill;
    ctx.beginPath(); ctx.rect(-E, -E, W + 2 * E, H + 2 * E);
    if (o.shape === 'ellipse') ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2);
    else if (o.shape === 'round') ctx.roundRect(o.x, o.y, o.w, o.h, Math.min(o.w, o.h) * 0.18);
    else ctx.rect(o.x, o.y, o.w, o.h);
    ctx.fill('evenodd');
    ctx.restore();
  }
  function drawBrace(ctx, o) {
    const { x, y, w, h } = o, cy = y + h / 2;
    ctx.beginPath();
    if (o.style === 'square') { ctx.moveTo(x + w, y); ctx.lineTo(x, y); ctx.lineTo(x, y + h); ctx.lineTo(x + w, y + h); }
    else if (o.style === 'round') ctx.ellipse(x + w, cy, Math.abs(w), Math.abs(h / 2), 0, Math.PI / 2, (3 * Math.PI) / 2);
    else {
      const q = Math.min(h * 0.18, w * 1.2), mx = x + w / 2;
      ctx.moveTo(x + w, y); ctx.quadraticCurveTo(mx, y, mx, y + q);
      ctx.lineTo(mx, cy - q); ctx.quadraticCurveTo(mx, cy, x, cy);
      ctx.quadraticCurveTo(mx, cy, mx, cy + q);
      ctx.lineTo(mx, y + h - q); ctx.quadraticCurveTo(mx, y + h, x + w, y + h);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    finish(ctx, o, false);
  }
  function drawMark(ctx, o) {
    const s = Math.min(o.w, o.h), x0 = o.x + (o.w - s) / 2, y0 = o.y + (o.h - s) / 2;
    const P = (u, v) => [x0 + u * s, y0 + v * s];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (o.ring) ctx.ellipse(x0 + s / 2, y0 + s / 2, s / 2, s / 2, 0, 0, Math.PI * 2);
    const q = o.ring ? 0.28 : 0.15;
    if (o.kind === 'cross') { let p = P(q, q); ctx.moveTo(p[0], p[1]); p = P(1 - q, 1 - q); ctx.lineTo(p[0], p[1]); p = P(1 - q, q); ctx.moveTo(p[0], p[1]); p = P(q, 1 - q); ctx.lineTo(p[0], p[1]); }
    else { let p = P(q + 0.03, 0.52); ctx.moveTo(p[0], p[1]); p = P(0.43, 1 - q - 0.03); ctx.lineTo(p[0], p[1]); p = P(1 - q, q + 0.05); ctx.lineTo(p[0], p[1]); }
    ctx.stroke();
  }
  function drawCloud(ctx, o) {
    const { cx, cy, rx, ry } = BOX(o);
    const n = Math.max(4, Math.round(o.bumps || 8)), pf = Math.max(0.05, Math.min(0.45, (o.pf == null ? 18 : o.pf) / 100));
    const ri = 1 - pf, P = (a, f) => [cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f];
    ctx.beginPath();
    let p = P(-Math.PI / 2, ri); ctx.moveTo(p[0], p[1]);
    for (let i = 1; i <= n; i++) {
      const a0 = -Math.PI / 2 + ((i - 1) / n) * Math.PI * 2, a1 = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const c = P((a0 + a1) / 2, ri + pf * 1.9), e = P(a1, ri);
      ctx.quadraticCurveTo(c[0], c[1], e[0], e[1]);
    }
    ctx.closePath(); ctx.lineJoin = 'round';
    finish(ctx, o);
  }
  function drawWave(ctx, o) {
    const per = Math.max(0.5, o.per || 3), cy = o.y + o.h / 2, N = Math.max(40, Math.ceil(per * 40));
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const t = i / N, x = o.x + o.w * t, ph = t * per * Math.PI * 2;
      const v = o.style === 'zigzag' ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : Math.sin(ph);
      const y = cy - v * (o.h / 2);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    finish(ctx, o, false);
  }
  function drawGrid(ctx, o) {
    const c = Math.max(1, Math.round(o.cols || 4)), r = Math.max(1, Math.round(o.rows || 4));
    ctx.beginPath();
    for (let i = 0; i <= c; i++) { const x = o.x + (o.w * i) / c; ctx.moveTo(x, o.y); ctx.lineTo(x, o.y + o.h); }
    for (let j = 0; j <= r; j++) { const y = o.y + (o.h * j) / r; ctx.moveTo(o.x, y); ctx.lineTo(o.x + o.w, y); }
    finish(ctx, o, false);
  }
  function drawScale(ctx, o) {
    const n = Math.max(1, Math.round(o.segs || 4)), sw = o.w / n;
    for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 === 0 ? o.stroke : o.fill; ctx.fillRect(o.x + i * sw, o.y, sw, o.h); }
    ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(1, Math.min(o.sw, o.h / 3)); ctx.setLineDash([]);
    ctx.strokeRect(o.x, o.y, o.w, o.h);
    const fs = Math.max(6, o.fs || 22);
    ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`; ctx.textBaseline = 'bottom'; ctx.direction = 'ltr';
    ctx.fillStyle = o.tcol || o.stroke;
    ctx.textAlign = 'left'; ctx.fillText('0', o.x, o.y - 4);
    ctx.textAlign = 'right'; ctx.fillText(O.lenText(o, o.w), o.x + o.w, o.y - 4);
  }
  function drawPbar(ctx, o) {
    const r = o.round ? o.h / 2 : Math.min(4, o.h / 4), v = Math.max(0, Math.min(100, o.val == null ? 65 : o.val));
    ctx.beginPath(); ctx.roundRect(o.x, o.y, o.w, o.h, r); ctx.fillStyle = o.track || '#d9dde5'; ctx.fill();
    if (v > 0) {
      ctx.save(); ctx.beginPath(); ctx.roundRect(o.x, o.y, o.w, o.h, r); ctx.clip();
      ctx.fillStyle = o.fill; ctx.beginPath(); ctx.roundRect(o.x, o.y, Math.max(o.h * 0.4, (o.w * v) / 100), o.h, r); ctx.fill();
      ctx.restore();
    }
    if (o.strokeOn && o.sw > 0) { ctx.beginPath(); ctx.roundRect(o.x, o.y, o.w, o.h, r); ctx.stroke(); }
    if (o.txt) {
      const fs = Math.max(8, o.h * 0.62);
      ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr';
      const onFill = (o.w * v) / 100 > o.w / 2;
      ctx.fillStyle = O.contrast(onFill ? o.fill : (o.track || '#d9dde5'));
      ctx.fillText(Math.round(v) + '%', o.x + o.w / 2, o.y + o.h / 2 + fs * 0.04);
    }
  }
  const qrCache = new Map();
  function drawQr(ctx, o) {
    const side = Math.min(Math.abs(o.w), Math.abs(o.h));
    if (side < 2 || !PV.qr) return;
    const key = (o.ec || 'M') + '|' + (o.text || '');
    let q = qrCache.get(key);
    if (!q) { try { q = PV.qr.encode(o.text || ' ', o.ec || 'M'); } catch (e) { q = { err: true }; } if (qrCache.size > 40) qrCache.clear(); qrCache.set(key, q); }
    const x0 = o.x, y0 = o.y;
    if (q.err) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, y0, side, side); ctx.strokeStyle = '#d33'; ctx.lineWidth = 3; ctx.strokeRect(x0, y0, side, side); return; }
    const qm = Math.max(0, o.qm == null ? 2 : o.qm);
    const m = side / (q.size + 2 * qm);
    if (o.bgOn !== false) { ctx.fillStyle = o.qbg || '#ffffff'; ctx.fillRect(x0, y0, side, side); }
    ctx.fillStyle = o.qfg || '#000000';
    ctx.beginPath();
    for (let y = 0; y < q.size; y++) {
      let x = 0;
      while (x < q.size) {
        if (!q.get(x, y)) { x++; continue; }
        let e = x; while (e < q.size && q.get(e, y)) e++;
        ctx.rect(x0 + (x + qm) * m, y0 + (y + qm) * m, (e - x) * m + 0.35, m + 0.35);
        x = e;
      }
    }
    ctx.fill();
  }

  function drawMouse(ctx, o) {
    // a clean computer mouse: body, split buttons, wheel; the clicked part is highlighted
    const H = Math.min(o.w, o.h), W = H * 0.62;
    const x0 = o.x + (o.w - W) / 2, y0 = o.y + (o.h - H) / 2;
    const r = W / 2, lw = Math.max(1, H / 22);
    const body = () => { ctx.beginPath(); ctx.roundRect(x0, y0, W, H, [r, r, r * 0.9, r * 0.9]); };
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    body();
    ctx.fillStyle = '#f4f6fa'; ctx.fill();
    // highlighted region
    ctx.save();
    body(); ctx.clip();
    ctx.fillStyle = o.fill;
    const split = y0 + H * 0.42, mid = x0 + W / 2;
    if (o.click === 'left') ctx.fillRect(x0, y0, W / 2, split - y0);
    else if (o.click === 'right') ctx.fillRect(mid, y0, W / 2, split - y0);
    ctx.restore();
    // outline + button lines
    ctx.strokeStyle = '#1b1f2a'; ctx.lineWidth = lw;
    body(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, split); ctx.lineTo(x0 + W, split); ctx.moveTo(mid, y0); ctx.lineTo(mid, split); ctx.stroke();
    // wheel
    const ww = W * 0.16, wh = H * 0.15, wy = y0 + H * 0.07;
    ctx.beginPath(); ctx.roundRect(mid - ww / 2, wy, ww, wh, ww / 2);
    ctx.fillStyle = o.click === 'wheel' ? o.fill : '#c8cedb'; ctx.fill(); ctx.stroke();
    if (o.click === 'wheel') {
      // small motion arrows next to the wheel
      ctx.strokeStyle = o.stroke; ctx.lineWidth = lw * 1.3; ctx.lineCap = 'round';
      const ax = mid + W * 0.3, ay = wy + wh / 2, k = H * 0.06;
      ctx.beginPath(); ctx.moveTo(ax, ay - k * 1.6); ctx.lineTo(ax - k, ay - k * 0.6); ctx.moveTo(ax, ay - k * 1.6); ctx.lineTo(ax + k, ay - k * 0.6);
      ctx.moveTo(ax, ay + k * 1.6); ctx.lineTo(ax - k, ay + k * 0.6); ctx.moveTo(ax, ay + k * 1.6); ctx.lineTo(ax + k, ay + k * 0.6); ctx.stroke();
    }
    ctx.restore();
  }

  function drawText(ctx, o) {
    const { lines, lh, oy } = O.layoutText(o, ctx);
    const dir = O.textDir(o);
    if (o.box && o.box !== 'none') {
      // box + arms: the outline is stroked twice as wide and the fill is painted over it, which leaves one clean outline around the whole shape
      const arms = (o.arms || []).filter(Boolean).map((a) => O.armPts(o, a));
      // every part is its own path (a shared path with opposite winding would punch holes where arm and box overlap)
      const parts = [() => O.boxPath(ctx, o)].concat(arms.map((a) => () => { ctx.moveTo(a.a[0], a.a[1]); ctx.lineTo(a.t[0], a.t[1]); ctx.lineTo(a.b[0], a.b[1]); ctx.closePath(); }));
      ctx.setLineDash([]); ctx.lineJoin = 'round';
      if (o.bline && o.bsw > 0) { ctx.strokeStyle = o.bcol; ctx.lineWidth = o.bgOn ? o.bsw * 2 : o.bsw; parts.forEach((f) => { ctx.beginPath(); f(); ctx.stroke(); }); }
      if (o.bgOn) { ctx.fillStyle = o.bg; parts.forEach((f) => { ctx.beginPath(); f(); ctx.fill(); }); }
    } else if (o.bgOn) { ctx.fillStyle = o.bg; ctx.fillRect(o.x, o.y, o.w, o.h); }
    ctx.font = O.fontStr(o);
    ctx.direction = dir;
    ctx.textBaseline = 'middle';
    let align = o.align;
    if (align === 'start') align = dir === 'rtl' ? 'right' : 'left';
    if (align === 'end') align = dir === 'rtl' ? 'left' : 'right';
    ctx.textAlign = align;
    const ex = O.textInset(o);
    const x = align === 'center' ? o.x + o.w / 2 : align === 'right' ? o.x + o.w - o.pad - ex : o.x + o.pad + ex;
    ctx.fillStyle = o.fill;
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = o.sw;
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    if (o.editing) return;
    lines.forEach((ln, i) => {
      const y = o.y + o.pad + oy + lh * i + lh / 2;
      if (o.strokeOn && o.sw > 0) ctx.strokeText(ln.text, x, y);
      ctx.fillText(ln.text, x, y);
      if (o.underline && ln.w > 0) {
        const x0 = align === 'center' ? x - ln.w / 2 : align === 'right' ? x - ln.w : x;
        const uy = y + o.size * 0.42;
        ctx.beginPath(); ctx.moveTo(x0, uy); ctx.lineTo(x0 + ln.w, uy);
        ctx.lineWidth = Math.max(1, o.size / 16); ctx.strokeStyle = o.fill; ctx.stroke();
      }
    });
  }

  O.rowH = (o) => o.size * o.lh + 2 * o.pad;
  // keep derived sizes right (text height, table height)
  O.sync = (o) => {
    if (o.type === 'text') O.layoutText(o);
    else if (o.type === 'table') o.h = O.rowH(o) * o.rows;
  };
  // x offsets (from the table's left edge) of the column borders; columns are equal unless the user dragged a border (o.cws = fractions)
  O.colEdges = (o) => {
    const n = o.cols, f = o.cws && o.cws.length === n ? o.cws : new Array(n).fill(1 / n);
    const sum = f.reduce((a, b) => a + b, 0) || 1;
    const e = [0]; f.forEach((v) => e.push(e[e.length - 1] + (v / sum) * o.w));
    return e;
  };
  O.resizeTable = (o, rows, cols) => {
    delete o.cws;
    rows = U.clamp(rows | 0, 1, 20); cols = U.clamp(cols | 0, 1, 12);
    const cells = [];
    for (let r = 0; r < rows; r++) { cells.push([]); for (let c = 0; c < cols; c++) cells[r].push((o.cells[r] && o.cells[r][c]) || ''); }
    o.rows = rows; o.cols = cols; o.cells = cells;
    O.sync(o);
  };

  function drawTable(ctx, o) {
    O.sync(o);
    const rh = O.rowH(o), E = O.colEdges(o);
    ctx.setLineDash([]);
    for (let r = 0; r < o.rows; r++) {
      if (o.fillOn || (o.header && r === 0)) {
        ctx.fillStyle = o.header && r === 0 ? o.hbg : o.bg;
        ctx.fillRect(o.x, o.y + r * rh, o.w, rh);
      }
    }
    ctx.font = O.fontStr(Object.assign({}, o, { bold: o.bold || (o.header) }));
    ctx.textBaseline = 'middle';
    for (let r = 0; r < o.rows; r++) {
      if (r === 1 || r === 0) ctx.font = O.fontStr(Object.assign({}, o, { bold: o.bold || (o.header && r === 0) }));
      for (let c = 0; c < o.cols; c++) {
        const txt = (o.cells[r] && o.cells[r][c]) || '';
        if (!txt || (o.editing && o.editing.r === r && o.editing.c === c)) continue;
        const dir = o.dir === 'auto' ? (RTL_RE.test(txt) ? 'rtl' : 'ltr') : o.dir;
        ctx.direction = dir;
        let align = o.align;
        if (align === 'start') align = dir === 'rtl' ? 'right' : 'left';
        if (align === 'end') align = dir === 'rtl' ? 'left' : 'right';
        ctx.textAlign = align;
        const x0 = o.x + E[c], cw = E[c + 1] - E[c];
        const tx = align === 'center' ? x0 + cw / 2 : align === 'right' ? x0 + cw - o.pad : x0 + o.pad;
        ctx.save();
        ctx.beginPath(); ctx.rect(x0, o.y + r * rh, cw, rh); ctx.clip();
        ctx.fillStyle = o.fill;
        ctx.fillText(txt, tx, o.y + r * rh + rh / 2);
        ctx.restore();
      }
    }
    if (o.strokeOn && o.sw > 0) {
      ctx.strokeStyle = o.stroke; ctx.lineWidth = o.sw;
      ctx.beginPath();
      for (let r = 0; r <= o.rows; r++) { ctx.moveTo(o.x, o.y + r * rh); ctx.lineTo(o.x + o.w, o.y + r * rh); }
      for (let c = 0; c <= o.cols; c++) { ctx.moveTo(o.x + E[c], o.y); ctx.lineTo(o.x + E[c], o.y + o.rows * rh); }
      ctx.stroke();
    }
  }

  // ---- picture inside a frame: the picture takes the frame shape's place and transform, is fitted into it and cut to its outline ----
  const frameOf = (o) => { const d = PV.state && PV.state.cur; return o.frame && d ? d.objects.find((q) => q.id === o.frame && q !== o) : null; };
  O.frameOf = frameOf;
  const FSYNC = ['x', 'y', 'w', 'h', 'tx', 'ty', 'rot', 'skx', 'sky', 'flx', 'fly', 'pivot'];
  const fsnap = (q) => JSON.stringify(FSYNC.map((p) => q[p]));
  // geometry of the picture's content inside its frame (frame-local coordinates): centre, base size and the turn / tilt of the content
  O.frameContent = (o) => {
    const F = frameOf(o);
    if (!F || !o.img) return null;
    const iw = o.img.width, ih = o.img.height, z = Math.max(0.05, (o.fz || 100) / 100), fit = o.fit || 'cover';
    const cx = F.x + F.w / 2 + ((o.fox || 0) / 100) * F.w, cy = F.y + F.h / 2 + ((o.foy || 0) / 100) * F.h;
    let bw, bh, s = 1;
    if (fit === 'stretch') { bw = F.w * z; bh = F.h * z; }
    else if (fit === 'tile') { bw = iw * z; bh = ih * z; }
    else { s = (fit === 'orig' ? 1 : fit === 'contain' ? Math.min(F.w / iw, F.h / ih) : Math.max(F.w / iw, F.h / ih)) * z; bw = iw * s; bh = ih * s; }
    const r = U.rad(o.frot || 0), cs = Math.cos(r), sn = Math.sin(r);
    const kx = Math.tan(U.rad(Math.max(-80, Math.min(80, o.fskx || 0)))), ky = Math.tan(U.rad(Math.max(-80, Math.min(80, o.fsky || 0))));
    // M = R * K  (canvas order a b c d e f)
    return { F, cx, cy, bw, bh, fit, iw, ih, z, m: [cs - sn * ky, sn + cs * ky, cs * kx - sn, sn * kx + cs, cx, cy] };
  };
  function drawFramed(ctx, o) {
    const F = frameOf(o);
    if (!F) return false;
    // picture and frame move as one body: whichever of them was changed since the last time hands its place to the other
    const now = fsnap(o);
    if (o._fsnap && o._fsnap !== now) { FSYNC.forEach((p) => { F[p] = o[p]; }); O.sync(F); }
    else FSYNC.forEach((p) => { o[p] = F[p]; });
    Object.defineProperty(o, '_fsnap', { value: fsnap(o), writable: true, enumerable: false, configurable: true });
    if (!(F.w > 1) || !(F.h > 1)) return true;
    const sc = Math.min(1, 4096 / Math.max(F.w, F.h));
    const cw = Math.max(1, Math.ceil(F.w * sc)), ch = Math.max(1, Math.ceil(F.h * sc));
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const c = cv.getContext('2d');
    c.scale(cw / F.w, ch / F.h);
    c.translate(-F.x, -F.y);
    const G = O.frameContent(o);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.save();
    c.transform(...G.m);
    if (G.fit === 'tile') {
      const tw = G.bw, th = G.bh, R = Math.hypot(F.w, F.h) / 2 + Math.hypot(G.cx - (F.x + F.w / 2), G.cy - (F.y + F.h / 2)) + 2;
      const nx = Math.ceil(R / Math.max(1, tw * 0.5)) + 1, ny = Math.ceil(R / Math.max(1, th * 0.5)) + 1;
      if ((2 * nx + 1) * (2 * ny + 1) <= 2500) for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) c.drawImage(o.img, i * tw - tw / 2, j * th - th / 2, tw, th);
    } else c.drawImage(o.img, -G.bw / 2, -G.bh / 2, G.bw, G.bh);
    c.restore();
    // keep only what lies inside the frame's outline (drawn flat, in its own un-turned space)
    c.globalCompositeOperation = 'destination-in';
    const flat = { fillOn: true, strokeOn: false, gradient: false, shadow: false, opacity: 1, blur: 0, pat: null, rot: 0, skx: 0, sky: 0, flx: false, fly: false, tx: 0, ty: 0, pivot: null };
    O.renderOne(c, Object.assign({}, F, flat, { fill: '#000000' }), 1);
    ctx.drawImage(cv, F.x, F.y, F.w, F.h);
    // the frame's own border, drawn over the picture
    if (o.fbOn && (o.fbW || 0) > 0) O.renderOne(ctx, Object.assign({}, F, flat, { fillOn: false, strokeOn: true, stroke: o.fbCol || '#ffffff', sw: o.fbW, dash: o.fbDash || 'solid' }), 1);
    return true;
  }

  O.renderOne = function (ctx, o, k = 1) {
    ctx.save();
    ctx.transform(...O.matrix(o));
    ctx.globalAlpha *= o.opacity;
    if (o.shadow) {
      ctx.shadowColor = o.shColor; ctx.shadowBlur = o.shBlur * k;
      ctx.shadowOffsetX = o.shDx * k; ctx.shadowOffsetY = o.shDy * k;
    }
    if (o.blur > 0) ctx.filter = `blur(${o.blur * k}px)`;
    paintStyle(ctx, o);
    switch (o.type) {
      case 'rect':
        ctx.beginPath();
        if (o.rr) { const mr = Math.min(o.w, o.h) / 2; ctx.roundRect(o.x, o.y, o.w, o.h, o.rr.map((v) => Math.max(0, Math.min(v || 0, mr)))); }
        else if (o.radius > 0) ctx.roundRect(o.x, o.y, o.w, o.h, Math.min(o.radius, o.w / 2, o.h / 2)); else ctx.rect(o.x, o.y, o.w, o.h);
        finish(ctx, o);
        break;
      case 'ellipse': {
        // circle / donut / pie / arc: hole size plus start and end angles
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rx = Math.abs(o.w / 2), ry = Math.abs(o.h / 2);
        const hole = U.clamp((o.hole || 0) / 100, 0, 1);
        const s1 = o.s1 == null ? 0 : o.s1, s2 = o.s2 == null ? 360 : o.s2;
        let sweep = (((s2 - s1) % 360) + 360) % 360;
        if (sweep === 0 && s2 !== s1) sweep = 360;
        ctx.beginPath();
        if (hole >= 0.995) {
          // hole as big as the shape: inner and outer edge meet, what is left is an arc
          if (sweep >= 359.99) ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); else ctx.ellipse(cx, cy, rx, ry, 0, U.rad(s1), U.rad(s1) + U.rad(sweep));
          finish(ctx, Object.assign({}, o, { fillOn: false }));
          break;
        }
        if (sweep >= 359.99) {
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          if (hole > 0) { ctx.moveTo(cx + rx * hole, cy); ctx.ellipse(cx, cy, rx * hole, ry * hole, 0, 0, Math.PI * 2, true); }
        } else {
          const a = U.rad(s1), b = a + U.rad(sweep);
          ctx.ellipse(cx, cy, rx, ry, 0, a, b);
          if (hole > 0) ctx.ellipse(cx, cy, rx * hole, ry * hole, 0, b, a, true); else ctx.lineTo(cx, cy);
          ctx.closePath();
        }
        finish(ctx, o);
        break;
      }
      case 'polygon': {
        const pts = polyPoints(o);
        ctx.beginPath();
        const rad = ROUNDABLE(o) ? O.cornerRadii(o, pts.length) : null;
        if (rad && rad.some((r) => r > 0)) roundedPath(ctx, pts, rad);
        else { pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); }
        finish(ctx, o);
        break;
      }
      case 'arc': {
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        ctx.beginPath();
        if (o.mode === 'pie') ctx.moveTo(cx, cy);
        ctx.ellipse(cx, cy, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, U.rad(o.a1), U.rad(o.a2));
        if (o.mode !== 'open') ctx.closePath();
        finish(ctx, o, o.mode !== 'open');
        break;
      }
      case 'line':
        ctx.beginPath(); ctx.moveTo(o.x + o.pts[0][0], o.y + o.pts[0][1]); ctx.lineTo(o.x + o.pts[1][0], o.y + o.pts[1][1]);
        ctx.lineCap = 'round';
        finish(ctx, o, false);
        break;
      case 'lens': drawLens(ctx, o, k); break;
      case 'fx': drawFx(ctx, o, k); break;
      case 'spot': drawSpot(ctx, o, k); break;
      case 'brace': drawBrace(ctx, o); break;
      case 'mark': drawMark(ctx, o); break;
      case 'cloud': drawCloud(ctx, o); break;
      case 'wave': drawWave(ctx, o); break;
      case 'grid': drawGrid(ctx, o); break;
      case 'scale': drawScale(ctx, o); break;
      case 'pbar': drawPbar(ctx, o); break;
      case 'spiral': drawSpiral(ctx, o); break;
      case 'polar': drawPolar(ctx, o); break;
      case 'cog': drawCog(ctx, o); break;
      case 'qr': drawQr(ctx, o); break;
      case 'arrow': if (o.dim) drawDim(ctx, o); else drawArrow(ctx, o); break;
      case 'pen':
        ctx.beginPath(); penPath(ctx, o); finish(ctx, o, o.closed);
        break;
      case 'free':
        ctx.lineCap = 'round';
        ctx.beginPath(); freePath(ctx, o); finish(ctx, o, false);
        break;
      case 'compound':
        ctx.beginPath();
        o.rings.forEach((r) => { r.forEach((p, i) => { const X = o.x + p[0] * o.w, Y = o.y + p[1] * o.h; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.closePath(); });
        if (o.fillOn) ctx.fill('evenodd');
        if (o.strokeOn && o.sw > 0) ctx.stroke();
        break;
      case 'text': drawText(ctx, o); break;
      case 'table': drawTable(ctx, o); break;
      case 'emoji': {
        const s = Math.min(o.w, o.h);
        ctx.font = `${s * 0.85}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr';
        ctx.fillText(o.ch, o.x + o.w / 2, o.y + o.h / 2 + s * 0.04);
        break;
      }
      case 'badge': {
        const s = Math.min(o.w, o.h);
        ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + o.h / 2, s / 2, 0, Math.PI * 2);
        finish(ctx, o);
        ctx.shadowColor = 'transparent'; ctx.setLineDash([]);
        ctx.fillStyle = o.ncol || '#ffffff'; ctx.font = `bold ${s * 0.55}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr';
        ctx.fillText(String(o.n), o.x + o.w / 2, o.y + o.h / 2 + s * 0.04);
        break;
      }
      case 'mouse': drawMouse(ctx, o); break;
      case 'image':
        if (o.img && drawFramed(ctx, o)) break;
        if (o.img) {
          if (o.radius > 0) { ctx.save(); ctx.beginPath(); ctx.roundRect(o.x, o.y, o.w, o.h, o.radius); ctx.clip(); }
          ctx.drawImage(o.img, o.x, o.y, o.w, o.h);
          if (o.radius > 0) ctx.restore();
          if (o.strokeOn && o.sw > 0) {
            ctx.shadowColor = 'transparent';
            ctx.beginPath();
            if (o.radius > 0) ctx.roundRect(o.x, o.y, o.w, o.h, o.radius); else ctx.rect(o.x, o.y, o.w, o.h);
            ctx.stroke();
          }
        }
        break;
      default: break;
    }
    ctx.restore();
  };

  // ---------- pattern: copies of one object spread over the picture, always following the original ----------
  // The object itself carries `o.pat`; the copies are never stored, they are drawn from the original every time.
  // Per-copy changes live in pat.ov[key]; the area the copies are limited to in pat.reg / pat.rid / pat.rm.
  O.patDefaults = () => ({
    mode: 'count', cols: 6, rows: 5, gx: 20, gy: 20, ang: 0, off: 0, n: 30, cx: 50, cy: 50, turn: true,
    vs: 0, vr: 0, vo: 0, seed: 1, fx: false, fy: false, reg: 'image', rid: null, rm: null, pid: null, orient: true, ov: {},
  });
  O.PAT_MAX = 4000;
  O.maskStore = new Map(); // saved copies of selection masks used as pattern areas
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const byId = (id) => { const d = PV.state && PV.state.cur; return d ? d.objects.find((q) => q.id === id) : null; };
  O.byId = byId;
  // world position of the original's centre = the point every copy is placed relative to
  O.patCentre = (o) => O.apply(O.matrix(o), o.x + o.w / 2, o.y + o.h / 2);
  // an object's outline as a world polyline { pts, closed } (for "pattern along a path"), or null when it has none
  O.pathOf = (q) => {
    if (!q) return null;
    let pts = null, closed = false;
    if (['line', 'arrow', 'free', 'pen'].includes(q.type)) { pts = flatten(q); closed = q.type === 'pen' && !!q.closed; }
    else if (q.type === 'ellipse') {
      pts = []; for (let i = 0; i < 120; i++) { const a = (i / 120) * Math.PI * 2; pts.push([q.x + q.w / 2 + Math.cos(a) * q.w / 2, q.y + q.h / 2 + Math.sin(a) * q.h / 2]); }
      closed = true;
    } else if (q.type === 'polygon') { pts = polyPoints(q); closed = true; }
    else if (['rect', 'image', 'text'].includes(q.type)) { pts = [[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h]]; closed = true; }
    if (!pts || pts.length < 2) return null;
    const m = O.matrix(q);
    return { pts: pts.map((p) => O.apply(m, p[0], p[1])), closed };
  };
  const along = (path, n) => {
    const P = path.pts.slice();
    if (path.closed) P.push(P[0]);
    const len = [0];
    for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = len[len.length - 1];
    const res = [];
    if (L <= 0) return res;
    const step = path.closed ? L / n : L / Math.max(1, n - 1);
    let seg = 1;
    for (let i = 0; i < n; i++) {
      const sdist = Math.min(L, i * step);
      while (seg < P.length - 1 && len[seg] < sdist) seg++;
      const l0 = len[seg - 1], l1 = len[seg] || l0 + 1e-9;
      const u = Math.max(0, Math.min(1, (sdist - l0) / (l1 - l0 || 1)));
      const a = P[seg - 1], b = P[seg];
      res.push({ x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) });
    }
    return res;
  };
  // list of copies: { key, dx, dy, th (radians), sc, al, fx, fy, hide } relative to the original; W,H = picture size
  O.patInstances = (o, W, H) => {
    const P = Object.assign(O.patDefaults(), o.pat || {});
    const bb = O.aabb(o), [wx, wy] = O.patCentre(o);
    const out = [];
    let tooMany = false;
    const vary = (idx) => {
      const r = rng(P.seed * 7919 + idx * 131 + 17);
      const a = r(), b = r(), c = r();
      return { sc: Math.max(0.1, 1 + (a * 2 - 1) * P.vs / 100), th: (b * 2 - 1) * P.vr * Math.PI / 180, al: Math.max(0, 1 - c * P.vo / 100) };
    };
    const reach = Math.hypot(bb.w, bb.h) / 2;
    const visible = (x, y, sc) => x + reach * sc > 0 && x - reach * sc < W && y + reach * sc > 0 && y - reach * sc < H;
    // parity decides which copies are mirrored ("every second copy")
    const add = (key, dx, dy, th, idx, parity, cull) => {
      const v = vary(idx);
      if (cull && !visible(wx + dx, wy + dy, v.sc)) return;
      if (out.length >= O.PAT_MAX) { tooMany = true; return; }
      const q = { key, dx, dy, th: th + v.th, sc: v.sc, al: v.al, fx: !!(P.fx && parity), fy: !!(P.fy && parity), hide: false };
      const ov = P.ov && P.ov[key];
      if (ov) {
        q.dx += ov.dx || 0; q.dy += ov.dy || 0; q.th += ((ov.th || 0) * Math.PI) / 180; q.sc *= ov.sc || 1; q.hide = !!ov.hide;
      }
      out.push(q);
    };
    const par = (i, j) => (((i + j) % 2) + 2) % 2 === 1;
    if (P.mode === 'count') {
      const sx = bb.w + P.gx, sy = bb.h + P.gy;
      const nc = Math.max(1, Math.min(100, Math.round(P.cols))), nr = Math.max(1, Math.min(100, Math.round(P.rows)));
      for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
        if (i === 0 && j === 0) continue;
        add(i + ',' + j, (i + (j % 2 ? (P.off || 0) / 100 : 0)) * sx, j * sy, 0, j * nc + i + 1, par(i, j), false);
      }
    } else if (P.mode === 'grid' || P.mode === 'diag') {
      const sx = Math.max(4, bb.w + P.gx), sy = Math.max(4, bb.h + P.gy);
      const a = P.mode === 'diag' ? U.rad(P.ang) : 0, ca = Math.cos(a), sa = Math.sin(a);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      [[0, 0], [W, 0], [W, H], [0, H]].forEach(([qx, qy]) => {
        const rx = qx - wx, ry = qy - wy;
        const u = (rx * ca + ry * sa) / sx, v = (-rx * sa + ry * ca) / sy;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      });
      const i0 = Math.floor(u0) - 1, i1 = Math.ceil(u1) + 1, j0 = Math.floor(v0) - 1, j1 = Math.ceil(v1) + 1;
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 250000) return { list: [], tooMany: true };
      let idx = 0;
      for (let j = j0; j <= j1; j++) {
        const shift = (((j % 2) + 2) % 2) ? P.off / 100 : 0;
        for (let i = i0; i <= i1; i++) {
          if (i === 0 && j === 0) continue;
          const lx = (i + shift) * sx, ly = j * sy;
          add(i + ',' + j, lx * ca - ly * sa, lx * sa + ly * ca, 0, ++idx, par(i, j), true);
        }
      }
    } else if (P.mode === 'random') {
      const r = rng(P.seed * 104729 + 3);
      const n = Math.max(1, Math.round(P.n));
      for (let i = 0; i < n; i++) { const rx = r() * W, ry = r() * H; add('#' + (i + 1), rx - wx, ry - wy, 0, i + 1, (i + 1) % 2 === 1, true); }
    } else if (P.mode === 'circ') {
      const n = Math.max(2, Math.round(P.n));
      const cx = W * P.cx / 100, cy = H * P.cy / 100;
      for (let i = 1; i < n; i++) {
        const f = (Math.PI * 2 * i) / n, c = Math.cos(f), s = Math.sin(f);
        const rx = wx - cx, ry = wy - cy;
        add('#' + i, rx * c - ry * s + cx - wx, rx * s + ry * c + cy - wy, P.turn ? f : 0, i, i % 2 === 1, true);
      }
    } else if (P.mode === 'path') {
      const path = O.pathOf(byId(P.pid));
      if (path) {
        const n = Math.max(2, Math.min(O.PAT_MAX, Math.round(P.n)));
        const pts = along(path, n);
        pts.slice(1).forEach((q, i) => add('#' + (i + 1), q.x - pts[0].x, q.y - pts[0].y, P.orient ? q.ang - pts[0].ang : 0, i + 1, (i + 1) % 2 === 1, false));
      }
    }
    return { list: out, tooMany };
  };
  // the area the copies are limited to: { x, y, w, h, shape | mask } or null (whole picture)
  O.patRegion = (o, W, H) => {
    const P = o.pat || {};
    if (P.reg === 'shape') {
      const q = byId(P.rid);
      if (!q || q.id === o.id) return null;
      const b = O.aabb(q);
      const x = Math.max(0, Math.floor(b.x - 2)), y = Math.max(0, Math.floor(b.y - 2));
      return { x, y, w: Math.max(1, Math.min(W, Math.ceil(b.x + b.w + 2)) - x), h: Math.max(1, Math.min(H, Math.ceil(b.y + b.h + 2)) - y), shape: q };
    }
    if (P.reg === 'sel') {
      const m = O.maskStore.get(P.rm);
      if (m) return { x: 0, y: 0, w: W, h: H, mask: m };
    }
    return null;
  };
  // transform that puts the picture of the original at the place of one copy
  const instApply = (ctx, q, wx, wy) => {
    ctx.translate(wx + q.dx, wy + q.dy);
    ctx.rotate(q.th);
    ctx.scale((q.fx ? -1 : 1) * q.sc, (q.fy ? -1 : 1) * q.sc);
  };
  // cached picture of the original (without the pattern), so thousands of copies stay fast
  const patCache = { key: '', tile: null };
  function patTile(o, k) {
    const base = Object.assign({}, o, { pat: null });
    const s = Math.max(0.25, Math.min(k, 3));
    const key = JSON.stringify(base, (kk, v) => (kk === 'img' ? undefined : v)) + '|' + s.toFixed(2) + '|' + (o.img ? o.img.width + 'x' + o.img.height : '');
    if (patCache.key === key && patCache.tile) return patCache.tile;
    const bb = O.aabb(base);
    const pad = (base.sw || 0) + (base.blur || 0) * 3 + (base.shadow ? (base.shBlur || 0) * 1.5 + Math.max(Math.abs(base.shDx || 0), Math.abs(base.shDy || 0)) : 0) + 6;
    let w = (bb.w + pad * 2) * s, hh = (bb.h + pad * 2) * s;
    let sc = s;
    const cap = 4096 / Math.max(w, hh, 1);
    if (cap < 1) { w *= cap; hh *= cap; sc *= cap; }
    const cv = U.makeCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(hh)));
    const c = cv.getContext('2d');
    c.scale(sc, sc);
    c.translate(pad - bb.x, pad - bb.y);
    O.renderOne(c, base, sc);
    patCache.key = key;
    patCache.tile = { cv, ox: bb.x - pad, oy: bb.y - pad, w: cv.width / sc, h: cv.height / sc };
    return patCache.tile;
  }
  const stamp = (ctx, o, list, tile) => {
    const [wx, wy] = O.patCentre(o);
    list.forEach((q) => {
      if (q.hide) return;
      ctx.save();
      instApply(ctx, q, wx, wy);
      ctx.globalAlpha *= q.al;
      ctx.drawImage(tile.cv, tile.ox - wx, tile.oy - wy, tile.w, tile.h);
      ctx.restore();
    });
  };
  O.render = function (ctx, o, k = 1) {
    if (!o.pat) { O.renderOne(ctx, o, k); return; }
    const d = PV.state && PV.state.cur;
    const W = d ? d.w : 4000, H = d ? d.h : 4000;
    const list = O.patInstances(o, W, H).list;
    if (list.length) {
      const tile = patTile(o, k);
      const reg = O.patRegion(o, W, H);
      ctx.save();
      if (!reg) {
        ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();   // copies stay inside the picture
        stamp(ctx, o, list, tile);
      } else {
        const s = Math.max(0.25, Math.min(k, 2));
        const tmp = U.makeCanvas(Math.max(1, Math.ceil(reg.w * s)), Math.max(1, Math.ceil(reg.h * s)));
        const tc = tmp.getContext('2d');
        tc.scale(s, s); tc.translate(-reg.x, -reg.y);
        stamp(tc, o, list, tile);
        tc.globalCompositeOperation = 'destination-in';
        if (reg.mask) tc.drawImage(reg.mask, 0, 0);
        else {
          const m = Object.assign({}, reg.shape, { pat: null, fill: '#000000', fillOn: true, strokeOn: false, shadow: false, blur: 0, opacity: 1, fillMode: 'solid', gradient: false });
          O.renderOne(tc, m, s);
        }
        ctx.drawImage(tmp, reg.x, reg.y, reg.w, reg.h);
      }
      ctx.restore();
    }
    O.renderOne(ctx, o, k);
  };
  // which copy lies under the point? (the original itself is not counted) -> key or null
  O.hitCopy = (o, x, y, k = 1) => {
    if (!o.pat) return null;
    const d = PV.state && PV.state.cur;
    const W = d ? d.w : 4000, H = d ? d.h : 4000;
    const [wx, wy] = O.patCentre(o);
    const base = Object.assign({}, o, { pat: null });
    const list = O.patInstances(o, W, H).list;
    const reg = O.patRegion(o, W, H);
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i];
      if (q.hide) continue;
      let vx = x - (wx + q.dx), vy = y - (wy + q.dy);
      const c = Math.cos(-q.th), s = Math.sin(-q.th);
      const rx = vx * c - vy * s, ry = vx * s + vy * c;
      const px = wx + rx / ((q.fx ? -1 : 1) * q.sc), py = wy + ry / ((q.fy ? -1 : 1) * q.sc);
      if (!O.hit(base, px, py, k)) continue;
      if (reg) {
        if (x < reg.x || y < reg.y || x > reg.x + reg.w || y > reg.y + reg.h) continue;
        if (reg.mask) { const a = reg.mask.getContext('2d').getImageData(Math.max(0, Math.min(W - 1, Math.round(x))), Math.max(0, Math.min(H - 1, Math.round(y))), 1, 1).data[3]; if (a < 20) continue; }
        else if (!O.hit(Object.assign({}, reg.shape, { pat: null }), x, y, k)) continue;
      }
      if (x < 0 || y < 0 || x > W || y > H) continue;
      return q.key;
    }
    return null;
  };
  // outline of one copy (for the highlight frame): 4 world points
  O.patCopyCorners = (o, key) => {
    const d = PV.state && PV.state.cur;
    const q = O.patInstances(o, d ? d.w : 4000, d ? d.h : 4000).list.find((z) => z.key === key);
    if (!q) return null;
    const [wx, wy] = O.patCentre(o);
    const c = Math.cos(q.th), s = Math.sin(q.th);
    return O.corners(o).map(([px, py]) => {
      const ux = (px - wx) * (q.fx ? -1 : 1) * q.sc, uy = (py - wy) * (q.fy ? -1 : 1) * q.sc;
      return [wx + q.dx + ux * c - uy * s, wy + q.dy + ux * s + uy * c];
    });
  };
  // one copy as a separate object: a normal vector object, or (when mirrored) a picture
  O.patBreakOne = (o, q, W, H) => {
    const [wx, wy] = O.patCentre(o);
    if (q.fx || q.fy) {
      const tile = patTile(o, 2);
      const m = [Math.cos(q.th) * q.sc * (q.fx ? -1 : 1), Math.sin(q.th) * q.sc * (q.fx ? -1 : 1), -Math.sin(q.th) * q.sc * (q.fy ? -1 : 1), Math.cos(q.th) * q.sc * (q.fy ? -1 : 1)];
      const xs = [], ys = [];
      [[tile.ox, tile.oy], [tile.ox + tile.w, tile.oy], [tile.ox + tile.w, tile.oy + tile.h], [tile.ox, tile.oy + tile.h]].forEach(([px, py]) => {
        const lx = px - wx, ly = py - wy;
        xs.push(wx + q.dx + m[0] * lx + m[2] * ly); ys.push(wy + q.dy + m[1] * lx + m[3] * ly);
      });
      const bx = Math.floor(Math.min(...xs)), by = Math.floor(Math.min(...ys));
      const bw = Math.max(1, Math.ceil(Math.max(...xs)) - bx), bh = Math.max(1, Math.ceil(Math.max(...ys)) - by);
      const cv = U.makeCanvas(Math.min(4096, bw * 2), Math.min(4096, bh * 2));
      const c = cv.getContext('2d');
      c.scale(cv.width / bw, cv.height / bh);
      c.translate(-bx, -by);
      c.globalAlpha = q.al;
      instApply(c, q, wx, wy);
      c.drawImage(tile.cv, tile.ox - wx, tile.oy - wy, tile.w, tile.h);
      return O.make('image', { x: bx, y: by, w: bw, h: bh, img: cv, strokeOn: false, shadow: false });
    }
    const c = O.clone(o);
    c.id = U.uid(); c.pat = null;
    const cxl = c.x + c.w / 2, cyl = c.y + c.h / 2;
    if (Math.abs(q.sc - 1) > 1e-6) {
      O.scaleGeom(c, q.sc, q.sc);
      c.x = cxl - (c.w * q.sc) / 2; c.y = cyl - (c.h * q.sc) / 2;
      c.w *= q.sc; c.h *= q.sc;
      if (c.sw != null) c.sw *= q.sc;
      if (c.type === 'text') c.size *= q.sc;
      if (c.radius) c.radius *= q.sc;
    }
    c.pivot = null;
    c.rot = Math.round(((((c.rot || 0) + (q.th * 180) / Math.PI) % 360) + 360) % 360 * 100) / 100;
    if (q.al < 1) c.opacity = (c.opacity == null ? 1 : c.opacity) * q.al;
    O.sync(c);
    const w1 = O.apply(O.matrix(c), c.x + c.w / 2, c.y + c.h / 2);
    c.tx = (c.tx || 0) + (wx + q.dx - w1[0]);
    c.ty = (c.ty || 0) + (wy + q.dy - w1[1]);
    return c;
  };
  // turn all the copies into ordinary separate objects (the original stays where it is, without the pattern)
  O.patBreak = (o, W, H) => O.patInstances(o, W, H).list.filter((q) => !q.hide).map((q) => O.patBreakOne(o, q, W, H));

  O.renderAll = (ctx, list, k = 1) => list.forEach((o) => O.render(ctx, o, k));

  // ---------- geometry edits ----------
  // Recompute the box from the stored points (used after drawing lines, pen paths, freehand)
  O.fitBox = (o) => {
    let pts = [];
    if (o.type === 'line' || o.type === 'arrow' || o.type === 'free') pts = o.pts.map((p) => [o.x + p[0], o.y + p[1]]);
    else if (o.type === 'pen') {
      o.anchors.forEach((a) => {
        pts.push([o.x + a.x, o.y + a.y]);
        pts.push([o.x + a.x + a.i[0], o.y + a.y + a.i[1]], [o.x + a.x + a.o[0], o.y + a.y + a.o[1]]);
      });
    } else return;
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const nx = Math.min(...xs), ny = Math.min(...ys);
    const dx = nx - o.x, dy = ny - o.y;
    if (o.pts) o.pts = o.pts.map((p) => [p[0] - dx, p[1] - dy]);
    if (o.anchors) o.anchors.forEach((a) => { a.x -= dx; a.y -= dy; });
    o.x = nx; o.y = ny;
    o.w = Math.max(...xs) - nx; o.h = Math.max(...ys) - ny;
  };

  O.scaleGeom = (o, sx, sy) => {
    if (o.pts) o.pts = o.pts.map((p) => [p[0] * sx, p[1] * sy]);
    if (o.anchors) o.anchors.forEach((a) => { a.x *= sx; a.y *= sy; a.i = [a.i[0] * sx, a.i[1] * sy]; a.o = [a.o[0] * sx, a.o[1] * sy]; });
  };

  // ---------- hit testing ----------
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function flatten(o) {
    if (o.type === 'line' || o.type === 'arrow' || o.type === 'free') return o.pts.map((p) => [o.x + p[0], o.y + p[1]]);
    const out = [];
    const a = o.anchors;
    const bez = (p, q) => {
      const p0 = [o.x + p.x, o.y + p.y], p1 = [p0[0] + p.o[0], p0[1] + p.o[1]];
      const p3 = [o.x + q.x, o.y + q.y], p2 = [p3[0] + q.i[0], p3[1] + q.i[1]];
      for (let t = 0; t <= 1.0001; t += 1 / 14) {
        const u = 1 - t;
        out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
      }
    };
    for (let i = 0; i < a.length - 1; i++) bez(a[i], a[i + 1]);
    if (o.closed && a.length > 1) bez(a[a.length - 1], a[0]);
    if (a.length === 1) out.push([o.x + a[0].x, o.y + a[0].y]);
    return out;
  }

  // ---- editing of the Bezier pen path ----
  const bezAt = (p, q, t) => {
    const u = 1 - t, P = [[p.x, p.y], [p.x + p.o[0], p.y + p.o[1]], [q.x + q.i[0], q.y + q.i[1]], [q.x, q.y]];
    return [0, 1].map((k) => u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k]);
  };
  const isSmooth = (a) => Math.hypot(a.i[0], a.i[1]) + Math.hypot(a.o[0], a.o[1]) > 0.01;
  O.penSmooth = isSmooth;
  // sharp <-> smooth; a smooth point gets handles along the direction between its neighbours
  O.penToggle = (o, i) => {
    const a = o.anchors[i];
    if (!a) return;
    const zi = Math.hypot(a.i[0], a.i[1]) < 0.01, zo = Math.hypot(a.o[0], a.o[1]) < 0.01;
    if (!zi && !zo) { a.i = [0, 0]; a.o = [0, 0]; return; } // fully smooth -> sharp
    const n = o.anchors.length, prev = o.anchors[i - 1] || (o.closed ? o.anchors[n - 1] : null), next = o.anchors[i + 1] || (o.closed ? o.anchors[0] : null);
    const p = prev || a, q = next || a;
    let dx = q.x - p.x, dy = q.y - p.y; const l = Math.hypot(dx, dy) || 1;
    const dp = prev ? Math.hypot(a.x - prev.x, a.y - prev.y) : 0, dn = next ? Math.hypot(next.x - a.x, next.y - a.y) : 0;
    dx /= l; dy /= l;
    // sharp -> smooth (both handles) or half-sharp -> the removed handle comes back
    if (zo) a.o = next ? [dx * dn / 3, dy * dn / 3] : [0, 0];
    if (zi) a.i = prev ? [-dx * dp / 3, -dy * dp / 3] : [0, 0];
  };
  // add a point on the path at the place nearest to (lx, ly) (local to the object frame, not offset by o.x/o.y); the shape does not change
  O.penInsert = (o, lx, ly) => {
    const a = o.anchors, n = a.length, segs = o.closed ? n : n - 1;
    let best = null;
    for (let s = 0; s < segs; s++) {
      const p = a[s], q = a[(s + 1) % n];
      for (let k = 0; k <= 40; k++) {
        const t = k / 40, pt = bezAt(p, q, t), dd = Math.hypot(pt[0] - (lx - o.x), pt[1] - (ly - o.y));
        if (!best || dd < best.d) best = { d: dd, s, t };
      }
    }
    if (!best || best.t < 0.02 || best.t > 0.98) return -1;
    const p = a[best.s], q = a[(best.s + 1) % n], t = best.t;
    const lerp = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    const P0 = [p.x, p.y], P1 = [p.x + p.o[0], p.y + p.o[1]], P2 = [q.x + q.i[0], q.y + q.i[1]], P3 = [q.x, q.y];
    const A = lerp(P0, P1), B = lerp(P1, P2), C = lerp(P2, P3), D = lerp(A, B), E = lerp(B, C), F = lerp(D, E);
    p.o = [A[0] - p.x, A[1] - p.y];
    q.i = [C[0] - q.x, C[1] - q.y];
    a.splice(best.s + 1, 0, { x: F[0], y: F[1], i: [D[0] - F[0], D[1] - F[1]], o: [E[0] - F[0], E[1] - F[1]] });
    return best.s + 1;
  };

  O.hit = (o, x, y, k = 1) => {
    const [lx, ly] = O.apply(O.invert(O.matrix(o)), x, y);
    const tol = 6 / k;
    if (o.type === 'arrow' && (o.bend || o.bsk) && o.pts.length === 2) {
      const a = o.pts[0], b = o.pts[1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      const cxp = (a[0] + b[0]) / 2 + nx * (o.bend || 0) * len + ny * (o.bsk || 0) * len, cyp = (a[1] + b[1]) / 2 + ny * (o.bend || 0) * len - nx * (o.bsk || 0) * len;
      const reach = Math.max(tol, o.sw / 2 + tol);
      let prev = a;
      for (let i = 1; i <= 24; i++) {
        const t = i / 24, u = 1 - t, qx = u * u * a[0] + 2 * u * t * cxp + t * t * b[0], qy = u * u * a[1] + 2 * u * t * cyp + t * t * b[1];
        if (segDist(lx - o.x, ly - o.y, prev[0], prev[1], qx, qy) <= reach) return true;
        prev = [qx, qy];
      }
      return false;
    }
    if (['line', 'arrow', 'free', 'pen'].includes(o.type)) {
      const pts = flatten(o);
      const reach = Math.max(tol, o.sw / 2 + tol);
      for (let i = 0; i < pts.length - 1; i++) if (segDist(lx, ly, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= reach) return true;
      if (pts.length === 1) return Math.hypot(lx - pts[0][0], ly - pts[0][1]) <= reach;
      if (o.type === 'pen' && o.closed && o.fillOn) return lx >= o.x && ly >= o.y && lx <= o.x + o.w && ly <= o.y + o.h;
      return false;
    }
    if (lx >= o.x - tol && ly >= o.y - tol && lx <= o.x + o.w + tol && ly <= o.y + o.h + tol) return true;
    if (o.type === 'lens') { const G = lensGeom(o); return segDist(lx, ly, G.cx, G.cy, o.sx, o.sy) <= Math.max(tol, G.bw * 0.6); }
    if (o.type === 'text' && o.box && o.box !== 'none' && o.arms && o.arms.some(Boolean)) {
      const sg = (px, py, ax, ay, bx, by) => (px - bx) * (ay - by) - (ax - bx) * (py - by);
      return o.arms.some((arm) => {
        if (!arm) return false;
        const q = O.armPts(o, arm);
        const d1 = sg(lx, ly, q.a[0], q.a[1], q.t[0], q.t[1]), d2 = sg(lx, ly, q.t[0], q.t[1], q.b[0], q.b[1]), d3 = sg(lx, ly, q.b[0], q.b[1], q.a[0], q.a[1]);
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
      });
    }
    return false;
  };

  PV.objs = O;
})();
