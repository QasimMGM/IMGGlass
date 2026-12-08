// Document corner detection (classic image processing, no model):
//  1. trim solid dark/bright borders (screenshots, letterboxing)
//  2. several foreground candidates (brightness, colour distance from the border, low chroma, closed edges)
//  3. each candidate -> max-area quadrilateral of its convex hull -> side lines refined by robust line fits
//  4. candidates scored by edge support, solidity, angles and area; the best one wins (or "uncertain")
// Also: S.snapCorner() pulls a dragged corner to the nearest strong image corner (Shi-Tomasi).
(function () {
  const S = PV.seg;
  const U = PV.util;

  function otsuArr(vals, total, bins) {
    const hist = new Uint32Array(bins);
    for (let i = 0; i < vals.length; i++) hist[vals[i]]++;
    let sum = 0;
    for (let i = 0; i < bins; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = -1, th = 0;
    for (let i = 0; i < bins; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = i; }
    }
    return th;
  }

  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0, n = 0; const o = y * w;
      for (let x = -r; x <= r; x++) if (x >= 0 && x < w) { s += src[o + x]; n++; }
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / n;
        const a = x - r, b = x + r + 1;
        if (a >= 0) { s -= src[o + a]; n--; }
        if (b < w) { s += src[o + b]; n++; }
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let y = -r; y <= r; y++) if (y >= 0 && y < h) { s += tmp[y * w + x]; n++; }
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / n;
        const a = y - r, b = y + r + 1;
        if (a >= 0) { s -= tmp[a * w + x]; n--; }
        if (b < h) { s += tmp[b * w + x]; n++; }
      }
    }
    return out;
  }

  // binary morphology (square element) via box blur
  function morph(mask, w, h, r, dilate) {
    const f = new Float32Array(w * h);
    for (let i = 0; i < f.length; i++) f[i] = mask[i];
    const b = boxBlur(f, w, h, r);
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = dilate ? (b[i] > 0.001 ? 1 : 0) : (b[i] > 0.999 ? 1 : 0);
    return out;
  }

  function components(mask, w, h) {
    const lab = new Int32Array(w * h), sizes = [0];
    const stack = new Int32Array(w * h);
    let n = 0;
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || lab[s]) continue;
      n++; let sp = 0, cnt = 0; stack[sp++] = s; lab[s] = n;
      while (sp) {
        const p = stack[--sp]; cnt++;
        const x = p % w, y = (p / w) | 0;
        if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = n; stack[sp++] = p - w; }
        if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = n; stack[sp++] = p + w; }
      }
      sizes.push(cnt);
    }
    return { lab, n, sizes };
  }

  function fillHoles(mask, w, h) {
    const bg = new Uint8Array(w * h), stack = [];
    const push = (p) => { if (!mask[p] && !bg[p]) { bg[p] = 1; stack.push(p); } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w);
    }
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = bg[i] ? 0 : 1;
    return out;
  }

  // ---- 1. trim solid borders --------------------------------------------------------------
  function trimBorders(lum, w, h) {
    let x0 = 0, y0 = 0, x1 = w, y1 = h;
    const solid = (cnt, tot) => cnt >= tot * 0.88;
    const rowSolid = (y) => { let dk = 0, br = 0; for (let x = x0; x < x1; x++) { const v = lum[y * w + x]; if (v < 40) dk++; else if (v > 240) br++; } return solid(dk, x1 - x0) || solid(br, x1 - x0); };
    const colSolid = (x) => { let dk = 0, br = 0; for (let y = y0; y < y1; y++) { const v = lum[y * w + x]; if (v < 40) dk++; else if (v > 240) br++; } return solid(dk, y1 - y0) || solid(br, y1 - y0); };
    for (let pass = 0; pass < 2; pass++) {
      const mx = Math.round(w * 0.35), my = Math.round(h * 0.35);
      let c = 0; while (y0 < y1 - 10 && c < my && rowSolid(y0)) { y0++; c++; }
      c = 0; while (y1 > y0 + 10 && c < my && rowSolid(y1 - 1)) { y1--; c++; }
      c = 0; while (x0 < x1 - 10 && c < mx && colSolid(x0)) { x0++; c++; }
      c = 0; while (x1 > x0 + 10 && c < mx && colSolid(x1 - 1)) { x1--; c++; }
    }
    return { x0, y0, x1, y1 };
  }

  // ---- geometry ---------------------------------------------------------------------------
  function hullOf(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  function rdp(poly, eps) { // simplify a closed convex polygon by dropping near-collinear vertices
    let pts = poly.slice();
    let changed = true;
    while (changed && pts.length > 4) {
      changed = false;
      let bi = -1, bd = eps;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
        const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const dist = Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L;
        if (dist < bd) { bd = dist; bi = i; }
      }
      if (bi >= 0) { pts.splice(bi, 1); changed = true; }
    }
    return pts;
  }

  function maxAreaQuad(poly) {
    const n = poly.length;
    if (n <= 4) return poly.slice();
    const tri = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    let best = -1, bq = null;
    for (let i = 0; i < n - 3; i++) for (let j = i + 1; j < n - 2; j++) for (let k = j + 1; k < n - 1; k++) {
      const a1 = tri(poly[i], poly[j], poly[k]);
      for (let l = k + 1; l < n; l++) {
        const a = a1 + tri(poly[i], poly[k], poly[l]);
        if (a > best) { best = a; bq = [i, j, k, l]; }
      }
    }
    return bq.map((i) => poly[i]);
  }

  function orderQuad(q) { // TL, TR, BR, BL
    const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    const s = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)); // clockwise on screen
    let st = 0, bs = 1e18;
    s.forEach((p, i) => { const v = p[0] + p[1]; if (v < bs) { bs = v; st = i; } });
    return [s[st], s[(st + 1) % 4], s[(st + 2) % 4], s[(st + 3) % 4]];
  }

  function quadArea(q) {
    let a = 0;
    for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; a += p[0] * r[1] - r[0] * p[1]; }
    return Math.abs(a) / 2;
  }

  function fitLine(pts) { // total least squares, trimmed; returns {p:[x,y], d:[dx,dy]}
    let use = pts;
    let line = null;
    for (let it = 0; it < 4; it++) {
      let mx = 0, my = 0; use.forEach((p) => { mx += p[0]; my += p[1]; }); mx /= use.length; my /= use.length;
      let sxx = 0, syy = 0, sxy = 0;
      use.forEach((p) => { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      line = { p: [mx, my], d: [Math.cos(ang), Math.sin(ang)] };
      const res = pts.map((p) => Math.abs((p[0] - mx) * -line.d[1] + (p[1] - my) * line.d[0]));
      const sorted = res.slice().sort((a, b) => a - b);
      const lim = Math.max(1.2, sorted[Math.floor(sorted.length * 0.5)] * 2.5);
      const nu = pts.filter((p, i) => res[i] <= lim);
      if (nu.length < 6 || nu.length === use.length) break;
      use = nu;
    }
    return line;
  }

  function intersect(a, b) {
    const det = a.d[0] * -b.d[1] + a.d[1] * b.d[0];
    if (Math.abs(det) < 1e-6) return null;
    const rx = b.p[0] - a.p[0], ry = b.p[1] - a.p[1];
    const t = (rx * -b.d[1] + ry * b.d[0]) / det;
    return [a.p[0] + a.d[0] * t, a.p[1] + a.d[1] * t];
  }

  // ---- candidate -> quad ------------------------------------------------------------------
  function quadFromMask(mask, w, h) {
    // boundary pixels (not counting the image frame) and everything for the hull
    const edgePts = [], hullPts = [];
    let area = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x; if (!mask[p]) continue; area++;
      const l = x > 0 ? mask[p - 1] : -1, r = x < w - 1 ? mask[p + 1] : -1, u = y > 0 ? mask[p - w] : -1, dn = y < h - 1 ? mask[p + w] : -1;
      if (l === 0 || r === 0 || u === 0 || dn === 0) { edgePts.push([x + 0.5, y + 0.5]); hullPts.push([x + 0.5, y + 0.5]); }
      else if (l === -1 || r === -1 || u === -1 || dn === -1) hullPts.push([x + 0.5, y + 0.5]);
    }
    if (hullPts.length < 12) return null;
    let hull = hullOf(hullPts);
    const diag = Math.hypot(w, h);
    let poly = hull;
    for (let e = 0.006; poly.length > 44 && e < 0.1; e *= 1.5) poly = rdp(hull, e * diag);
    if (poly.length < 4) return null;
    let q = orderQuad(maxAreaQuad(poly));
    // refine each side with a robust line fit on boundary pixels
    const tol = Math.max(2.5, diag * 0.018);
    const lines = [];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      const near = [];
      for (const p of edgePts) {
        const t = ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / L;
        if (t < 0.04 || t > 0.96) continue;
        const dist = Math.abs((p[0] - a[0]) * -uy + (p[1] - a[1]) * ux);
        if (dist <= tol) near.push(p);
      }
      lines.push(near.length >= Math.max(8, L * 0.25) ? fitLine(near) : { p: a, d: [ux, uy] });
    }
    const q2 = [];
    for (let i = 0; i < 4; i++) {
      const c = intersect(lines[(i + 3) % 4], lines[i]);
      q2.push(c && Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) < diag * 0.08 ? c : q[i]);
    }
    return { quad: q2, area };
  }

  // ---- scoring ----------------------------------------------------------------------------
  function scoreQuad(q, comp, ctx) {
    const { w, h, lum, rgb } = ctx;
    const A = quadArea(q);
    if (A < w * h * 0.1) return 0;
    // angles
    let angS = 1;
    for (let i = 0; i < 4; i++) {
      const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4];
      const v1 = [p[0] - c[0], p[1] - c[1]], v2 = [n[0] - c[0], n[1] - c[1]];
      const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / ((Math.hypot(...v1) * Math.hypot(...v2)) || 1);
      const deg = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
      if (deg < 55 || deg > 125) angS = Math.min(angS, 0.2); else if (deg < 65 || deg > 115) angS = Math.min(angS, 0.7);
    }
    // edge support along the 4 sides
    const px = (x, y) => { x = Math.max(0, Math.min(w - 1, Math.round(x))); y = Math.max(0, Math.min(h - 1, Math.round(y))); return (y * w + x) * 3; };
    let sup = 0, cnt = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; // normal
      const onFrame = (p) => p[0] < 3 || p[1] < 3 || p[0] > w - 3 || p[1] > h - 3;
      if (onFrame(a) && onFrame(b)) { sup += 0.6 * 20; cnt += 20; continue; } // runs along the image border: neutral
      let good = 0, tot = 0;
      for (let s = 0; s < 24; s++) {
        const t = 0.05 + 0.9 * (s / 23), x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const xi = x + nx * 3, yi = y + ny * 3, xo = x - nx * 3, yo = y - ny * 3;
        if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi > w - 1 || xo > w - 1 || yi > h - 1 || yo > h - 1) continue;
        const pi = px(xi, yi), po = px(xo, yo);
        const dr = rgb[pi] - rgb[po], dg = rgb[pi + 1] - rgb[po + 1], db = rgb[pi + 2] - rgb[po + 2];
        if (Math.sqrt(dr * dr + dg * dg + db * db) > 22) good++;
        tot++;
      }
      sup += tot ? (good / tot) * 20 : 0.5 * 20; cnt += 20;
    }
    const edgeS = sup / cnt;
    const solid = Math.min(1, comp.area / A);
    const solidS = solid < 0.7 ? solid * 0.5 : Math.min(1, solid) ;
    const afr = A / (w * h);
    const areaS = afr > 0.985 ? 0.5 : Math.min(1, afr / 0.3);
    return 0.45 * edgeS + 0.25 * solidS + 0.15 * angS + 0.15 * areaS;
  }

  // ---- candidate masks ----------------------------------------------------------------------
  function candidates(ctx) {
    const { w, h, lum, rgb } = ctx;
    const N = w * h, out = [];
    // A: brighter than the background (Otsu)
    {
      const v = new Uint8Array(N); for (let i = 0; i < N; i++) v[i] = lum[i] | 0;
      const th = otsuArr(v, N, 256); const m = new Uint8Array(N);
      for (let i = 0; i < N; i++) m[i] = lum[i] > th ? 1 : 0;
      out.push(m);
    }
    // B: colour distance from the colour of the frame ring
    {
      const ring = Math.max(2, Math.round(Math.min(w, h) * 0.03)), rs = [], gs = [], bs = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < ring || y < ring || x >= w - ring || y >= h - ring) { const p = (y * w + x) * 3; rs.push(rgb[p]); gs.push(rgb[p + 1]); bs.push(rgb[p + 2]); }
      const med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
      const mr = med(rs), mg = med(gs), mb = med(bs);
      const dist = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const dr = rgb[i * 3] - mr, dg = rgb[i * 3 + 1] - mg, db = rgb[i * 3 + 2] - mb; dist[i] = Math.min(255, Math.sqrt(dr * dr + dg * dg + db * db) * 0.58); }
      const th = otsuArr(dist, N, 256); const m = new Uint8Array(N);
      for (let i = 0; i < N; i++) m[i] = dist[i] > th ? 1 : 0;
      out.push(m);
    }
    // C: low chroma and not dark (paper on a coloured background)
    {
      const sat = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; sat[i] = Math.max(r, g, b) - Math.min(r, g, b); }
      const th = otsuArr(sat, N, 256); const m = new Uint8Array(N);
      for (let i = 0; i < N; i++) m[i] = sat[i] <= th && lum[i] > 70 ? 1 : 0;
      out.push(m);
    }
    // D: closed edges -> everything not reachable from the frame
    {
      const g = boxBlur(lum, w, h, 1), mag = new Float32Array(N);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const gx = g[p - w + 1] + 2 * g[p + 1] + g[p + w + 1] - g[p - w - 1] - 2 * g[p - 1] - g[p + w - 1];
        const gy = g[p + w - 1] + 2 * g[p + w] + g[p + w + 1] - g[p - w - 1] - 2 * g[p - w] - g[p - w + 1];
        mag[p] = Math.sqrt(gx * gx + gy * gy);
      }
      const sorted = Float32Array.from(mag).sort(); const th = Math.max(40, sorted[Math.floor(N * 0.86)]);
      let e = new Uint8Array(N); for (let i = 0; i < N; i++) e[i] = mag[i] > th ? 1 : 0;
      e = morph(e, w, h, 1, true);
      const bg = new Uint8Array(N), st = [];
      const push = (p) => { if (!e[p] && !bg[p]) { bg[p] = 1; st.push(p); } };
      for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
      while (st.length) { const p = st.pop(), x = p % w, y = (p / w) | 0; if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w); }
      const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = bg[i] ? 0 : 1;
      out.push(morph(m, w, h, 1, false));
    }
    return out;
  }

  // returns [[x,y] x4] TL,TR,BR,BL in image coordinates; the array has .uncertain = true when no good page was found
  S.detectDocument = (canvas) => {
    const { c, k, img } = S.downscale(canvas, 480);
    const W0 = c.width, H0 = c.height, d = img.data;
    const lum0 = new Float32Array(W0 * H0);
    for (let p = 0, i = 0; p < lum0.length; p++, i += 4) lum0[p] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const roi = trimBorders(lum0, W0, H0);
    const w = roi.x1 - roi.x0, h = roi.y1 - roi.y0;
    const rgb = new Uint8Array(w * h * 3), lum = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((y + roi.y0) * W0 + x + roi.x0) * 4, o = y * w + x;
      rgb[o * 3] = d[s]; rgb[o * 3 + 1] = d[s + 1]; rgb[o * 3 + 2] = d[s + 2]; lum[o] = lum0[(y + roi.y0) * W0 + x + roi.x0];
    }
    const ctx = { w, h, lum, rgb };
    const r = Math.max(1, Math.round(w / 110));
    let best = null, bestScore = 0;
    for (const raw of candidates(ctx)) {
      let m = morph(morph(raw, w, h, r, false), w, h, r, true);
      m = morph(morph(m, w, h, r, true), w, h, r, false);
      const { lab, n, sizes } = components(m, w, h);
      const ids = [];
      for (let i = 1; i <= n; i++) if (sizes[i] > w * h * 0.08) ids.push(i);
      ids.sort((a, b) => sizes[b] - sizes[a]);
      for (const id of ids.slice(0, 2)) {
        const cm = new Uint8Array(w * h);
        for (let i = 0; i < cm.length; i++) cm[i] = lab[i] === id ? 1 : 0;
        const filled = fillHoles(cm, w, h);
        const res = quadFromMask(filled, w, h);
        if (!res) continue;
        const sc = scoreQuad(res.quad, res, ctx);
        if (sc > bestScore) { bestScore = sc; best = res.quad; }
      }
    }
    const fb = (uncertain) => {
      const mx = Math.round(Math.min(canvas.width, canvas.height) * 0.06);
      const q = [[mx, mx], [canvas.width - mx, mx], [canvas.width - mx, canvas.height - mx], [mx, canvas.height - mx]];
      q.uncertain = uncertain; return q;
    };
    if (!best || bestScore < 0.55) return fb(true);
    const clampX = (v) => Math.max(0, Math.min(canvas.width, v)), clampY = (v) => Math.max(0, Math.min(canvas.height, v));
    const out = best.map((p) => [clampX((p[0] + roi.x0) / k), clampY((p[1] + roi.y0) / k)]);
    out.score = bestScore;
    return out;
  };

  // ---- magnet for dragged corners -----------------------------------------------------------
  const cache = { key: null, map: null };
  function cornerMap(canvas, key) {
    if (cache.key === key && cache.map) return cache.map;
    const { c, k, img } = S.downscale(canvas, 900);
    const w = c.width, h = c.height, d = img.data;
    const g = new Float32Array(w * h);
    for (let p = 0, i = 0; p < g.length; p++, i += 4) g[p] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const gb = boxBlur(g, w, h, 1);
    const ixx = new Float32Array(w * h), iyy = new Float32Array(w * h), ixy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx = (gb[p + 1] - gb[p - 1]) / 2, gy = (gb[p + w] - gb[p - w]) / 2;
      ixx[p] = gx * gx; iyy[p] = gy * gy; ixy[p] = gx * gy;
    }
    const a = boxBlur(ixx, w, h, 2), b = boxBlur(ixy, w, h, 2), cc = boxBlur(iyy, w, h, 2);
    const resp = new Float32Array(w * h);
    let mx = 0;
    for (let p = 0; p < resp.length; p++) {
      const t = (a[p] + cc[p]) / 2, dd = Math.sqrt(((a[p] - cc[p]) / 2) ** 2 + b[p] * b[p]);
      resp[p] = t - dd; if (resp[p] > mx) mx = resp[p];
    }
    cache.key = key; cache.map = { resp, w, h, k, mx };
    return cache.map;
  }

  // pt in image coordinates, radius in image pixels; returns the snapped point (or pt itself)
  S.snapCorner = (canvas, key, pt, radius) => {
    try {
      const m = cornerMap(canvas, key);
      const R = Math.max(2, Math.round(radius * m.k));
      const cx = Math.round(pt[0] * m.k), cy = Math.round(pt[1] * m.k);
      let best = 0, bx = -1, by = -1;
      for (let y = Math.max(1, cy - R); y <= Math.min(m.h - 2, cy + R); y++) for (let x = Math.max(1, cx - R); x <= Math.min(m.w - 2, cx + R); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
        const v = m.resp[y * m.w + x];
        // weight so that a nearby corner beats a slightly stronger far one
        const wv = v * (1 - 0.35 * Math.hypot(x - cx, y - cy) / R);
        if (wv > best) { best = wv; bx = x; by = y; }
      }
      if (bx < 0 || best < m.mx * 0.12) return pt;
      return [(bx + 0.5) / m.k, (by + 0.5) / m.k];
    } catch (e) { return pt; }
  };
})();
