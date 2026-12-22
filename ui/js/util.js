// Shared helpers
window.PV = window.PV || {};
(function () {
  const U = {};

  U.IMAGE_EXTS = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'gif', 'bmp', 'webp', 'ico', 'avif', 'tif', 'tiff', 'svg', 'heic', 'heif', 'hif'];
  U.isImageExt = (ext) => U.IMAGE_EXTS.includes(String(ext || '').toLowerCase());
  U.MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg',
    png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
    ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif', hif: 'image/heif',
  };

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.uid = (() => { let n = 0; return () => 'o' + Date.now().toString(36) + (n++); })();
  U.deg = (r) => (r * 180) / Math.PI;
  U.rad = (d) => (d * Math.PI) / 180;

  // ---- paths (Windows and Unix style) ----
  U.sep = (p) => (p.includes('\\') || /^[A-Za-z]:/.test(p) ? '\\' : '/');
  U.basename = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p);
  U.extname = (p) => {
    const b = U.basename(p);
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(i + 1).toLowerCase() : '';
  };
  U.stem = (p) => {
    const b = U.basename(p);
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(0, i) : b;
  };
  U.dirname = (p) => {
    const s = String(p);
    const m = s.match(/^(.*)[\\/][^\\/]*$/);
    if (!m) return '';
    let d = m[1];
    if (/^[A-Za-z]:$/.test(d)) d += '\\';
    return d || (s.startsWith('/') ? '/' : '');
  };
  U.join = (dir, name) => {
    if (!dir) return name;
    const s = U.sep(dir);
    return dir.endsWith('\\') || dir.endsWith('/') ? dir + name : dir + s + name;
  };
  U.isRoot = (p) => /^[A-Za-z]:[\\/]?$/.test(p) || p === '/';

  // ---- formatting ----
  U.fmtSize = (b) => {
    if (b == null) return '';
    if (b < 1024) return b + ' B';
    const u = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (b >= 100 ? b.toFixed(0) : b.toFixed(2).replace(/\.?0+$/, '')) + ' ' + u[i];
  };
  U.pad2 = (n) => String(n).padStart(2, '0');
  U.fmtDate = (secs) => {
    if (!secs) return '';
    const d = new Date(secs * 1000);
    let h = d.getHours();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${d.getFullYear()}/${U.pad2(d.getMonth() + 1)}/${U.pad2(d.getDate())}  ${U.pad2(h)}:${U.pad2(d.getMinutes())} ${ap}`;
  };

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  U.naturalCompare = (a, b) => collator.compare(a, b);

  U.debounce = (fn, ms) => {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  };
  U.raf = (fn) => {
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; fn(); });
    };
  };

  // ---- colors ----
  U.hexToRgb = (hex) => {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  U.rgbToHex = (r, g, b) =>
    '#' + [r, g, b].map((v) => U.clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

  // ---- canvas helpers ----
  U.makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };
  U.copyCanvas = (src) => {
    const c = U.makeCanvas(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  };
  U.canvasToBlob = (canvas, type, quality) =>
    new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality);
    });
  U.blobToBytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

  // Decode bytes into a canvas (respects EXIF orientation)
  U.decodeToCanvas = async (bytes, mime) => {
    const blob = new Blob([bytes], { type: mime || 'image/png' });
    const bmp = await createImageBitmap(blob);
    const c = U.makeCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return c;
  };

  U.canvasHasAlpha = (canvas) => {
    const w = canvas.width, h = canvas.height;
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
    const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) if (d[(y * w + x) * 4 + 3] < 255) return true;
    }
    return false;
  };

  // Put canvas on a solid background (for formats without transparency)
  U.flattenOn = (canvas, color) => {
    const c = U.makeCanvas(canvas.width, canvas.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = color || '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(canvas, 0, 0);
    return c;
  };

  // Resize with decent quality (stepwise halving when shrinking a lot)
  U.resizeCanvas = (src, nw, nh, smooth = true) => {
    nw = Math.max(1, Math.round(nw));
    nh = Math.max(1, Math.round(nh));
    let cur = src;
    let cw = src.width, ch = src.height;
    while (smooth && (cw / 2 >= nw || ch / 2 >= nh)) {
      const w2 = Math.max(nw, Math.floor(cw / 2));
      const h2 = Math.max(nh, Math.floor(ch / 2));
      const t = U.makeCanvas(w2, h2);
      const tc = t.getContext('2d');
      tc.imageSmoothingQuality = 'high';
      tc.drawImage(cur, 0, 0, w2, h2);
      cur = t; cw = w2; ch = h2;
    }
    const out = U.makeCanvas(nw, nh);
    const oc = out.getContext('2d');
    oc.imageSmoothingEnabled = smooth;
    oc.imageSmoothingQuality = 'high';
    oc.drawImage(cur, 0, 0, nw, nh);
    return out;
  };

  // ---- tiny event bus ----
  const handlers = {};
  PV.bus = {
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit(ev, ...a) { (handlers[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); },
  };

  PV.util = U;

  // On many keyboards (Arabic included) the right Alt key is "AltGr", which the system reports as Ctrl + Alt.
  // Report it as a plain Alt so it never acts like Ctrl (symmetric resize, copy-drag, shortcuts ...).
  // Windows sends AltGr as a fake "ControlLeft" key-down immediately followed by "AltRight": track the real keys so that fake Ctrl is ignored
  // the fake Ctrl of AltGr is always the LEFT one, so a held right Ctrl is always real
  let realCtrl = false, ctrlAt = 0, altGr = false, ctrlR = false;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ControlRight') ctrlR = true;
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') { realCtrl = true; ctrlAt = e.timeStamp; }
    else if (e.code === 'AltRight') { if (realCtrl && e.timeStamp - ctrlAt < 20) realCtrl = false; altGr = true; }
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ControlRight') ctrlR = false;
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') realCtrl = false;
    else if (e.code === 'AltRight') altGr = false;
  }, true);
  window.addEventListener('blur', () => { realCtrl = false; altGr = false; ctrlR = false; });
  // with some layouts (Arabic) the system does not report Alt at all while AltGr is held: report it from the tracked key
  [MouseEvent.prototype, KeyboardEvent.prototype].forEach((P) => {
    const ga = Object.getOwnPropertyDescriptor(P, 'altKey');
    if (!ga || !ga.get) return;
    Object.defineProperty(P, 'altKey', { configurable: true, get() { return ga.get.call(this) || altGr; } });
  });
  [MouseEvent.prototype, KeyboardEvent.prototype].forEach((P) => {
    const g = Object.getOwnPropertyDescriptor(P, 'ctrlKey');
    if (!g || !g.get) return;
    Object.defineProperty(P, 'ctrlKey', { configurable: true, get() {
      const v = g.get.call(this);
      if (!v) return false;
      if (ctrlR) return true;
      if (this.getModifierState && this.getModifierState('AltGraph')) return false;
      return !(altGr && !realCtrl);
    } });
  });
})();
