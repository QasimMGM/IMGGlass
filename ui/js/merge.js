// Merge shapes: union / intersect / exclude / fragment / subtract.
// Shapes are rasterised, combined as coverage fields and traced back to smooth vector outlines.
(function () {
  const PV = window.PV, O = PV.objs, U = PV.util;
  const doc = () => PV.state.cur;
  const STYLE = ['fill', 'stroke', 'sw', 'fillOn', 'strokeOn', 'dash', 'opacity', 'gradient', 'g2', 'gAngle', 'gType', 'gstops', 'shadow', 'shBlur', 'shDx', 'shDy', 'shColor', 'blur'];
  const NOAREA = ['line', 'arrow', 'free', 'table', 'image'];
  const canMerge = (o) => !NOAREA.includes(o.type) && !(o.type === 'pen' && !o.closed);

  function coverage(o, x0, y0, W, H, s) {
    const cv = U.makeCanvas(W, H);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
    const c = O.clone(o);
    Object.assign(c, { fillOn: true, strokeOn: false, fill: '#000000', gradient: false, opacity: 1, shadow: false, blur: 0 });
    O.render(ctx, c, 1);
    const d = ctx.getImageData(0, 0, W, H).data;
    const a = new Float32Array(W * H);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
    return a;
  }

  // marching squares with linear interpolation -> closed loops (grid coordinates)
  function trace(f, W, H) {
    const PW = W + 2, PH = H + 2;
    const g = (x, y) => (x < 1 || y < 1 || x > W || y > H ? 0 : f[(y - 1) * W + (x - 1)]);
    const key = (t, x, y) => (t === 'h' ? 'h' : 'v') + x + ',' + y;
    const pt = (t, x, y) => {
      if (t === 'h') { const a = g(x, y), b = g(x + 1, y); const k = (0.5 - a) / ((b - a) || 1e-9); return [x + k, y]; }
      const a = g(x, y), b = g(x, y + 1); const k = (0.5 - a) / ((b - a) || 1e-9); return [x, y + k];
    };
    const segs = [], byEdge = new Map();
    const add = (e1, e2) => {
      const i = segs.length; segs.push([e1, e2]);
      [e1, e2].forEach((e) => { const k = key(e[0], e[1], e[2]); if (!byEdge.has(k)) byEdge.set(k, []); byEdge.get(k).push(i); });
    };
    for (let y = 0; y < PH - 1; y++) for (let x = 0; x < PW - 1; x++) {
      const tl = g(x, y) >= 0.5, tr = g(x + 1, y) >= 0.5, br = g(x + 1, y + 1) >= 0.5, bl = g(x, y + 1) >= 0.5;
      const c = (tl ? 1 : 0) | (tr ? 2 : 0) | (br ? 4 : 0) | (bl ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const T = ['h', x, y], B = ['h', x, y + 1], L = ['v', x, y], R = ['v', x + 1, y];
      switch (c) {
        case 1: case 14: add(L, T); break;
        case 2: case 13: add(T, R); break;
        case 3: case 12: add(L, R); break;
        case 4: case 11: add(R, B); break;
        case 6: case 9: add(T, B); break;
        case 7: case 8: add(L, B); break;
        case 5: { const mid = (g(x, y) + g(x + 1, y) + g(x, y + 1) + g(x + 1, y + 1)) / 4 >= 0.5; if (mid) { add(T, R); add(L, B); } else { add(L, T); add(R, B); } break; }
        case 10: { const mid = (g(x, y) + g(x + 1, y) + g(x, y + 1) + g(x + 1, y + 1)) / 4 >= 0.5; if (mid) { add(L, T); add(R, B); } else { add(T, R); add(L, B); } break; }
      }
    }
    const used = new Uint8Array(segs.length), loops = [];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      const loop = [];
      let cur = i, from = segs[i][0];
      for (;;) {
        used[cur] = 1;
        const [a, b] = segs[cur];
        const next = (a === from || key(a[0], a[1], a[2]) === key(from[0], from[1], from[2])) ? b : a;
        loop.push(pt(next[0], next[1], next[2]));
        const cand = byEdge.get(key(next[0], next[1], next[2])).find((q) => !used[q]);
        if (cand === undefined) break;
        from = next; cur = cand;
      }
      if (loop.length >= 3) loops.push(loop);
    }
    return loops;
  }

  function simplify(loop, eps) {
    const dp = (pts) => {
      if (pts.length < 3) return pts;
      const a = pts[0], b = pts[pts.length - 1];
      let md = -1, mi = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
        const d = Math.abs(dy * (pts[i][0] - a[0]) - dx * (pts[i][1] - a[1])) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (md <= eps) return [a, b];
      const l = dp(pts.slice(0, mi + 1)), r = dp(pts.slice(mi));
      return l.slice(0, -1).concat(r);
    };
    let far = 0, fd = 0;
    for (let i = 1; i < loop.length; i++) { const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (d > fd) { fd = d; far = i; } }
    const a = dp(loop.slice(0, far + 1)), b = dp(loop.slice(far).concat([loop[0]]));
    return a.slice(0, -1).concat(b.slice(0, -1));
  }

  function toObject(loops, s, x0, y0, style) {
    const rings = loops.map((l) => simplify(l.map(([gx, gy]) => [x0 + (gx - 0.5) / s, y0 + (gy - 0.5) / s]), 0.5 / s)).filter((r) => r.length >= 3);
    if (!rings.length) return null;
    const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
    const bx = Math.min(...xs), by = Math.min(...ys), bw = Math.max(1, Math.max(...xs) - bx), bh = Math.max(1, Math.max(...ys) - by);
    const o = O.make('compound', { x: bx, y: by, w: bw, h: bh, rings: rings.map((r) => r.map((p) => [(p[0] - bx) / bw, (p[1] - by) / bh])) });
    STYLE.forEach((k) => { if (style[k] !== undefined) o[k] = JSON.parse(JSON.stringify(style[k])); });
    if (!o.fillOn) { o.fillOn = true; o.fill = style.stroke || o.fill; }
    return o;
  }

  PV.merge = function (op) {
    const d = doc();
    const sel = PV.oe.selected().slice().sort((a, b) => d.objects.indexOf(a) - d.objects.indexOf(b)); // bottom -> top
    if (sel.length < 2) { PV.ui.toast(PV.t('merge_need_two')); return; }
    if (sel.some((o) => !canMerge(o))) { PV.ui.toast(PV.t('merge_closed_only')); return; }
    // working box = union of bounding boxes
    const bs = sel.map(O.aabb);
    const pad = 4;
    const x0 = Math.floor(Math.min(...bs.map((b) => b.x))) - pad, y0 = Math.floor(Math.min(...bs.map((b) => b.y))) - pad;
    const x1 = Math.ceil(Math.max(...bs.map((b) => b.x + b.w))) + pad, y1 = Math.ceil(Math.max(...bs.map((b) => b.y + b.h))) + pad;
    const s = Math.min(2, Math.sqrt(3.5e6 / Math.max(1, (x1 - x0) * (y1 - y0))));
    const W = Math.max(2, Math.ceil((x1 - x0) * s)), H = Math.max(2, Math.ceil((y1 - y0) * s));
    const cov = sel.map((o) => coverage(o, x0, y0, W, H, s));
    const N = W * H;
    const results = [];
    if (op === 'fragment') {
      const sig = new Int32Array(N).fill(-1);
      const mem = new Map();
      for (let i = 0; i < N; i++) {
        let k = 0, any = false;
        for (let j = 0; j < cov.length; j++) if (cov[j][i] >= 0.5) { k |= 1 << j; any = true; }
        if (any) sig[i] = k;
      }
      // connected components per signature
      const lab = new Int32Array(N).fill(-1);
      let nl = 0;
      const comps = [];
      for (let i = 0; i < N; i++) {
        if (sig[i] < 0 || lab[i] >= 0) continue;
        const st = [i]; lab[i] = nl; const px = [];
        while (st.length) {
          const p = st.pop(); px.push(p);
          const x = p % W, y = (p / W) | 0;
          for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && lab[q] < 0 && sig[q] === sig[i]) { lab[q] = nl; st.push(q); }
        }
        comps.push({ sig: sig[i], px }); nl++;
        if (nl > 60) break;
      }
      comps.forEach((c) => {
        if (c.px.length < 6) return;
        const f = new Float32Array(N);
        // soft field: use the first covering object's antialiasing for smooth borders, restricted to the component
        c.px.forEach((p) => { f[p] = 1; });
        const loops = trace(blur1(f, W, H), W, H);
        let top = 0; for (let j = 0; j < sel.length; j++) if (c.sig & (1 << j)) top = j;
        const o = toObject(loops, s, x0, y0, sel[top]);
        if (o) results.push(o);
      });
    } else {
      const f = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        let v;
        if (op === 'union') { v = 0; for (const c of cov) v = Math.max(v, c[i]); }
        else if (op === 'intersect') { v = 1; for (const c of cov) v = Math.min(v, c[i]); }
        else if (op === 'subtract') { v = cov[0][i]; for (let j = 1; j < cov.length; j++) v = Math.min(v, 1 - cov[j][i]); }
        else { let n = 0; for (const c of cov) if (c[i] >= 0.5) n++; v = n % 2 ? 1 : 0; if (cov.length === 2) v = Math.abs(cov[0][i] - cov[1][i]); }
        f[i] = v;
      }
      const o = toObject(trace(f, W, H), s, x0, y0, sel[0]);
      if (o) results.push(o);
    }
    if (!results.length) { PV.ui.toast(PV.t('merge_empty')); return; }
    const topIdx = Math.max(...sel.map((o) => d.objects.indexOf(o)));
    const keep = d.objects.filter((o) => !sel.includes(o));
    const at = Math.min(keep.length, topIdx - sel.length + 1);
    d.objects = keep.slice(0, at).concat(results, keep.slice(at));
    PV.oe.setSel(results.map((o) => o.id));
    d.commit('merge shapes');
    PV.viewer.requestRender();
    if (PV.tools.renderPanel) PV.tools.renderPanel();
  };

  // tiny 3x3 box blur for the binary fragment masks (gives sub-pixel smooth borders)
  function blur1(f, W, H) {
    const o = new Float32Array(f.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; sum += xx >= 0 && yy >= 0 && xx < W && yy < H ? f[yy * W + xx] : 0; n++; }
      o[y * W + x] = sum / n;
    }
    return o;
  }
})();
