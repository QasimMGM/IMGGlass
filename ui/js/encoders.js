// Image encoders for export: JPEG, PNG, WEBP (browser), TIFF, BMP, GIF, ICO, PDF (written here), AVIF (only if the system supports it)
(function () {
  const U = PV.util;
  const E = {};

  E.FORMATS = [
    { id: 'jpeg', ext: 'jpeg', label: 'JPEG', mime: 'image/jpeg' },
    { id: 'png', ext: 'png', label: 'PNG', mime: 'image/png' },
    { id: 'bmp', ext: 'bmp', label: 'BMP', mime: 'image/bmp' },
    { id: 'gif', ext: 'gif', label: 'GIF', mime: 'image/gif' },
    { id: 'webp', ext: 'webp', label: 'WEBP', mime: 'image/webp' },
    { id: 'tiff', ext: 'tiff', label: 'TIFF', mime: 'image/tiff' },
    { id: 'ico', ext: 'ico', label: 'ICO', mime: 'image/x-icon' },
    { id: 'pdf', ext: 'pdf', label: 'PDF', mime: 'application/pdf' },
  ];
  // turns one colour (with a tolerance) into transparency; edges fade smoothly
  E.colorToAlpha = (canvas, hex, tol, edgeOnly) => {
    const W = canvas.width, H = canvas.height;
    const out = U.makeCanvas(W, H);
    const ctx = out.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '#ffffff') || [0, 'ff', 'ff', 'ff'];
    const r0 = parseInt(m[1], 16), g0 = parseInt(m[2], 16), b0 = parseInt(m[3], 16);
    const T0 = U.clamp(tol, 0, 100) * 4.42; // 0..100 % of the largest colour distance (about 442)
    const fe = Math.max(4, T0 * 0.25);
    const dist = (p) => { const i = p * 4; return Math.sqrt((d[i] - r0) ** 2 + (d[i + 1] - g0) ** 2 + (d[i + 2] - b0) ** 2); };
    if (!edgeOnly) {
      for (let p = 0; p < W * H; p++) {
        const dd = dist(p), i = p * 4;
        if (dd <= T0) d[i + 3] = 0;
        else if (dd < T0 + fe) d[i + 3] = Math.round(d[i + 3] * (dd - T0) / fe);
      }
    } else {
      // only the matching colour that is connected to the outer border is removed; the same colour inside stays
      const gone = new Uint8Array(W * H), stack = new Int32Array(W * H);
      let sp = 0;
      const seed = (p) => { if (!gone[p] && (d[p * 4 + 3] < 8 || dist(p) <= T0)) { gone[p] = 1; stack[sp++] = p; } };
      for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
      for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
      while (sp) {
        const p = stack[--sp], x = p % W, y = (p / W) | 0;
        if (x > 0) seed(p - 1);
        if (x < W - 1) seed(p + 1);
        if (y > 0) seed(p - W);
        if (y < H - 1) seed(p + W);
      }
      for (let p = 0; p < W * H; p++) {
        const i = p * 4;
        if (gone[p]) { d[i + 3] = 0; continue; }
        const dd = dist(p);
        if (dd < T0 + fe) {
          const x = p % W, y = (p / W) | 0;
          if ((x > 0 && gone[p - 1]) || (x < W - 1 && gone[p + 1]) || (y > 0 && gone[p - W]) || (y < H - 1 && gone[p + W])) d[i + 3] = Math.round(d[i + 3] * Math.max(0, dd - T0) / fe);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  };
  // AVIF is offered only when this system's web view can encode it
  E.addAvif = () => { if (!E.FORMATS.some((f) => f.id === 'avif')) E.FORMATS.splice(E.FORMATS.findIndex((f) => f.id === 'tiff'), 0, { id: 'avif', ext: 'avif', label: 'AVIF', mime: 'image/avif' }); };
  E.format = (id) => E.FORMATS.find((f) => f.id === id) || E.FORMATS[0];

  E.defaults = () => ({
    quality: 90, pngRemove: false, pngColor: '#ffffff', pngTol: 12, pngEdge: false, tiffCompression: 'deflate', avifQuality: 60, bg: '#ffffff', bgOn: false, bmpBits: 24, gifColors: 256, webpQuality: 90,
    icoSizes: [256, 128, 64, 48, 32, 16], pdfPage: 'fit', pdfW: 210, pdfH: 297, pdfOrient: 'auto', pdfMargin: 10,
  });

  // ---------- BMP ----------
  E.bmp = function (canvas, bits, bg) {
    bits = bits === 32 ? 32 : 24;
    const src = bits === 24 ? U.flattenOn(canvas, bg) : canvas;
    const w = src.width, h = src.height;
    const d = src.getContext('2d').getImageData(0, 0, w, h).data;
    const bpp = bits / 8;
    const rowSize = Math.ceil((w * bpp) / 4) * 4;
    const imgSize = rowSize * h;
    const buf = new ArrayBuffer(54 + imgSize);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    u8[0] = 0x42; u8[1] = 0x4d;
    dv.setUint32(2, 54 + imgSize, true);
    dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true);
    dv.setInt32(18, w, true);
    dv.setInt32(22, h, true);
    dv.setUint16(26, 1, true);
    dv.setUint16(28, bits, true);
    dv.setUint32(34, imgSize, true);
    dv.setInt32(38, 2835, true);
    dv.setInt32(42, 2835, true);
    for (let y = 0; y < h; y++) {
      const row = 54 + (h - 1 - y) * rowSize;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, o = row + x * bpp;
        u8[o] = d[i + 2]; u8[o + 1] = d[i + 1]; u8[o + 2] = d[i];
        if (bits === 32) u8[o + 3] = d[i + 3];
      }
    }
    return u8;
  };

  // ---------- GIF (single frame) ----------
  function quantize(d, w, h, maxColors) {
    const n = w * h;
    const step = Math.max(1, Math.floor(n / 50000));
    const samples = [];
    for (let p = 0; p < n; p += step) {
      const i = p * 4;
      if (d[i + 3] >= 128) samples.push([d[i], d[i + 1], d[i + 2]]);
    }
    if (!samples.length) samples.push([0, 0, 0]);
    let boxes = [samples];
    while (boxes.length < maxColors) {
      let bi = -1, best = 0, bc = 0;
      boxes.forEach((b, idx) => {
        if (b.length < 2) return;
        const mn = [255, 255, 255], mx = [0, 0, 0];
        for (const s of b) for (let c = 0; c < 3; c++) { if (s[c] < mn[c]) mn[c] = s[c]; if (s[c] > mx[c]) mx[c] = s[c]; }
        let ch = 0, r = mx[0] - mn[0];
        if (mx[1] - mn[1] > r) { ch = 1; r = mx[1] - mn[1]; }
        if (mx[2] - mn[2] > r) { ch = 2; r = mx[2] - mn[2]; }
        const score = r * Math.sqrt(b.length);
        if (score > best) { best = score; bi = idx; bc = ch; }
      });
      if (bi < 0) break;
      const b = boxes[bi];
      b.sort((x, y) => x[bc] - y[bc]);
      const mid = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map((b) => {
      let r = 0, g = 0, bl = 0;
      for (const s of b) { r += s[0]; g += s[1]; bl += s[2]; }
      return [Math.round(r / b.length), Math.round(g / b.length), Math.round(bl / b.length)];
    });
  }

  function lzwGif(indices, minCodeSize) {
    const out = [];
    const clear = 1 << minCodeSize, eoi = clear + 1;
    let nextCode = eoi + 1, codeSize = minCodeSize + 1;
    let cur = 0, curBits = 0;
    const bytes = [];
    const emit = (code) => {
      cur |= code << curBits;
      curBits += codeSize;
      while (curBits >= 8) { bytes.push(cur & 255); cur >>= 8; curBits -= 8; }
    };
    let dict = new Map();
    emit(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) { prefix = found; continue; }
      emit(prefix);
      if (nextCode === 4096) {
        emit(clear);
        nextCode = eoi + 1; codeSize = minCodeSize + 1; dict = new Map();
      } else {
        if (nextCode >= (1 << codeSize)) codeSize++;
        dict.set(key, nextCode++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (curBits > 0) bytes.push(cur & 255);
    out.push(minCodeSize);
    for (let i = 0; i < bytes.length; i += 255) {
      const chunk = bytes.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
    return out;
  }

  E.gif = function (canvas, colors) {
    const w = canvas.width, h = canvas.height;
    if (w > 65535 || h > 65535) throw new Error('image too large for GIF');
    const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    let hasAlpha = false;
    for (let i = 3; i < d.length; i += 4) { if (d[i] < 128) { hasAlpha = true; break; } }
    const maxC = U.clamp(colors || 256, 2, 256) - (hasAlpha ? 1 : 0);
    const palette = quantize(d, w, h, Math.max(1, maxC));
    let transIndex = -1;
    if (hasAlpha) { transIndex = palette.length; palette.push([0, 0, 0]); }
    let bits = 1;
    while ((1 << bits) < palette.length) bits++;
    while (palette.length < (1 << bits)) palette.push([0, 0, 0]);
    // map pixels
    const cache = new Int16Array(32768).fill(-1);
    const real = transIndex >= 0 ? transIndex : palette.length;
    const idx = new Uint8Array(w * h);
    for (let p = 0, i = 0; p < idx.length; p++, i += 4) {
      if (d[i + 3] < 128) { idx[p] = transIndex; continue; }
      const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      let c = cache[key];
      if (c < 0) {
        let best = 1e9; c = 0;
        for (let k = 0; k < real; k++) {
          const dr = palette[k][0] - d[i], dg = palette[k][1] - d[i + 1], db = palette[k][2] - d[i + 2];
          const dist = dr * dr + dg * dg + db * db;
          if (dist < best) { best = dist; c = k; }
        }
        cache[key] = c;
      }
      idx[p] = c;
    }
    const out = [];
    const push16 = (v) => out.push(v & 255, (v >> 8) & 255);
    out.push(...'GIF89a'.split('').map((c) => c.charCodeAt(0)));
    push16(w); push16(h);
    out.push(0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0);
    palette.forEach((c) => out.push(c[0], c[1], c[2]));
    if (transIndex >= 0) out.push(0x21, 0xf9, 4, 0x01, 0, 0, transIndex, 0);
    out.push(0x2c); push16(0); push16(0); push16(w); push16(h); out.push(0);
    const lz = lzwGif(idx, Math.max(2, bits));
    const res = new Uint8Array(out.length + lz.length + 1);
    res.set(out, 0);
    res.set(lz, out.length);
    res[res.length - 1] = 0x3b;
    return res;
  };

  // ---------- ICO (PNG-compressed entries) ----------
  E.ico = async function (canvas, sizes) {
    sizes = (sizes && sizes.length ? sizes : [256, 64, 32, 16]).slice().sort((a, b) => b - a);
    const pngs = [];
    for (const s of sizes) {
      const c = U.makeCanvas(s, s);
      const scale = Math.min(s / canvas.width, s / canvas.height);
      const dw = canvas.width * scale, dh = canvas.height * scale;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, (s - dw) / 2, (s - dh) / 2, dw, dh);
      pngs.push(await U.blobToBytes(await U.canvasToBlob(c, 'image/png')));
    }
    const headLen = 6 + 16 * sizes.length;
    const total = headLen + pngs.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint16(2, 1, true);
    dv.setUint16(4, sizes.length, true);
    let off = headLen;
    sizes.forEach((s, i) => {
      const e = 6 + i * 16;
      out[e] = s >= 256 ? 0 : s; out[e + 1] = s >= 256 ? 0 : s;
      dv.setUint16(e + 4, 1, true);
      dv.setUint16(e + 6, 32, true);
      dv.setUint32(e + 8, pngs[i].length, true);
      dv.setUint32(e + 12, off, true);
      out.set(pngs[i], off);
      off += pngs[i].length;
    });
    return out;
  };

  // ---------- PDF (one image per page) ----------
  const PAGE_MM = { a3: [297, 420], a4: [210, 297], letter: [215.9, 279.4], a5: [148, 210] };
  const mm2pt = (mm) => (mm * 72) / 25.4;

  E.pdf = async function (canvases, o) {
    o = Object.assign(E.defaults(), o || {});
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let pos = 0;
    const add = (data) => {
      const b = typeof data === 'string' ? enc.encode(data) : data;
      chunks.push(b); pos += b.length;
    };
    const n = canvases.length;
    add('%PDF-1.4\n%âãÏÓ\n');
    const obj = (id, body) => { offsets[id] = pos; add(`${id} 0 obj\n${body}\nendobj\n`); };
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const kids = canvases.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
    for (let i = 0; i < n; i++) {
      const cv = U.flattenOn(canvases[i], o.bg);
      const jpg = await U.blobToBytes(await U.canvasToBlob(cv, 'image/jpeg', U.clamp(o.quality, 1, 100) / 100));
      const iw = cv.width, ih = cv.height;
      let pw, ph, dx, dy, dw, dh;
      if (o.pdfPage === 'fit') {
        pw = (iw * 72) / 150; ph = (ih * 72) / 150; dx = 0; dy = 0; dw = pw; dh = ph;
      } else {
        let [wmm, hmm] = o.pdfPage === 'custom' ? [Math.max(20, o.pdfW || 210), Math.max(20, o.pdfH || 297)] : (PAGE_MM[o.pdfPage] || PAGE_MM.a4);
        const land = o.pdfOrient === 'landscape' || (o.pdfOrient === 'auto' && iw > ih);
        if (land) [wmm, hmm] = [hmm, wmm];
        pw = mm2pt(wmm); ph = mm2pt(hmm);
        const m = mm2pt(o.pdfMargin || 0);
        const s = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih);
        dw = iw * s; dh = ih * s; dx = (pw - dw) / 2; dy = (ph - dh) / 2;
      }
      const f = (v) => v.toFixed(2);
      obj(3 + 3 * i, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pw)} ${f(ph)}] /Resources << /XObject << /Im0 ${5 + 3 * i} 0 R >> >> /Contents ${4 + 3 * i} 0 R >>`);
      const content = `q ${f(dw)} 0 0 ${f(dh)} ${f(dx)} ${f(dy)} cm /Im0 Do Q`;
      obj(4 + 3 * i, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      offsets[5 + 3 * i] = pos;
      add(`${5 + 3 * i} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      add(jpg);
      add('\nendstream\nendobj\n');
    }
    const count = 3 + 3 * n;
    const xref = pos;
    let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let i = 1; i < count; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    x += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    add(x);
    const out = new Uint8Array(pos);
    let o2 = 0;
    chunks.forEach((c) => { out.set(c, o2); o2 += c.length; });
    return out;
  };

  // formats that cannot store transparency (the background colour is always used)
  E.opaque = (fmtId, o) => fmtId === 'jpg' || fmtId === 'jpeg' || fmtId === 'pdf' || (fmtId === 'bmp' && o.bmpBits === 24);
  // picture effects of the output options, in this order: remove a colour (PNG), then fill the background.
  // forPreview: also fill for formats that always need a background (their encoders do it themselves)
  E.alphaFormats = ['png', 'gif', 'webp', 'tiff', 'ico'];
  E.prepare = (canvas, fmtId, o, forPreview) => {
    let c = canvas;
    if (E.alphaFormats.includes(fmtId) && o.pngRemove) c = E.colorToAlpha(c, o.pngColor, o.pngTol, o.pngEdge);
    if (o.bgOn || (forPreview && E.opaque(fmtId, o))) c = U.flattenOn(c, o.bg);
    return c;
  };

  // ---------- main entry ----------
  E.encode = async function (canvas, fmtId, opts) {
    const o = Object.assign(E.defaults(), opts || {});
    canvas = E.prepare(canvas, fmtId, o, false);
    switch (fmtId) {
      case 'jpg':
      case 'jpeg': {
        const c = U.flattenOn(canvas, o.bg);
        return U.blobToBytes(await U.canvasToBlob(c, 'image/jpeg', U.clamp(o.quality, 1, 100) / 100));
      }
      case 'png':
        return U.blobToBytes(await U.canvasToBlob(canvas, 'image/png'));
      case 'webp': {
        const blob = await U.canvasToBlob(canvas, 'image/webp', U.clamp(o.webpQuality, 1, 100) / 100);
        if (blob.type !== 'image/webp') throw new Error('WEBP encoding is not supported here');
        return U.blobToBytes(blob);
      }
      case 'bmp': return E.bmp(canvas, o.bmpBits, o.bg);
      case 'gif': return E.gif(canvas, o.gifColors);
      case 'ico': return E.ico(canvas, o.icoSizes);
      case 'tif':
      case 'tiff': return PV.codecs.tiffEncode(canvas, o);
      case 'avif': {
        const blob = await U.canvasToBlob(canvas, 'image/avif', U.clamp(o.avifQuality, 1, 100) / 100);
        if (blob.type !== 'image/avif') throw new Error('AVIF encoding is not supported on this system');
        return U.blobToBytes(blob);
      }
      case 'pdf': return E.pdf([canvas], o);
      default: throw new Error('unknown format ' + fmtId);
    }
  };

  PV.enc = E;
})();
