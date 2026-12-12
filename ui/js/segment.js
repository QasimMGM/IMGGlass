// Offline "smart" algorithms: subject detection, background removal, content-aware fill, perspective correction.
// These are classic image-processing methods (no downloaded AI model), best on clean, simple pictures.
(function () {
  const U = PV.util;
  const S = {};
  const tick = () => new Promise((r) => setTimeout(r, 0));

  S.downscale = (canvas, maxSide) => {
    const k = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const c = k < 1 ? U.resizeCanvas(canvas, canvas.width * k, canvas.height * k) : U.copyCanvas(canvas);
    return { c, k, img: c.getContext('2d').getImageData(0, 0, c.width, c.height) };
  };

  // mask array (0..255, w*h) -> upscale/blur to a new size
  S.maskToSize = (mask, w, h, W, H, blurPx = 0) => {
    const a = U.makeCanvas(w, h);
    const id = a.getContext('2d').createImageData(w, h);
    for (let i = 0; i < mask.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = mask[i]; }
    a.getContext('2d').putImageData(id, 0, 0);
    const b = U.makeCanvas(W, H);
    const g = b.getContext('2d');
    g.imageSmoothingQuality = 'high';
    if (blurPx > 0) g.filter = `blur(${blurPx}px)`;
    g.drawImage(a, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const out = new Uint8ClampedArray(W * H);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
    return out;
  };

  function otsu(hist, total) {
    let sum = 0;
    for (let i = 0; i < hist.length; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = 0;
    for (let i = 0; i < hist.length; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; th = i; }
    }
    return th;
  }

  function borderColors(img, k = 3) {
    const { data: d, width: w, height: h } = img;
    const pts = [];
    const step = Math.max(1, Math.floor((w + h) / 400));
    for (let x = 0; x < w; x += step) { pts.push(4 * x, 4 * ((h - 1) * w + x)); }
    for (let y = 0; y < h; y += step) { pts.push(4 * (y * w), 4 * (y * w + w - 1)); }
    const colors = pts.map((i) => [d[i], d[i + 1], d[i + 2]]);
    let cent = [];
    for (let i = 0; i < k; i++) cent.push(colors[Math.floor((i * colors.length) / k)].slice());
    for (let it = 0; it < 8; it++) {
      const sum = cent.map(() => [0, 0, 0, 0]);
      colors.forEach((c) => {
        let bi = 0, bd = 1e9;
        cent.forEach((m, i) => { const dd = (c[0] - m[0]) ** 2 + (c[1] - m[1]) ** 2 + (c[2] - m[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } });
        sum[bi][0] += c[0]; sum[bi][1] += c[1]; sum[bi][2] += c[2]; sum[bi][3]++;
      });
      cent = cent.map((m, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : m));
    }
    // drop clusters with very few members
    const counts = cent.map(() => 0);
    colors.forEach((c) => {
      let bi = 0, bd = 1e9;
      cent.forEach((m, i) => { const dd = (c[0] - m[0]) ** 2 + (c[1] - m[1]) ** 2 + (c[2] - m[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } });
      counts[bi]++;
    });
    return cent.filter((_, i) => counts[i] > colors.length * 0.08);
  }

  function label(mask, w, h) {
    const lab = new Int32Array(w * h);
    const sizes = [0];
    const stack = new Int32Array(w * h);
    let n = 0;
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || lab[s]) continue;
      n++;
      let sp = 0, cnt = 0;
      stack[sp++] = s; lab[s] = n;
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

  function morph(mask, w, h, r, dilate) {
    if (r < 1) return mask;
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    const init = dilate ? 0 : 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = init;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx < 0 || xx >= w) { if (!dilate) { v = 0; } continue; } const m = mask[y * w + xx]; if (dilate ? m : !m) { v = dilate ? 1 : 0; break; } }
      tmp[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = init;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy < 0 || yy >= h) { if (!dilate) { v = 0; } continue; } const m = tmp[yy * w + x]; if (dilate ? m : !m) { v = dilate ? 1 : 0; break; } }
      out[y * w + x] = v;
    }
    return out;
  }

  function fillHoles(mask, w, h) {
    const inv = new Uint8Array(w * h);
    for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
    const { lab, n } = label(inv, w, h);
    const touches = new Uint8Array(n + 1);
    for (let x = 0; x < w; x++) { touches[lab[x]] = 1; touches[lab[(h - 1) * w + x]] = 1; }
    for (let y = 0; y < h; y++) { touches[lab[y * w]] = 1; touches[lab[y * w + w - 1]] = 1; }
    const out = new Uint8Array(mask);
    for (let i = 0; i < out.length; i++) if (inv[i] && !touches[lab[i]]) out[i] = 1;
    return out;
  }

  // Detect the main subject by comparing every pixel to the colours found around the border.
  S.subjectMask = (canvas) => {
    const { c, img } = S.downscale(canvas, 360);
    const w = c.width, h = c.height, d = img.data;
    const bg = borderColors(img, 3);
    const dist = new Float32Array(w * h);
    const hist = new Uint32Array(256);
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      let md = 1e9;
      for (const m of bg) { const dd = Math.sqrt((d[i] - m[0]) ** 2 + (d[i + 1] - m[1]) ** 2 + (d[i + 2] - m[2]) ** 2); if (dd < md) md = dd; }
      dist[p] = md;
      hist[Math.min(255, Math.round(md / 1.8))]++;
    }
    const th = Math.max(18, otsu(hist, w * h) * 1.8 * 0.85);
    let mask = new Uint8Array(w * h);
    for (let p = 0; p < mask.length; p++) mask[p] = dist[p] > th ? 1 : 0;
    const r = Math.max(1, Math.round(Math.max(w, h) / 160));
    mask = morph(morph(mask, w, h, r, false), w, h, r, true);
    mask = morph(morph(mask, w, h, r * 2, true), w, h, r * 2, false);
    const { lab, n, sizes } = label(mask, w, h);
    if (!n) return new Uint8ClampedArray(canvas.width * canvas.height);
    const big = Math.max(...sizes);
    const keep = new Uint8Array(n + 1);
    for (let i = 1; i <= n; i++) keep[i] = sizes[i] >= big * 0.12 ? 1 : 0;
    for (let p = 0; p < mask.length; p++) mask[p] = keep[lab[p]] ? 1 : 0;
    mask = fillHoles(mask, w, h);
    const m255 = new Uint8ClampedArray(w * h);
    for (let p = 0; p < m255.length; p++) m255[p] = mask[p] ? 255 : 0;
    return S.maskToSize(m255, w, h, canvas.width, canvas.height, Math.max(0.6, canvas.width / w / 2));
  };

  // Remove a plain background: flood from the borders over pixels close to the border colours.
  S.removeBackground = (canvas, tol = 28, feather = 1.2, keepMask = null) => {
    const W = canvas.width, H = canvas.height;
    const { c, img } = S.downscale(canvas, 2200);
    const w = c.width, h = c.height, d = img.data;
    const bg = borderColors(img, 3);
    const lim = tol * 2.2;
    const near = (i) => {
      for (const m of bg) if (Math.sqrt((d[i] - m[0]) ** 2 + (d[i + 1] - m[1]) ** 2 + (d[i + 2] - m[2]) ** 2) <= lim) return true;
      return false;
    };
    const isBg = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0;
    const seed = (p) => { if (!isBg[p] && near(p * 4)) { isBg[p] = 1; stack[sp++] = p; } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      if (x > 0) seed(p - 1);
      if (x < w - 1) seed(p + 1);
      if (y > 0) seed(p - w);
      if (y < h - 1) seed(p + w);
    }
    let subject = new Uint8Array(w * h);
    for (let p = 0; p < subject.length; p++) subject[p] = isBg[p] ? 0 : 1;
    // remove tiny specks
    const { lab, n, sizes } = label(subject, w, h);
    if (n) {
      const big = Math.max(...sizes);
      const keep = new Uint8Array(n + 1);
      for (let i = 1; i <= n; i++) keep[i] = sizes[i] >= Math.max(30, big * 0.02) ? 1 : 0;
      for (let p = 0; p < subject.length; p++) subject[p] = keep[lab[p]] ? 1 : 0;
    }
    const m255 = new Uint8ClampedArray(w * h);
    for (let p = 0; p < m255.length; p++) m255[p] = subject[p] ? 255 : 0;
    return S.maskToSize(m255, w, h, W, H, feather);
  };

  // Remove one chosen colour (with a tolerance). edgeOnly: only the part of that colour connected to the
  // outer border is removed (the same colour inside the picture stays); otherwise every matching pixel goes.
  S.removeColor = (canvas, hex, tol = 28, feather = 1.2, edgeOnly = true) => {
    const W = canvas.width, H = canvas.height;
    const { c, img } = S.downscale(canvas, 2200);
    const w = c.width, h = c.height, d = img.data;
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '#ffffff') || [0, 'ff', 'ff', 'ff'];
    const kr = parseInt(m[1], 16), kg = parseInt(m[2], 16), kb = parseInt(m[3], 16);
    const lim2 = (tol * 2.2) ** 2;
    const near = (p) => { const i = p * 4; return d[i + 3] < 8 || ((d[i] - kr) ** 2 + (d[i + 1] - kg) ** 2 + (d[i + 2] - kb) ** 2 <= lim2); };
    const isBg = new Uint8Array(w * h);
    if (!edgeOnly) { for (let p = 0; p < w * h; p++) isBg[p] = near(p) ? 1 : 0; }
    else {
      const stack = new Int32Array(w * h);
      let sp = 0;
      const seed = (p) => { if (!isBg[p] && near(p)) { isBg[p] = 1; stack[sp++] = p; } };
      for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      while (sp) {
        const p = stack[--sp];
        const x = p % w, y = (p / w) | 0;
        if (x > 0) seed(p - 1);
        if (x < w - 1) seed(p + 1);
        if (y > 0) seed(p - w);
        if (y < h - 1) seed(p + w);
      }
    }
    const m255 = new Uint8ClampedArray(w * h);
    for (let p = 0; p < m255.length; p++) m255[p] = isBg[p] ? 0 : 255;
    return S.maskToSize(m255, w, h, W, H, feather);
  };

  // Apply an alpha mask (Uint8ClampedArray w*h) to a canvas -> new canvas with transparency
  S.applyAlpha = (canvas, alpha) => {
    const out = U.copyCanvas(canvas);
    const g = out.getContext('2d');
    const id = g.getImageData(0, 0, out.width, out.height);
    for (let p = 0, i = 3; p < alpha.length; p++, i += 4) id.data[i] = Math.min(id.data[i], alpha[p]);
    g.putImageData(id, 0, 0);
    return out;
  };

  // ---------- content-aware fill (exemplar based, onion-peel) ----------
  // mask: Uint8ClampedArray(w*h) where >127 means "fill this". Modifies canvas in place.
  S.inpaint = async (canvas, mask, onProgress) => {
    const W = canvas.width, H = canvas.height;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return false;
    const margin = Math.max(30, Math.round(Math.max(x1 - x0, y1 - y0) * 0.9));
    const rx = Math.max(0, x0 - margin), ry = Math.max(0, y0 - margin);
    const rw = Math.min(W, x1 + margin + 1) - rx, rh = Math.min(H, y1 + margin + 1) - ry;
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(rx, ry, rw, rh);
    const d = img.data;
    const hole = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) hole[y * rw + x] = mask[(y + ry) * W + x + rx] > 127 ? 1 : 0;
    const grown = morph(hole, rw, rh, 2, true);
    const known = new Uint8Array(rw * rh);
    for (let p = 0; p < known.length; p++) known[p] = grown[p] ? 0 : 1;
    const P = 2;
    // candidate source centres: original known pixels whose whole patch is known
    const cands = [];
    const total = rw * rh;
    const wantC = 4000;
    for (let tries = 0; tries < wantC * 6 && cands.length < wantC; tries++) {
      const x = P + Math.floor(Math.random() * (rw - 2 * P)), y = P + Math.floor(Math.random() * (rh - 2 * P));
      let ok = true;
      for (let dy = -P; dy <= P && ok; dy++) for (let dx = -P; dx <= P; dx++) if (!known[(y + dy) * rw + x + dx]) { ok = false; break; }
      if (ok) cands.push(y * rw + x);
    }
    if (!cands.length) return false;
    const srcOf = new Int32Array(total).fill(-1);
    // peel layers
    let layer = [];
    const isEdge = (p) => {
      const x = p % rw, y = (p / rw) | 0;
      return (x > 0 && known[p - 1]) || (x < rw - 1 && known[p + 1]) || (y > 0 && known[p - rw]) || (y < rh - 1 && known[p + rw]);
    };
    let remaining = 0;
    for (let p = 0; p < total; p++) if (!known[p]) remaining++;
    const startRemaining = remaining;
    let done = 0;
    const N = 36;
    while (remaining > 0) {
      layer = [];
      for (let p = 0; p < total; p++) if (!known[p] && isEdge(p)) layer.push(p);
      if (!layer.length) break;
      for (let li = 0; li < layer.length; li++) {
        const p = layer[li];
        const px = p % rw, py = (p / rw) | 0;
        const nb = [];
        for (let dy = -P; dy <= P; dy++) for (let dx = -P; dx <= P; dx++) {
          const xx = px + dx, yy = py + dy;
          if (xx < 0 || yy < 0 || xx >= rw || yy >= rh) continue;
          const q = yy * rw + xx;
          if (known[q]) nb.push([dx, dy, d[q * 4], d[q * 4 + 1], d[q * 4 + 2]]);
        }
        let best = -1, bestCost = 1e18;
        const tryC = (c) => {
          const cx = c % rw, cy = (c / rw) | 0;
          if (cx < P || cy < P || cx >= rw - P || cy >= rh - P) return;
          let cost = 0;
          for (let k = 0; k < nb.length; k++) {
            const q = ((cy + nb[k][1]) * rw + cx + nb[k][0]) * 4;
            if (!known[(cy + nb[k][1]) * rw + cx + nb[k][0]]) return;
            const dr = d[q] - nb[k][2], dg = d[q + 1] - nb[k][3], db = d[q + 2] - nb[k][4];
            cost += dr * dr + dg * dg + db * db;
            if (cost >= bestCost) return;
          }
          if (cost < bestCost) { bestCost = cost; best = c; }
        };
        for (let k = 0; k < N; k++) tryC(cands[(Math.random() * cands.length) | 0]);
        // coherence: reuse the sources chosen by neighbours
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dx, dy]) => {
          const xx = px + dx, yy = py + dy;
          if (xx < 0 || yy < 0 || xx >= rw || yy >= rh) return;
          const s = srcOf[yy * rw + xx];
          if (s >= 0) { const sx = (s % rw) - dx, sy = ((s / rw) | 0) - dy; if (sx >= 0 && sy >= 0 && sx < rw && sy < rh) tryC(sy * rw + sx); }
        });
        if (best < 0) best = cands[(Math.random() * cands.length) | 0];
        srcOf[p] = best;
        d[p * 4] = d[best * 4]; d[p * 4 + 1] = d[best * 4 + 1]; d[p * 4 + 2] = d[best * 4 + 2]; d[p * 4 + 3] = 255;
        known[p] = 1; remaining--; done++;
        if (done % 1200 === 0) { if (onProgress) onProgress(done / startRemaining); await tick(); }
      }
    }
    // write back only where the (grown) hole was, then soften the seam a little
    const orig = ctx.getImageData(rx, ry, rw, rh);
    for (let p = 0; p < total; p++) {
      if (grown[p]) { orig.data[p * 4] = d[p * 4]; orig.data[p * 4 + 1] = d[p * 4 + 1]; orig.data[p * 4 + 2] = d[p * 4 + 2]; orig.data[p * 4 + 3] = 255; }
    }
    ctx.putImageData(orig, rx, ry);
    if (onProgress) onProgress(1);
    return true;
  };

  // ---------- perspective (document) ----------
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let mx = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[mx][i])) mx = r;
      [A[i], A[mx]] = [A[mx], A[i]]; [b[i], b[mx]] = [b[mx], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      x[i] = s / A[i][i];
    }
    return x;
  }

  // quad: 4 points [x,y] in order TL, TR, BR, BL (image coords). Returns a new canvas.
  S.perspective = (canvas, quad) => {
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const W = Math.max(8, Math.round((dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2));
    const H = Math.max(8, Math.round((dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2));
    // homography mapping output (u,v) -> source (x,y)
    const dst = [[0, 0], [W, 0], [W, H], [0, H]];
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = dst[i], [x, y] = quad[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const m = solve(A, b);
    const src = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const sw = canvas.width, sh = canvas.height, sd = src.data;
    const out = U.makeCanvas(W, H);
    const og = out.getContext('2d');
    const oi = og.createImageData(W, H);
    const od = oi.data;
    for (let v = 0; v < H; v++) {
      for (let u = 0; u < W; u++) {
        const den = m[6] * u + m[7] * v + 1;
        const x = (m[0] * u + m[1] * v + m[2]) / den, y = (m[3] * u + m[4] * v + m[5]) / den;
        const o = (v * W + u) * 4;
        if (x < 0 || y < 0 || x > sw - 1 || y > sh - 1) { od[o + 3] = 0; continue; }
        const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
        const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        for (let c = 0; c < 4; c++) {
          od[o + c] = sd[i00 + c] * (1 - fx) * (1 - fy) + sd[i10 + c] * fx * (1 - fy) + sd[i01 + c] * (1 - fx) * fy + sd[i11 + c] * fx * fy;
        }
      }
    }
    og.putImageData(oi, 0, 0);
    return out;
  };

  // guess the 4 corners of a page-like bright area; returns [[x,y]x4] TL,TR,BR,BL (image coords)
  S.detectDocument = (canvas) => {
    const { c, k, img } = S.downscale(canvas, 320);
    const w = c.width, h = c.height, d = img.data;
    const lum = new Float32Array(w * h);
    const hist = new Uint32Array(256);
    for (let p = 0, i = 0; p < lum.length; p++, i += 4) { lum[p] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; hist[lum[p] | 0]++; }
    const th = otsu(hist, w * h);
    let mask = new Uint8Array(w * h);
    for (let p = 0; p < mask.length; p++) mask[p] = lum[p] > th ? 1 : 0;
    const r = Math.max(1, Math.round(w / 100));
    mask = morph(morph(mask, w, h, r, false), w, h, r, true);
    const { lab, n, sizes } = label(mask, w, h);
    const fallback = () => { const m = Math.round(Math.min(canvas.width, canvas.height) * 0.06); return [[m, m], [canvas.width - m, m], [canvas.width - m, canvas.height - m], [m, canvas.height - m]]; };
    if (!n) return fallback();
    let bi = 1;
    for (let i = 2; i <= n; i++) if (sizes[i] > sizes[bi]) bi = i;
    if (sizes[bi] < w * h * 0.12) return fallback();
    let tl = null, tr = null, br = null, bl = null;
    let sTL = 1e9, sTR = -1e9, sBR = -1e9, sBL = 1e9;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (lab[y * w + x] !== bi) continue;
      const s = x + y, df = x - y;
      if (s < sTL) { sTL = s; tl = [x, y]; }
      if (df > sTR) { sTR = df; tr = [x, y]; }
      if (s > sBR) { sBR = s; br = [x, y]; }
      if (df < sBL) { sBL = df; bl = [x, y]; }
    }
    return [tl, tr, br, bl].map((p) => [p[0] / k, p[1] / k]);
  };

  PV.seg = S;
})();
