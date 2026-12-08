// Pixel processing (pure functions on ImageData-like objects: {data, width, height})
(function () {
  const px = {};

  // ---------- blur ----------
  // One box-blur pass over RGBA data with edge clamping, O(n) regardless of radius
  function boxPass(src, dst, w, h, r, horizontal) {
    const win = 2 * r + 1;
    const outer = horizontal ? h : w;
    const inner = horizontal ? w : h;
    const stepIn = horizontal ? 4 : w * 4;
    const stepOut = horizontal ? w * 4 : 4;
    for (let o = 0; o < outer; o++) {
      const base = o * stepOut;
      for (let c = 0; c < 4; c++) {
        const first = src[base + c];
        let sum = first * r;
        for (let i = 0; i <= r; i++) sum += src[base + Math.min(i, inner - 1) * stepIn + c];
        for (let i = 0; i < inner; i++) {
          dst[base + i * stepIn + c] = (sum / win + 0.5) | 0;
          const add = src[base + Math.min(i + r + 1, inner - 1) * stepIn + c];
          const sub = src[base + Math.max(i - r, 0) * stepIn + c];
          sum += add - sub;
        }
      }
    }
  }

  // Approximate gaussian blur with 3 box passes (in place)
  px.blur = function (img, radius) {
    radius = Math.round(radius);
    if (radius < 1) return;
    const { data, width: w, height: h } = img;
    const r = Math.max(1, Math.round(radius * 0.58));
    const tmp = new Uint8ClampedArray(data.length);
    for (let i = 0; i < 3; i++) {
      boxPass(data, tmp, w, h, r, true);
      boxPass(tmp, data, w, h, r, false);
    }
  };

  px.sharpen = function (img, amount, radius = 2) {
    if (amount <= 0) return;
    const d = img.data;
    const blurred = new Uint8ClampedArray(d);
    px.blur({ data: blurred, width: img.width, height: img.height }, radius);
    const k = amount / 50; // 0..2
    for (let i = 0; i < d.length; i += 4) {
      d[i] += k * (d[i] - blurred[i]);
      d[i + 1] += k * (d[i + 1] - blurred[i + 1]);
      d[i + 2] += k * (d[i + 2] - blurred[i + 2]);
    }
  };

  // ---------- curves ----------
  // points: [[x,y],...] in 0..255 ; returns Uint8ClampedArray(256) (monotone cubic interpolation)
  px.curveLUT = function (points) {
    const lut = new Uint8ClampedArray(256);
    const pts = points.slice().sort((a, b) => a[0] - b[0]);
    if (pts[0][0] > 0) pts.unshift([0, pts[0][1]]);
    if (pts[pts.length - 1][0] < 255) pts.push([255, pts[pts.length - 1][1]]);
    const n = pts.length;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const dx = [], m = [], tg = new Array(n);
    for (let i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i] || 1e-6; m[i] = (ys[i + 1] - ys[i]) / dx[i]; }
    tg[0] = m[0]; tg[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) tg[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { tg[i] = 0; tg[i + 1] = 0; continue; }
      const a = tg[i] / m[i], b = tg[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); tg[i] = t * a * m[i]; tg[i + 1] = t * b * m[i]; }
    }
    let seg = 0;
    for (let x = 0; x < 256; x++) {
      while (seg < n - 2 && x > xs[seg + 1]) seg++;
      const t = (x - xs[seg]) / dx[seg];
      const t2 = t * t, t3 = t2 * t;
      const v = (2 * t3 - 3 * t2 + 1) * ys[seg] + (t3 - 2 * t2 + t) * dx[seg] * tg[seg] +
        (-2 * t3 + 3 * t2) * ys[seg + 1] + (t3 - t2) * dx[seg] * tg[seg + 1];
      lut[x] = v;
    }
    return lut;
  };

  // ---------- adjustments ----------
  px.defaultAdjust = () => ({
    brightness: 0, contrast: 0, highlights: 0, shadows: 0, hue: 0, saturation: 0,
    inBlack: 0, inWhite: 255, gamma: 1, outBlack: 0, outWhite: 255,
    curve: [[0, 0], [255, 255]], sharpen: 0, blur: 0,
  });

  px.isDefaultAdjust = (p) => {
    const d = px.defaultAdjust();
    for (const k in d) { if (k !== 'curve' && p[k] !== d[k]) return false; }
    return p.curve.length === 2 && p.curve[0][1] === 0 && p.curve[1][1] === 255;
  };

  px.toneLUT = function (p) {
    const lut = new Uint8ClampedArray(256);
    const c = p.contrast * 2.55;
    const cf = (259 * (c + 255)) / (255 * (259 - c));
    const curve = px.curveLUT(p.curve);
    const span = Math.max(1, p.inWhite - p.inBlack);
    for (let i = 0; i < 256; i++) {
      let v = (i - p.inBlack) / span;
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      v = Math.pow(v, 1 / Math.max(0.05, p.gamma));
      v = p.outBlack + v * (p.outWhite - p.outBlack);
      v += p.brightness * 2.55;
      v = cf * (v - 128) + 128;
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      lut[i] = curve[Math.round(v)];
    }
    return lut;
  };

  px.applyAdjust = function (img, p) {
    const d = img.data;
    const lut = px.toneLUT(p);
    const sh = p.shadows / 100, hi = p.highlights / 100;
    const useSH = sh !== 0 || hi !== 0;
    const sat = 1 + p.saturation / 100;
    const useSat = p.saturation !== 0;
    const useHue = p.hue !== 0;
    let m0, m1, m2, m3, m4, m5, m6, m7, m8;
    if (useHue) {
      const a = (p.hue * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
      m0 = 0.213 + cs * 0.787 - sn * 0.213; m1 = 0.715 - cs * 0.715 - sn * 0.715; m2 = 0.072 - cs * 0.072 + sn * 0.928;
      m3 = 0.213 - cs * 0.213 + sn * 0.143; m4 = 0.715 + cs * 0.285 + sn * 0.14; m5 = 0.072 - cs * 0.072 - sn * 0.283;
      m6 = 0.213 - cs * 0.213 - sn * 0.787; m7 = 0.715 - cs * 0.715 + sn * 0.715; m8 = 0.072 + cs * 0.928 + sn * 0.072;
    }
    for (let i = 0; i < d.length; i += 4) {
      let r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
      if (useSH) {
        const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const add = sh * (1 - l) * (1 - l) * 70 + hi * l * l * 70;
        r += add; g += add; b += add;
      }
      if (useSat) {
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
      }
      if (useHue) {
        const nr = m0 * r + m1 * g + m2 * b, ng = m3 * r + m4 * g + m5 * b, nb = m6 * r + m7 * g + m8 * b;
        r = nr; g = ng; b = nb;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
    if (p.blur > 0) px.blur(img, p.blur);
    if (p.sharpen > 0) px.sharpen(img, p.sharpen);
  };

  // ---------- histogram ----------
  px.histogram = function (img) {
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    const d = img.data;
    const step = Math.max(1, Math.floor((d.length / 4) / 300000)) * 4;
    for (let i = 0; i < d.length; i += step) {
      if (d[i + 3] === 0) continue;
      r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++;
      l[(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) | 0]++;
    }
    return { r, g, b, l };
  };

  // ---------- effects ----------
  px.EFFECTS = ['grayscale', 'sepia', 'negative', 'bitmap', 'posterize', 'pixelate', 'vignette', 'emboss', 'warm', 'cool'];

  px.applyEffect = function (img, name, strength = 100, param = 50) {
    const { data: d, width: w, height: h } = img;
    const orig = strength < 100 ? new Uint8ClampedArray(d) : null;
    switch (name) {
      case 'grayscale':
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          d[i] = d[i + 1] = d[i + 2] = l;
        }
        break;
      case 'sepia':
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          d[i] = 0.393 * r + 0.769 * g + 0.189 * b;
          d[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b;
          d[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b;
        }
        break;
      case 'negative':
        for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
        break;
      case 'bitmap': { // black & white by threshold (param 0..100)
        const th = (param / 100) * 255;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          d[i] = d[i + 1] = d[i + 2] = l >= th ? 255 : 0;
        }
        break;
      }
      case 'posterize': {
        const levels = Math.max(2, Math.round(2 + (param / 100) * 14));
        const q = 255 / (levels - 1);
        for (let i = 0; i < d.length; i += 4) {
          d[i] = Math.round(d[i] / q) * q; d[i + 1] = Math.round(d[i + 1] / q) * q; d[i + 2] = Math.round(d[i + 2] / q) * q;
        }
        break;
      }
      case 'pixelate': {
        const s = Math.max(2, Math.round((param / 100) * Math.min(w, h) / 12));
        for (let y0 = 0; y0 < h; y0 += s) {
          for (let x0 = 0; x0 < w; x0 += s) {
            let r = 0, g = 0, b = 0, n = 0;
            const y1 = Math.min(h, y0 + s), x1 = Math.min(w, x0 + s);
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
            r /= n; g /= n; b /= n;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; }
          }
        }
        break;
      }
      case 'vignette': {
        const cx = w / 2, cy = h / 2, maxd = Math.sqrt(cx * cx + cy * cy);
        const k = param / 100;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dd = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) / maxd;
            const f = 1 - k * Math.pow(Math.max(0, dd - 0.35) / 0.65, 2) * 1.3;
            const i = (y * w + x) * 4;
            d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
          }
        }
        break;
      }
      case 'emboss': {
        const src = new Uint8ClampedArray(d);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = (y * w + x) * 4;
            const a = ((y - 1) * w + (x - 1)) * 4, b = ((y + 1) * w + (x + 1)) * 4;
            for (let c = 0; c < 3; c++) d[i + c] = 128 + (src[a + c] - src[b + c]);
          }
        }
        break;
      }
      case 'warm':
        for (let i = 0; i < d.length; i += 4) { d[i] *= 1.12; d[i + 2] *= 0.88; }
        break;
      case 'cool':
        for (let i = 0; i < d.length; i += 4) { d[i] *= 0.88; d[i + 2] *= 1.12; }
        break;
      default: break;
    }
    if (orig) {
      const k = strength / 100;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = orig[i] + (d[i] - orig[i]) * k;
        d[i + 1] = orig[i + 1] + (d[i + 1] - orig[i + 1]) * k;
        d[i + 2] = orig[i + 2] + (d[i + 2] - orig[i + 2]) * k;
      }
    }
  };

  // ---------- document enhance (like a scanner app) ----------
  // mode: 'color' | 'gray' | 'bw'
  // estimate the paper colour: block-max on a small grid, dilate, blur, upsample
  function paperEstimate(img, cell) {
    const { data, width: w, height: h } = img;
    const gw = Math.max(2, Math.ceil(w / cell)), gh = Math.max(2, Math.ceil(h / cell));
    const g = new Float32Array(gw * gh * 3);
    for (let y = 0; y < h; y++) {
      const gy = Math.min(gh - 1, (y / cell) | 0);
      for (let x = 0; x < w; x++) {
        const gx = Math.min(gw - 1, (x / cell) | 0), i = (y * w + x) * 4, o = (gy * gw + gx) * 3;
        if (data[i] > g[o]) g[o] = data[i];
        if (data[i + 1] > g[o + 1]) g[o + 1] = data[i + 1];
        if (data[i + 2] > g[o + 2]) g[o + 2] = data[i + 2];
      }
    }
    const box = (src, r, max) => {
      const out = new Float32Array(src.length);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let c = 0; c < 3; c++) {
        let m = max ? 0 : 0, n = 0;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= gh || xx >= gw) continue;
          const v = src[(yy * gw + xx) * 3 + c]; if (max) { if (v > m) m = v; } else { m += v; n++; }
        }
        out[(y * gw + x) * 3 + c] = max ? m : m / n;
      }
      return out;
    };
    let e = box(g, 2, true); e = box(e, 2, false); e = box(e, 1, false);
    return (x, y, c) => {
      const fx = Math.min(gw - 1, Math.max(0, x / cell - 0.5)), fy = Math.min(gh - 1, Math.max(0, y / cell - 0.5));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      const v = (xx, yy) => e[(yy * gw + xx) * 3 + c];
      return (v(x0, y0) * (1 - ax) + v(x1, y0) * ax) * (1 - ay) + (v(x0, y1) * (1 - ax) + v(x1, y1) * ax) * ay;
    };
  }

  // opts: { shadows: remove uneven lighting/shadows with a paper estimate, smart: sharpen lines + clean background }
  px.docEnhance = function (img, mode = 'color', strength = 60, opts = {}) {
    const { data: d, width: w, height: h } = img;
    const k = 0.7 + strength / 100 * 0.3; // how white the paper becomes
    if (opts.shadows || opts.smart) {
      const cell = Math.max(4, Math.round(Math.max(w, h) / 160));
      const paper = paperEstimate(img, cell);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, (d[i + c] / Math.max(40, paper(x, y, c))) * 255);
      }
    } else {
      const bg = new Uint8ClampedArray(d);
      const radius = Math.max(12, Math.round(Math.max(w, h) / 18));
      px.blur({ data: bg, width: w, height: h }, radius);
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] / Math.max(24, bg[i + c])) * 255 * k;
    }
    if (mode !== 'color') {
      for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = l; }
    }
    if (opts.smart) {
      // sharpen lines (unsharp mask), then push paper to white and ink darker
      const bl = new Uint8ClampedArray(d);
      px.blur({ data: bl, width: w, height: h }, Math.max(1, Math.round(Math.max(w, h) / 900)));
      const amt = 0.8 + strength / 100 * 1.4;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (d[i + c] - bl[i + c]) * amt;
      const lo = 70 - strength * 0.3, hi = 225 - strength * 0.25;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = ((d[i + c] - lo) / (hi - lo)) * 255;
    } else {
      const gain = 1 + strength / 100 * 0.8;
      for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] - 140) * gain + 140 + 20;
    }
    if (mode === 'bw') {
      for (let i = 0; i < d.length; i += 4) { const v = d[i] > 180 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; }
    }
  };

  // ---------- mask helpers ----------
  // Blend processed pixels into original using an 0..255 mask (Uint8ClampedArray w*h)
  px.blendMask = function (orig, proc, mask) {
    const a = orig.data, b = proc.data;
    for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
      const m = mask[p];
      if (m === 255) { a[i] = b[i]; a[i + 1] = b[i + 1]; a[i + 2] = b[i + 2]; a[i + 3] = b[i + 3]; }
      else if (m > 0) {
        const k = m / 255;
        a[i] += (b[i] - a[i]) * k; a[i + 1] += (b[i + 1] - a[i + 1]) * k; a[i + 2] += (b[i + 2] - a[i + 2]) * k;
        a[i + 3] += (b[i + 3] - a[i + 3]) * k;
      }
    }
  };

  // alpha channel of a canvas as mask array
  px.maskFromCanvas = function (canvas) {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const m = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
    return m;
  };

  // Magic wand: returns a Uint8ClampedArray mask
  px.wandMask = function (img, sx, sy, tol, contiguous = true) {
    const { data: d, width: w, height: h } = img;
    sx = Math.floor(sx); sy = Math.floor(sy);
    const out = new Uint8ClampedArray(w * h);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
    const si = (sy * w + sx) * 4;
    const tr = d[si], tg = d[si + 1], tb = d[si + 2], ta = d[si + 3];
    const lim = tol * 2.55 * 3;
    const match = (i) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) + Math.abs(d[i + 3] - ta) <= lim;
    if (!contiguous) {
      for (let p = 0, i = 0; p < out.length; p++, i += 4) if (match(i)) out[p] = 255;
      return out;
    }
    const stack = [sx, sy];
    while (stack.length) {
      const y = stack.pop(), x0 = stack.pop();
      let x = x0;
      while (x >= 0 && !out[y * w + x] && match((y * w + x) * 4)) x--;
      x++;
      let up = false, down = false;
      while (x < w && !out[y * w + x] && match((y * w + x) * 4)) {
        out[y * w + x] = 255;
        if (y > 0) {
          const m = !out[(y - 1) * w + x] && match(((y - 1) * w + x) * 4);
          if (m && !up) { stack.push(x, y - 1); up = true; } else if (!m) up = false;
        }
        if (y < h - 1) {
          const m = !out[(y + 1) * w + x] && match(((y + 1) * w + x) * 4);
          if (m && !down) { stack.push(x, y + 1); down = true; } else if (!m) down = false;
        }
        x++;
      }
    }
    return out;
  };

  // Trim: find bounding box of non-background content. mode 'transparent' | 'color'
  px.trimBounds = function (img, mode = 'color', tol = 10) {
    const { data: d, width: w, height: h } = img;
    const ref = [d[0], d[1], d[2], d[3]];
    const isBg = (i) => (mode === 'transparent'
      ? d[i + 3] < 8
      : Math.abs(d[i] - ref[0]) + Math.abs(d[i + 1] - ref[1]) + Math.abs(d[i + 2] - ref[2]) + Math.abs(d[i + 3] - ref[3]) <= tol * 2.55 * 3);
    let top = 0, bottom = h - 1, left = 0, right = w - 1;
    const rowBg = (y) => { for (let x = 0; x < w; x++) if (!isBg((y * w + x) * 4)) return false; return true; };
    const colBg = (x, y0, y1) => { for (let y = y0; y <= y1; y++) if (!isBg((y * w + x) * 4)) return false; return true; };
    while (top < h && rowBg(top)) top++;
    if (top >= h) return null;
    while (bottom > top && rowBg(bottom)) bottom--;
    while (left < w && colBg(left, top, bottom)) left++;
    while (right > left && colBg(right, top, bottom)) right--;
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  };

  PV.px = px;

  // ---------- restoration helpers (classic, no model) ----------
  // edge-preserving denoise (5x5 bilateral), strength 0..100
  px.denoise = function (img, strength) {
    const { data: d, width: w, height: h } = img, src = new Uint8ClampedArray(d);
    const sc = 12 + strength * 0.9, sc2 = 2 * sc * sc, sp2 = 2 * 1.6 * 1.6, mix = Math.min(1, 0.35 + strength / 100 * 0.65);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const j = (yy * w + xx) * 4, dr = src[j] - src[i], dg = src[j + 1] - src[i + 1], db = src[j + 2] - src[i + 2];
          const wt = Math.exp(-(dx * dx + dy * dy) / sp2 - (dr * dr + dg * dg + db * db) / (3 * sc2));
          sr += src[j] * wt; sg += src[j + 1] * wt; sb += src[j + 2] * wt; sw += wt; } }
      d[i] = src[i] + (sr / sw - src[i]) * mix; d[i + 1] = src[i + 1] + (sg / sw - src[i + 1]) * mix; d[i + 2] = src[i + 2] + (sb / sw - src[i + 2]) * mix;
    }
  };
  // faded photo: stretch each channel to full range, lift saturation, strength 0..100
  px.restoreFade = function (img, strength) {
    const d = img.data, k = strength / 100, n = d.length / 4, lo = [0, 0, 0], hi = [255, 255, 255];
    for (let c = 0; c < 3; c++) {
      const hist = new Uint32Array(256);
      for (let i = c; i < d.length; i += 4) hist[d[i]]++;
      let a = 0, b = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * 0.005) { lo[c] = v; break; } }
      for (let v = 255; v >= 0; v--) { b += hist[v]; if (b >= n * 0.005) { hi[c] = v; break; } }
      if (hi[c] - lo[c] < 20) { lo[c] = 0; hi[c] = 255; }
    }
    const sat = 1 + 0.5 * k;
    for (let i = 0; i < d.length; i += 4) {
      const v = [0, 1, 2].map((c) => { const s = (d[i + c] - lo[c]) / (hi[c] - lo[c]) * 255; return d[i + c] + (s - d[i + c]) * k; });
      const l = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
      for (let c = 0; c < 3; c++) d[i + c] = l + (v[c] - l) * sat;
    }
  };
  // analyse a photo for common problems (works on a down-scaled copy). returns metrics + a list of detected issues
  px.analyze = function (img) {
    const { data: d, width: w, height: h } = img, n = w * h;
    const g = new Float32Array(n), mean = [0, 0, 0], hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      for (let c = 0; c < 3; c++) { mean[c] += d[i + c]; hist[c][d[i + c]]++; }
    }
    for (let c = 0; c < 3; c++) mean[c] /= n;
    // tonal range (average over channels) between the 0.5% and 99.5% points
    let range = 0;
    for (let c = 0; c < 3; c++) {
      let a = 0, lo = 0, hi = 255;
      for (let v = 0; v < 256; v++) { a += hist[c][v]; if (a >= n * 0.005) { lo = v; break; } }
      a = 0; for (let v = 255; v >= 0; v--) { a += hist[c][v]; if (a >= n * 0.005) { hi = v; break; } }
      range += (hi - lo) / 3;
    }
    // noise (Immerkaer) and sharpness (variance of the Laplacian)
    let sn = 0, cnt = 0, lm = 0, lv = 0;
    const lap = [];
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
      const p = y * w + x;
      const a = g[p - w - 1] - 2 * g[p - w] + g[p - w + 1] - 2 * g[p - 1] + 4 * g[p] - 2 * g[p + 1] + g[p + w - 1] - 2 * g[p + w] + g[p + w + 1];
      sn += Math.abs(a); cnt++;
      const l = 4 * g[p] - g[p - 1] - g[p + 1] - g[p - w] - g[p + w]; lap.push(l); lm += l;
    }
    const noise = cnt ? Math.sqrt(Math.PI / 2) * sn / (6 * cnt) : 0;
    lm /= (lap.length || 1); lap.forEach((l) => { lv += (l - lm) * (l - lm); }); lv /= (lap.length || 1);
    const gray = (mean[0] + mean[1] + mean[2]) / 3;
    const cast = Math.max(Math.abs(mean[0] - gray), Math.abs(mean[1] - gray), Math.abs(mean[2] - gray)) / Math.max(gray, 1);
    const sm = px.scratchMask(img, 50); let sc = 0; for (let p = 0; p < sm.length; p++) if (sm[p]) sc++;
    const scratch = sc / n;
    const tm = px.tearMask(img, 50); let tc = 0; for (let p = 0; p < tm.length; p++) if (tm[p]) tc++;
    const tear = tc / n;
    const issues = [];
    if (tear > 0.004) issues.push('tear');
    if (scratch > 0.004) issues.push('scratch');
    if (noise > 5) issues.push('noise');
    if (range < 205) issues.push('fade');
    if (cast > 0.2) issues.push('cast');
    if (lv < 40) issues.push('blur');
    return { noise, range, cast, lapVar: lv, scratch, tear, mean, issues };
  };
  // grey-world colour cast correction, amount 0..1
  px.fixCast = function (img, amount = 1) {
    const d = img.data, n = d.length / 4, m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
    const gray = (m[0] + m[1] + m[2]) / 3;
    const k = m.map((v) => 1 + (gray / Math.max(v, 1) - 1) * amount);
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, d[i + c] * k[c]));
  };

  // thin scratches / specks: bright or dark features narrower than ~5px. returns Uint8Array 0/255

  // wide tears / cracks / folds: long thin dark structures (found with a large-scale black-hat) plus their bright torn edges.
  // works on a down-scaled copy and returns a full-size 0/255 mask
  px.tearMask = function (img, sens = 50) {
    const W = img.width, H = img.height, sc = Math.min(1, 700 / Math.max(W, H)), w = Math.max(8, Math.round(W * sc)), h = Math.max(8, Math.round(H * sc));
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(W - 1, Math.floor((x + 0.5) / sc)), sy = Math.min(H - 1, Math.floor((y + 0.5) / sc)), i = (sy * W + sx) * 4;
      g[y * w + x] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    }
    const r = Math.max(5, Math.round(Math.max(w, h) * 0.035));
    const pass = (a, max) => {
      const t1 = new Float32Array(a.length), o = new Float32Array(a.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = a[y * w + x]; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { const v = a[y * w + xx]; if (max ? v > m : v < m) m = v; } } t1[y * w + x] = m; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = t1[y * w + x]; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { const v = t1[yy * w + x]; if (max ? v > m : v < m) m = v; } } o[y * w + x] = m; }
      return o;
    };
    const close = pass(pass(g, true), false);
    const thr = 70 - sens * 0.5, cand = new Uint8Array(w * h);
    for (let p = 0; p < cand.length; p++) if (close[p] - g[p] > thr && g[p] < close[p] * (0.18 + sens * 0.002)) cand[p] = 1;
    const mg = Math.round(Math.max(w, h) * 0.025); // scan borders are not tears
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < mg || y < mg || x >= w - mg || y >= h - mg) cand[y * w + x] = 0;
    // bridge gaps (for grouping only) so one crack is one structure
    const brid = new Uint8Array(cand);
    for (let it = 0; it < 14; it++) {
      const c2 = new Uint8Array(brid);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!brid[p] && (brid[p - 1] || brid[p + 1] || brid[p - w] || brid[p + w])) c2[p] = 1; }
      brid.set(c2);
    }
    // keep only long, thin connected structures
    const lab = new Int32Array(w * h), keep = new Uint8Array(w * h), diag = Math.hypot(w, h), st = [];
    for (let p0 = 0; p0 < cand.length; p0++) {
      if (!brid[p0] || lab[p0]) continue;
      let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; const px_ = [];
      lab[p0] = 1; st.push(p0);
      while (st.length) {
        const p = st.pop(); px_.push(p); n++;
        const x = p % w, y = (p / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx; if (brid[q] && !lab[q]) { lab[q] = 1; st.push(q); }
        }
      }
      let cn = 0; px_.forEach((p) => { if (cand[p]) cn++; });
      const ext = Math.hypot(x1 - x0 + 1, y1 - y0 + 1), fill = cn / ((x1 - x0 + 1) * (y1 - y0 + 1)); n = cn;
      
      if (ext > diag * 0.12 && fill < 0.4 && n > r * 8) px_.forEach((p) => { if (cand[p]) keep[p] = 1; });
    }
    // grow over the torn (bright) edges
    const grow = Math.max(2, Math.round(r * 0.4));
    let cur = keep;
    for (let it = 0; it < grow; it++) {
      const nx = new Uint8Array(cur);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!cur[p] && (cur[p - 1] || cur[p + 1] || cur[p - w] || cur[p + w])) nx[p] = 1; }
      cur = nx;
    }
    let any = 0; for (let p = 0; p < cur.length; p++) if (cur[p]) { any++; break; }
    const out = new Uint8Array(W * H);
    if (!any) return out;
    for (let y = 0; y < H; y++) { const sy = Math.min(h - 1, Math.floor(y * sc)); for (let x = 0; x < W; x++) { if (cur[sy * w + Math.min(w - 1, Math.floor(x * sc))]) out[y * W + x] = 255; } }
    return out;
  };

  // classic fallback fill (push-pull): smooth fill of the masked area from its surroundings
  px.fillMask = function (img, mask) {
    const W = img.width, H = img.height, levels = [];
    let cw = W, ch = H, col = new Float32Array(W * H * 3), wt = new Float32Array(W * H);
    for (let p = 0; p < W * H; p++) if (!mask[p]) { wt[p] = 1; for (let c = 0; c < 3; c++) col[p * 3 + c] = img.data[p * 4 + c]; }
    levels.push({ w: cw, h: ch, col, wt });
    while (cw > 1 && ch > 1) {
      const nw = Math.ceil(cw / 2), nh = Math.ceil(ch / 2), nc = new Float32Array(nw * nh * 3), nwt = new Float32Array(nw * nh), L = levels[levels.length - 1];
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const p = y * cw + x, q = (y >> 1) * nw + (x >> 1), k = L.wt[p]; if (k) { nwt[q] += k; for (let c = 0; c < 3; c++) nc[q * 3 + c] += L.col[p * 3 + c] * k; } }
      for (let q = 0; q < nw * nh; q++) if (nwt[q]) for (let c = 0; c < 3; c++) nc[q * 3 + c] /= nwt[q];
      for (let q = 0; q < nw * nh; q++) nwt[q] = Math.min(1, nwt[q]);
      levels.push({ w: nw, h: nh, col: nc, wt: nwt }); cw = nw; ch = nh;
    }
    for (let l = levels.length - 2; l >= 0; l--) {
      const L = levels[l], U = levels[l + 1];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const p = y * L.w + x; if (L.wt[p] >= 1) continue;
        const fx = Math.max(0, Math.min(U.w - 1, (x + 0.5) / 2 - 0.5)), fy = Math.max(0, Math.min(U.h - 1, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(U.w - 1, x0 + 1), y1 = Math.min(U.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0, a = L.wt[p];
        for (let c = 0; c < 3; c++) {
          const v = (U.col[(y0 * U.w + x0) * 3 + c] * (1 - tx) + U.col[(y0 * U.w + x1) * 3 + c] * tx) * (1 - ty) + (U.col[(y1 * U.w + x0) * 3 + c] * (1 - tx) + U.col[(y1 * U.w + x1) * 3 + c] * tx) * ty;
          L.col[p * 3 + c] = L.col[p * 3 + c] * a + v * (1 - a);
        }
        L.wt[p] = 1;
      }
    }
    const L0 = levels[0];
    for (let p = 0; p < W * H; p++) if (mask[p]) for (let c = 0; c < 3; c++) img.data[p * 4 + c] = L0.col[p * 3 + c];
  };

  px.scratchMask = function (img, sens) {
    const { data: d, width: w, height: h } = img, g = new Float32Array(w * h);
    for (let p = 0, i = 0; p < g.length; p++, i += 4) g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const r = 2;
    const pass = (a, max) => { const t1 = new Float32Array(a.length), o = new Float32Array(a.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = a[y * w + x]; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { const v = a[y * w + xx]; if (max ? v > m : v < m) m = v; } } t1[y * w + x] = m; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = t1[y * w + x]; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { const v = t1[yy * w + x]; if (max ? v > m : v < m) m = v; } } o[y * w + x] = m; }
      return o; };
    const open = pass(pass(g, false), true), close = pass(pass(g, true), false);
    const thr = 62 - sens * 0.5, out = new Uint8Array(w * h);
    for (let p = 0; p < out.length; p++) if (Math.max(g[p] - open[p], close[p] - g[p]) > thr) out[p] = 255;
    const o2 = new Uint8Array(out); // grow by 1px so the fill covers the edges
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (out[p - 1] || out[p + 1] || out[p - w] || out[p + w]) o2[p] = 255; }
    return o2;
  };
})();
