// Extra image formats: TIFF (read + write, written here), SVG (read), HEIC/HEIF (read, needs the optional component), AVIF (write, only if the system can)
(function () {
  const U = PV.util;
  const K = (PV.codecs = {});

  // ======================= TIFF reader =======================
  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter();
    w.write(bytes); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }

  function packBits(src, outLen) {
    const out = new Uint8Array(outLen);
    let i = 0, o = 0;
    while (i < src.length && o < outLen) {
      const n = (src[i++] << 24) >> 24;
      if (n >= 0) { for (let k = 0; k <= n && o < outLen; k++) out[o++] = src[i++]; } else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n && o < outLen; k++) out[o++] = v; }
    }
    return out;
  }

  // TIFF flavour of LZW (MSB first, "early change")
  function lzw(src, outLen) {
    const out = new Uint8Array(outLen);
    let o = 0, bitPos = 0;
    const table = new Array(4096);
    const lens = new Uint16Array(4096);
    let next = 258, bits = 9;
    const readCode = () => {
      if (bitPos + bits > src.length * 8) return 257;
      let v = 0;
      for (let k = 0; k < bits; k++) { const p = bitPos + k; v = (v << 1) | ((src[p >> 3] >> (7 - (p & 7))) & 1); }
      bitPos += bits;
      return v;
    };
    const emit = (code) => {
      if (code < 256) { out[o++] = code; return; }
      const s = table[code];
      for (let k = 0; k < s.length && o < outLen; k++) out[o++] = s[k];
    };
    let prev = -1;
    while (o < outLen) {
      const code = readCode();
      if (code === 257) break;
      if (code === 256) { next = 258; bits = 9; prev = -1; continue; }
      let entry;
      if (prev === -1) { if (code > 255) break; emit(code); prev = code; continue; }
      const prevStr = prev < 256 ? [prev] : table[prev];
      if (code < next && (code < 256 || table[code])) entry = code < 256 ? [code] : table[code];
      else entry = prevStr.concat(prevStr[0]);
      for (let k = 0; k < entry.length && o < outLen; k++) out[o++] = entry[k];
      table[next++] = prevStr.concat(entry[0]);
      if (next === 511) bits = 10; else if (next === 1023) bits = 11; else if (next === 2047) bits = 12;
      prev = code;
      if (next >= 4095) { /* wait for clear code */ }
    }
    return out;
  }

  K.tiffDecode = async (bytes) => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const le = bytes[0] === 0x49;
    if (!(bytes[0] === 0x49 || bytes[0] === 0x4d) || dv.getUint16(2, le) !== 42) throw new Error('Not a TIFF file');
    const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
    const ifd = u32(4);
    const n = u16(ifd);
    const tags = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
      const size = (TYPE_SIZE[type] || 1) * cnt;
      const off = size <= 4 ? e + 8 : u32(e + 8);
      const vals = [];
      for (let k = 0; k < cnt && k < 1 << 22; k++) {
        if (type === 3) vals.push(u16(off + k * 2));
        else if (type === 4 || type === 13) vals.push(u32(off + k * 4));
        else if (type === 1 || type === 7 || type === 2 || type === 6) vals.push(bytes[off + k]);
        else if (type === 8) vals.push(dv.getInt16(off + k * 2, le));
        else if (type === 5) vals.push(u32(off + k * 8) / (u32(off + k * 8 + 4) || 1));
        else if (type === 16) vals.push(Number(dv.getBigUint64(off + k * 8, le)));
        else vals.push(0);
      }
      tags[tag] = vals;
    }
    const g = (t, d) => (tags[t] && tags[t].length ? tags[t][0] : d);
    const W = g(256), H = g(257);
    if (!W || !H) throw new Error('Invalid TIFF');
    const comp = g(259, 1), photo = g(262, 1), spp = g(277, 1), planar = g(284, 1), predictor = g(317, 1), fmt = g(339, 1);
    const bpsArr = tags[258] || [1];
    const bps = bpsArr[0];
    const extra = tags[338] || [];
    const fillOrder = g(266, 1);
    if (![1, 5, 8, 32773, 32946].includes(comp)) throw new Error('TIFF compression ' + comp + ' is not supported');
    if (fmt === 3 && bps !== 8) throw new Error('Floating point TIFF is not supported');
    if (planar !== 1 && spp > 1) throw new Error('Planar TIFF is not supported');
    if (![1, 2, 4, 8, 16].includes(bps)) throw new Error('TIFF with ' + bps + ' bits is not supported');
    const bytesPerPixelBits = bps * spp;
    const decodeChunk = async (offset, count, rawLen) => {
      let d = bytes.subarray(offset, offset + count);
      if (comp === 5) d = lzw(d, rawLen);
      else if (comp === 32773) d = packBits(d, rawLen);
      else if (comp === 8 || comp === 32946) d = await inflate(d);
      if (fillOrder === 2) { d = d.slice(); for (let i = 0; i < d.length; i++) { let b = d[i], r = 0; for (let k = 0; k < 8; k++) { r = (r << 1) | (b & 1); b >>= 1; } d[i] = r; } }
      return d;
    };
    const undoPredictor = (buf, rowBytes, rows, w) => {
      if (predictor !== 2) return;
      if (bps === 8) { for (let y = 0; y < rows; y++) { const o = y * rowBytes; for (let x = spp; x < w * spp; x++) buf[o + x] = (buf[o + x] + buf[o + x - spp]) & 255; } } else if (bps === 16) {
        const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        for (let y = 0; y < rows; y++) { const o = y * rowBytes; for (let x = spp; x < w * spp; x++) v.setUint16(o + x * 2, (v.getUint16(o + x * 2, le) + v.getUint16(o + (x - spp) * 2, le)) & 0xffff, le); }
      }
    };
    // raw pixel rows, tightly packed: rowBytes per row
    const rowBytes = Math.ceil((W * bytesPerPixelBits) / 8);
    const raw = new Uint8Array(rowBytes * H);
    if (tags[324]) { // tiles
      const tw = g(322), th = g(323), offs = tags[324], cnts = tags[325];
      const across = Math.ceil(W / tw), down = Math.ceil(H / th);
      const trow = Math.ceil((tw * bytesPerPixelBits) / 8);
      for (let ty = 0; ty < down; ty++) {
        for (let tx = 0; tx < across; tx++) {
          const idx = ty * across + tx;
          const d = await decodeChunk(offs[idx], cnts[idx], trow * th);
          undoPredictor(d, trow, th, tw);
          const copyBytes = Math.min(trow, rowBytes - Math.floor((tx * tw * bytesPerPixelBits) / 8));
          for (let y = 0; y < th && ty * th + y < H; y++) {
            const src = y * trow, dst = (ty * th + y) * rowBytes + Math.floor((tx * tw * bytesPerPixelBits) / 8);
            raw.set(d.subarray(src, src + copyBytes), dst);
          }
        }
      }
    } else {
      const offs = tags[273], cnts = tags[279] || [];
      const rps = Math.min(g(278, H), H);
      let y0 = 0;
      for (let s = 0; s < offs.length && y0 < H; s++) {
        const rows = Math.min(rps, H - y0);
        const count = cnts[s] != null ? cnts[s] : bytes.length - offs[s];
        const d = await decodeChunk(offs[s], count, rowBytes * rows);
        undoPredictor(d, rowBytes, rows, W);
        raw.set(d.subarray(0, rowBytes * rows), y0 * rowBytes);
        y0 += rows;
      }
    }
    // to RGBA
    const c = U.makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    const out = img.data;
    const maxv = (1 << bps) - 1;
    const rv = new DataView(raw.buffer);
    const sample = (y, x, ch) => { // value of sample ch at pixel x in row y, scaled to 0..255
      if (bps === 8) return raw[y * rowBytes + x * spp + ch];
      if (bps === 16) return rv.getUint16(y * rowBytes + (x * spp + ch) * 2, le) >> 8;
      const bit = (x * spp + ch) * bps;
      const v = (raw[y * rowBytes + (bit >> 3)] >> (8 - bps - (bit & 7))) & maxv;
      return Math.round((v * 255) / maxv);
    };
    const sampleRaw = (y, x, ch) => {
      if (bps === 8) return raw[y * rowBytes + x * spp + ch];
      if (bps === 16) return rv.getUint16(y * rowBytes + (x * spp + ch) * 2, le);
      const bit = (x * spp + ch) * bps;
      return (raw[y * rowBytes + (bit >> 3)] >> (8 - bps - (bit & 7))) & maxv;
    };
    const cmap = tags[320];
    const hasAlpha = extra.length > 0 && (extra[0] === 1 || extra[0] === 2) && (photo === 2 ? spp >= 4 : photo === 5 ? spp >= 5 : spp >= 2);
    const premult = extra[0] === 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        let r, gg, b, a = 255;
        if (photo === 2 && spp >= 3) { r = sample(y, x, 0); gg = sample(y, x, 1); b = sample(y, x, 2); if (hasAlpha) a = sample(y, x, 3); } else if (photo === 3 && cmap) {
          const i = sampleRaw(y, x, 0), cs = cmap.length / 3;
          r = cmap[i] >> 8; gg = cmap[cs + i] >> 8; b = cmap[2 * cs + i] >> 8;
        } else if (photo === 5 && spp >= 4) {
          const cc = sample(y, x, 0), m = sample(y, x, 1), yy = sample(y, x, 2), k = sample(y, x, 3);
          r = Math.round((255 - cc) * (255 - k) / 255); gg = Math.round((255 - m) * (255 - k) / 255); b = Math.round((255 - yy) * (255 - k) / 255);
          if (hasAlpha) a = sample(y, x, 4);
        } else { // gray
          let v = sample(y, x, 0);
          if (photo === 0) v = 255 - v;
          r = gg = b = v;
          if (hasAlpha) a = sample(y, x, 1);
        }
        if (premult && a > 0 && a < 255) { r = Math.min(255, Math.round(r * 255 / a)); gg = Math.min(255, Math.round(gg * 255 / a)); b = Math.min(255, Math.round(b * 255 / a)); }
        out[o] = r; out[o + 1] = gg; out[o + 2] = b; out[o + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    return applyOrientation(c, g(274, 1));
  };

  function applyOrientation(c, o) {
    if (o <= 1 || o > 8) return c;
    const w = c.width, h = c.height, swap = o >= 5;
    const r = U.makeCanvas(swap ? h : w, swap ? w : h);
    const x = r.getContext('2d');
    // matrices for EXIF orientations 2..8
    const M = { 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w] }[o];
    x.setTransform(...M);
    x.drawImage(c, 0, 0);
    return r;
  }

  // ======================= TIFF writer =======================
  // opts.tiffCompression: 'none' | 'deflate'
  K.tiffEncode = async (canvas, opts) => {
    const W = canvas.width, H = canvas.height;
    const hasA = U.canvasHasAlpha(canvas);
    const spp = hasA ? 4 : 3;
    const src = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const rowBytes = W * spp;
    const deflate = (opts && opts.tiffCompression) === 'deflate';
    const rps = Math.max(1, Math.min(H, Math.floor((1 << 20) / rowBytes)));
    const strips = [];
    for (let y0 = 0; y0 < H; y0 += rps) {
      const rows = Math.min(rps, H - y0);
      const buf = new Uint8Array(rows * rowBytes);
      let o = 0;
      for (let y = y0; y < y0 + rows; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          buf[o++] = src[i]; buf[o++] = src[i + 1]; buf[o++] = src[i + 2];
          if (hasA) buf[o++] = src[i + 3];
        }
      }
      if (deflate) {
        const cs = new CompressionStream('deflate');
        const w = cs.writable.getWriter(); w.write(buf); w.close();
        strips.push(new Uint8Array(await new Response(cs.readable).arrayBuffer()));
      } else strips.push(buf);
    }
    const nTags = 13 + (hasA ? 1 : 0);
    const dataLen = strips.reduce((a, s) => a + s.length, 0);
    const pad = (n) => (n + 1) & ~1;
    let pos = 8;
    const stripOffsets = [];
    strips.forEach((s) => { stripOffsets.push(pos); pos += pad(s.length); });
    const ifdPos = pos;
    const ifdLen = 2 + nTags * 12 + 4;
    let extraPos = ifdPos + ifdLen;
    const bpsPos = extraPos; extraPos += 2 * spp; extraPos = pad(extraPos);
    const offsPos = extraPos; extraPos += 4 * strips.length;
    const cntsPos = extraPos; extraPos += 4 * strips.length;
    const resPos = extraPos; extraPos += 16;
    const out = new Uint8Array(extraPos);
    const dv = new DataView(out.buffer);
    out[0] = 0x49; out[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, ifdPos, true);
    strips.forEach((s, i) => out.set(s, stripOffsets[i]));
    let e = ifdPos;
    dv.setUint16(e, nTags, true); e += 2;
    const tag = (id, type, cnt, val) => {
      dv.setUint16(e, id, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, cnt, true);
      if (type === 3 && cnt === 1) dv.setUint16(e + 8, val, true); else dv.setUint32(e + 8, val, true);
      e += 12;
    };
    tag(256, 4, 1, W); tag(257, 4, 1, H);
    tag(258, 3, spp, bpsPos); for (let i = 0; i < spp; i++) dv.setUint16(bpsPos + i * 2, 8, true);
    tag(259, 3, 1, deflate ? 8 : 1); tag(262, 3, 1, 2);
    tag(273, 4, strips.length, strips.length === 1 ? stripOffsets[0] : offsPos);
    tag(277, 3, 1, spp); tag(278, 4, 1, rps);
    tag(279, 4, strips.length, strips.length === 1 ? strips[0].length : cntsPos);
    tag(282, 5, 1, resPos); tag(283, 5, 1, resPos + 8);
    tag(284, 3, 1, 1);
    tag(296, 3, 1, 2);
    if (hasA) tag(338, 3, 1, 2);
    dv.setUint32(e, 0, true);
    if (strips.length > 1) strips.forEach((s, i) => { dv.setUint32(offsPos + i * 4, stripOffsets[i], true); dv.setUint32(cntsPos + i * 4, s.length, true); });
    dv.setUint32(resPos, 72, true); dv.setUint32(resPos + 4, 1, true); dv.setUint32(resPos + 8, 72, true); dv.setUint32(resPos + 12, 1, true);
    if (dataLen < 0) throw new Error('unreachable');
    return out;
  };

  // ======================= SVG reader =======================
  K.svgDecode = async (bytes) => {
    let text = new TextDecoder('utf-8').decode(bytes);
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('Invalid SVG file');
    const num = (v) => { const m = /^\s*([0-9.]+)\s*(px|pt|mm|cm|in)?\s*$/.exec(v || ''); if (!m) return 0; const f = { pt: 96 / 72, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[m[2]] || 1; return parseFloat(m[1]) * f; };
    let w = num(root.getAttribute('width')), h = num(root.getAttribute('height'));
    const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if ((!w || !h) && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      if (w) h = w * vb[3] / vb[2]; else if (h) w = h * vb[2] / vb[3]; else { w = vb[2]; h = vb[3]; }
    }
    if (!w || !h) { w = 1024; h = 1024; }
    const long = Math.max(w, h);
    const scale = Math.min(4096 / long, Math.max(1, 2048 / long));
    const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    root.setAttribute('width', W); root.setAttribute('height', H);
    if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    text = new XMLSerializer().serializeToString(root);
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Could not draw the SVG file')); img.src = url; });
      const c = U.makeCanvas(W, H);
      c.getContext('2d').drawImage(img, 0, 0, W, H);
      return c;
    } finally { URL.revokeObjectURL(url); }
  };

  // ======================= HEIC / HEIF (optional component: libheif, downloaded once) =======================
  let heifReady = null;
  K.heicAvailable = async () => { try { return await PV.models.has(PV.models.byId('heic')); } catch (e) { return false; } };
  async function loadHeif(ask) {
    if (heifReady) return heifReady;
    const M = PV.models, m = M.byId('heic');
    if (!(await M.has(m))) {
      if (!ask) throw new Error('HEIC support is not installed');
      if (!(await M.ensure('heic'))) throw new Error('HEIC support is not installed');
    }
    const await_path = await M.path(m);
    heifReady = (async () => {
      if (!window.libheif) {
        await new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = PV.api.fileUrl(await_path);
          s.onload = res; s.onerror = () => rej(new Error('Could not load the HEIC component'));
          document.head.appendChild(s);
        });
      }
      let L = window.libheif;
      if (typeof L === 'function') L = await L();
      if (L && L.ready) await L.ready;
      return L;
    })();
    heifReady.catch(() => { heifReady = null; });
    return heifReady;
  }
  K.heicDecode = async (bytes, ask = true) => {
    const L = await loadHeif(ask);
    const decoder = new L.HeifDecoder();
    const imgs = decoder.decode(bytes);
    if (!imgs || !imgs.length) throw new Error('Invalid HEIC file');
    const im = imgs[0];
    const W = im.get_width(), H = im.get_height();
    const c = U.makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const data = ctx.createImageData(W, H);
    await new Promise((res, rej) => im.display(data, (d) => (d ? res() : rej(new Error('HEIC decoding failed')))));
    ctx.putImageData(data, 0, 0);
    return c;
  };

  // ======================= AVIF writer (only when the system's WebView can encode it) =======================
  K.avifEncodable = false;
  K.probeAvif = async () => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 2;
      const b = await new Promise((r) => c.toBlob(r, 'image/avif', 0.5));
      K.avifEncodable = !!b && b.type === 'image/avif';
    } catch (e) { K.avifEncodable = false; }
    return K.avifEncodable;
  };

  // ======================= routing =======================
  const SPECIAL = new Set(['tif', 'tiff', 'heic', 'heif', 'heics', 'heifs', 'hif']);
  K.isSpecial = (ext) => SPECIAL.has(String(ext || '').toLowerCase());
  // returns a canvas for formats the browser can't decode itself, or null for normal formats
  K.decodeBytes = async (bytes, ext, ask = true) => {
    ext = String(ext || '').toLowerCase();
    if (ext === 'tif' || ext === 'tiff') return K.tiffDecode(bytes);
    if (ext === 'svg') return K.svgDecode(bytes);
    if (SPECIAL.has(ext)) return K.heicDecode(bytes, ask);
    // wrong extension: look at the first bytes
    if (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 42 && bytes[3] === 0) return K.tiffDecode(bytes);
    if (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 42) return K.tiffDecode(bytes);
    return null;
  };

  // ---- thumbnails for formats the browser can't show in <img> ----
  const thumbCache = new Map();
  let thumbBusy = 0;
  const thumbWait = [];
  const runThumb = async (path, img) => {
    try {
      let url = thumbCache.get(path);
      if (!url) {
        const ext = U.extname(path);
        if ((ext === 'heic' || ext === 'heif' || ext === 'hif') && !(await K.heicAvailable())) return;
        const bytes = await PV.api.readBytes(path);
        const cv = await K.decodeBytes(bytes, ext, false);
        const k = Math.min(1, 256 / Math.max(cv.width, cv.height));
        const sm = k < 1 ? U.resizeCanvas(cv, Math.max(1, Math.round(cv.width * k)), Math.max(1, Math.round(cv.height * k))) : cv;
        url = URL.createObjectURL(await U.canvasToBlob(sm, 'image/jpeg', 0.8));
        thumbCache.set(path, url);
        img._dims = [cv.width, cv.height];
      }
      img.src = url;
      img.dispatchEvent(new Event('thumbready'));
    } catch (e) { /* no thumbnail */ }
  };
  const pump = () => {
    while (thumbBusy < 2 && thumbWait.length) {
      const [p, i] = thumbWait.shift();
      thumbBusy++;
      runThumb(p, i).finally(() => { thumbBusy--; pump(); });
    }
  };
  // <img> for a file path; TIFF / HEIC get a generated thumbnail.
  // Pictures are loaded only when they come near the screen, and only a few at a time, so that a folder of big
  // photos does not make the program busy decoding hundreds of full-size files for tiny thumbnails.
  // JPEG photos usually carry a small preview inside (EXIF): showing it is almost instant
  const embCache = new Map();
  const ORIENT = { 2: [-1, 0, 0, 1, 1, 0], 3: [-1, 0, 0, -1, 1, 1], 4: [1, 0, 0, -1, 0, 1], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, 1, 0], 7: [0, -1, -1, 0, 1, 1], 8: [0, -1, 1, 0, 0, 1] };
  K.embeddedThumb = async (path) => {
    if (embCache.has(path)) return embCache.get(path);
    let url = null;
    try {
      const b = await PV.api.readThumb(path);
      if (b && b.length > 100) {
        const bmp = await createImageBitmap(new Blob([b.subarray(1)], { type: 'image/jpeg' }));
        const o = b[0], m = ORIENT[o];
        const sw = o >= 5 && o <= 8;
        const w = sw ? bmp.height : bmp.width, h = sw ? bmp.width : bmp.height;
        const cv = U.makeCanvas(w, h), g = cv.getContext('2d');
        if (m) g.setTransform(m[0], m[1], m[2], m[3], m[4] * w, m[5] * h);
        g.drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
        url = URL.createObjectURL(await U.canvasToBlob(cv, 'image/jpeg', 0.88));
      }
    } catch (e) { url = null; }
    embCache.set(path, url);
    return url;
  };
  const embQ = [];
  let embBusy = 0;
  const embPump = () => {
    while (embBusy < 6 && embQ.length) {
      const img = embQ.shift();
      if (!img.isConnected) continue;
      embBusy++;
      K.embeddedThumb(img._path).then((url) => {
        if (!img.isConnected) return;
        if (url) img.src = url; else { loadQ.push(img); loadPump(); }
      }).finally(() => { embBusy--; embPump(); });
    }
  };
  const MAX_LOADS = 3;
  const loadQ = [];
  let loading = 0;
  const loadPump = () => {
    while (loading < MAX_LOADS && loadQ.length) {
      const img = loadQ.shift();
      if (!img.isConnected) continue; // removed meanwhile (the strip / list was rebuilt)
      loading++;
      const done = () => { loading--; loadPump(); };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      img.src = img._url;
    }
  };
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const img = e.target;
      if (img._special) { thumbWait.push([img._path, img]); pump(); } else if (img._embed) { embQ.push(img); embPump(); } else { loadQ.push(img); loadPump(); }
    }
  }, { rootMargin: '300px' }) : null;
  U.pathImg = (path, props) => {
    const img = PV.h('img', props || {});
    img.removeAttribute('loading');
    img._path = path;
    img._special = K.isSpecial(U.extname(path));
    img._url = img._special ? '' : PV.api.fileUrl(path);
    const cls = String((props && props.class) || '');
    // small thumbnails use the picture stored inside JPEG photos; big previews (properties) use the real file
    img._embed = PV.api.inTauri && /\.jpe?g$/i.test(path) && !/propthumb/.test(cls) && (!/thumbimg/.test(cls) || (PV.settings.data.thumbSize || 140) <= 200);
    if (io) io.observe(img);
    else if (img._special) { thumbWait.push([path, img]); pump(); } else img.src = img._url;
    return img;
  };
})();
