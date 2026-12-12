// Local AI models: downloaded once (first use), stored on this computer, then run offline with ONNX Runtime (WebAssembly).
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const M = (PV.models = {});

  const RT_VER = '1.17.1';
  const RT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + RT_VER + '/dist/';
  const RT = [
    { id: 'rt_js', file: 'ort.min.js', url: RT_BASE + 'ort.min.js', mb: 0.6, min: 100000 },
    { id: 'rt_wasm', file: 'ort-wasm-simd.wasm', url: RT_BASE + 'ort-wasm-simd.wasm', mb: 9, min: 1000000 },
  ];
  const HF = 'https://huggingface.co/';
  const PADDLE = HF + 'monkt/paddleocr-onnx/resolve/main/';
  const REMBG = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/';
  // Models. To use another source or model, change url/file here only.
  M.REG = [
    { id: 'bg_fast', name: 'model_bg_fast', desc: 'model_bg_fast_d', file: 'u2netp.onnx', url: REMBG + 'u2netp.onnx', mb: 5, min: 3e6, size: 320 },
    { id: 'colorize', name: 'model_colorize', desc: 'model_colorize_d', file: 'ddcolor-tiny-fp16.onnx', url: HF + 'edgetools/ddcolor/resolve/main/ddcolor-tiny-fp16.onnx', mb: 130, min: 60e6, size: 512 },
    { id: 'lama', name: 'model_lama', desc: 'model_lama_d', file: 'lama_fp32.onnx', url: HF + 'Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx', mb: 208, min: 100e6, size: 512 },
    { id: 'esr2', name: 'model_esr2', desc: 'model_esr_d', file: 'real_esrgan_x2.onnx', url: HF + 'SceneWorks/real-esrgan-onnx/resolve/main/real_esrgan_x2.onnx', mb: 64, min: 5e6 },
    { id: 'esr4', name: 'model_esr4', desc: 'model_esr_d', file: 'real_esrgan_x4.onnx', url: HF + 'SceneWorks/real-esrgan-onnx/resolve/main/real_esrgan_x4.onnx', mb: 64, min: 5e6 },
    { id: 'gfpgan', name: 'model_gfpgan', desc: 'model_gfpgan_d', file: 'GFPGANv1.4.onnx', url: HF + 'netrunner-exe/Face-Upscalers-onnx/resolve/main/GFPGANv1.4.onnx', mb: 340, min: 150e6, size: 512 },
    { id: 'codeformer', name: 'model_codeformer', desc: 'model_codeformer_d', file: 'codeformer.onnx', url: HF + 'sunseeker001/models-3.0.0/resolve/main/codeformer.onnx', mb: 377, min: 150e6, size: 512 },
    { id: 'sam', name: 'model_sam', desc: 'model_sam_d', file: 'mobile_sam_image_encoder.onnx', url: HF + 'Acly/MobileSAM/resolve/main/mobile_sam_image_encoder.onnx', mb: 45, min: 15e6, needs: ['sam_dec'] },
    { id: 'sam_dec', hidden: true, file: 'sam_mask_decoder_multi.onnx', url: HF + 'Acly/MobileSAM/resolve/main/sam_mask_decoder_multi.onnx', mb: 17, min: 5e6 },
    { id: 'ocr_ar', name: 'model_ocr', desc: 'model_ocr_d', file: 'ppocr_arabic_rec.onnx', url: PADDLE + 'languages/arabic/rec.onnx', mb: 12, min: 3e6, needs: ['ocr_det', 'ocr_dict'] },
    { id: 'ocr_det', hidden: true, file: 'ppocr_det_v3.onnx', url: PADDLE + 'detection/v3/det.onnx', mb: 2.5, min: 1e6 },
    { id: 'ocr_dict', hidden: true, file: 'ppocr_arabic_dict.txt', url: PADDLE + 'languages/arabic/dict.txt', mb: 0.1, min: 200 },
    { id: 'bg_high', name: 'model_bg_high', desc: 'model_bg_high_d', file: 'u2net.onnx', url: REMBG + 'u2net.onnx', mb: 176, min: 100e6, size: 320 },
  ];
  // optional component (not an AI model): lets the program open HEIC / HEIF photos (iPhone)
  M.REG.push({ id: 'heic', name: 'model_heic', desc: 'model_heic_d', file: 'libheif-bundle.js', url: 'https://cdn.jsdelivr.net/npm/libheif-js@1.23.2/libheif-wasm/libheif-bundle.js', mb: 1.6, min: 300000, noRuntime: true });
  M.byId = (id) => M.REG.find((m) => m.id === id);

  let baseDir = null;
  M.dir = async () => {
    if (baseDir) return baseDir;
    let d = '';
    try { d = await window.__TAURI__.path.appLocalDataDir(); } catch (e) { /* fall back */ }
    if (!d) d = await PV.api.tempDir();
    baseDir = U.join(d, 'IMGGlass', 'models');
    return baseDir;
  };
  M.path = (item) => pathOf(item);
  const pathOf = async (item, sub) => U.join(await M.dir(), sub ? U.join(sub, item.file) : item.file);
  const rtPath = (item) => pathOf(item, 'runtime');

  const sizeOf = async (p) => { try { return (await PV.api.fileInfo(p)).size || 0; } catch (e) { return 0; } };
  const parts = (m) => [m].concat((m.needs || []).map(M.byId));
  const hasOne = async (m) => (await sizeOf(await pathOf(m))) >= m.min;
  const missing = async (m) => { const out = []; for (const p of parts(m)) if (!(await hasOne(p))) out.push(p); return out; };
  M.has = async (m) => (await missing(m)).length === 0;
  M.status = async () => {
    const out = {};
    for (const m of M.REG) if (!m.hidden) out[m.id] = await M.has(m);
    return out;
  };

  async function download(items, resolvePath, title) {
    const prog = PV.ui.progress();
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' },
      h('div', { class: 'mtitle' }, title), h('div', { class: 'mbody' }, prog.el, h('div', { class: 'hint' }, t('model_downloading_hint')))));
    document.body.appendChild(overlay);
    try {
      const total = items.reduce((a, i) => a + i.mb, 0);
      let done = 0;
      for (const it of items) {
        const dest = await resolvePath(it);
        if ((await sizeOf(dest)) >= it.min) { done += it.mb; continue; }
        let stop = false;
        const poll = (async () => {
          while (!stop) {
            const s = (await sizeOf(dest + '.part')) / 1048576;
            const f = Math.min(1, (done + Math.min(s, it.mb)) / total);
            prog.set(f, t('model_downloaded_mb', (done + s).toFixed(1), total.toFixed(0)));
            await new Promise((r) => setTimeout(r, 400));
          }
        })();
        let res;
        try { res = await PV.api.runPs('download', [it.url, dest]); } finally { stop = true; await poll; }
        if (String(res).startsWith('ERROR:')) throw new Error(String(res).replace(/^ERROR:\s*/, '') + '\n' + it.url);
        if ((await sizeOf(dest)) < it.min) throw new Error(t('model_download_incomplete') + '\n' + it.url);
        done += it.mb;
      }
      prog.set(1, '');
    } finally { overlay.remove(); }
  }

  M.remove = async (m) => {
    for (const part of parts(m)) {
      const res = await PV.api.runPs('download', ['DELETE', await pathOf(part)]);
      if (String(res).startsWith('ERROR:')) throw new Error(String(res));
    }
  };

  M.downloadModel = async (m) => {
    if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return false; }
    try {
      const need = [];
      if (!m.noRuntime) for (const r of RT) if ((await sizeOf(await rtPath(r))) < r.min) need.push(r);
      if (need.length) await download(need, rtPath, t('model_runtime_title'));
      const miss = await missing(m);
      if (miss.length) await download(miss, (i) => pathOf(i), t(m.name));
      return true;
    } catch (e) { PV.ui.message(t('model_download_failed') + '\n' + (e.message || e)); return false; }
  };

  // makes sure a model (and the runtime) is on disk; asks before downloading
  M.ensure = async (id) => {
    const m = M.byId(id);
    if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return false; }
    const miss = await missing(m);
    if (!miss.length) return true;
    const rtNeed = [];
    if (!m.noRuntime) for (const r of RT) if ((await sizeOf(await rtPath(r))) < r.min) rtNeed.push(r);
    const mb = miss.reduce((a, r) => a + r.mb, 0) + rtNeed.reduce((a, r) => a + r.mb, 0);
    const ok = await PV.ui.confirm(t('model_need_download', t(m.name), Math.round(mb)), t('model_download'));
    if (!ok) return false;
    return M.downloadModel(m);
  };

  // install a model from a file the user already has (works when the download link is blocked or changed)
  M.importFile = async (m) => {
    try {
      const r = await PV.api.pickFiles({ multiple: false, images: false });
      if (!r.length) return false;
      const dest = await pathOf(m);
      const norm = r[0].replace(/\\/g, '/');
      const res = await PV.api.runPs('download', ['file:///' + norm, dest]);
      if (String(res).startsWith('ERROR:')) throw new Error(String(res).replace(/^ERROR:\s*/, ''));
      M.release(m.id);
      PV.ui.toast(t('model_imported'));
      return true;
    } catch (e) { PV.ui.message(String(e.message || e)); return false; }
  };

  // ---------- ONNX runtime ----------
  let ortReady = null;
  M.loadRuntime = () => {
    if (ortReady) return ortReady;
    ortReady = (async () => {
      if (!window.ort) {
        const js = await rtPath(RT[0]);
        await new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = PV.api.fileUrl(js);
          s.onload = res; s.onerror = () => rej(new Error('runtime load failed'));
          document.head.appendChild(s);
        });
      }
      const wasm = PV.api.fileUrl(await rtPath(RT[1]));
      window.ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': wasm, 'ort-wasm.wasm': wasm, 'ort-wasm-simd-threaded.wasm': wasm, 'ort-wasm-threaded.wasm': wasm };
      window.ort.env.wasm.numThreads = 1;
      window.ort.env.wasm.proxy = false;
      return window.ort;
    })();
    ortReady.catch(() => { ortReady = null; });
    return ortReady;
  };

  const sessions = {};
  M.session = async (m) => {
    if (sessions[m.id]) return sessions[m.id];
    const ort = await M.loadRuntime();
    const bytes = await PV.api.readBytes(await pathOf(m));
    const s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    sessions[m.id] = s;
    return s;
  };
  M.release = (id) => { delete sessions[id]; };

  // ---------- background removal (U2-Net family) ----------
  const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
  // returns alpha (Uint8ClampedArray, canvas.width*canvas.height)
  M.bgAlpha = async (canvas, id) => {
    const m = M.byId(id);
    if (!(await M.ensure(id))) return null;
    const ort = await M.loadRuntime();
    const sess = await M.session(m);
    const S = m.size;
    const small = U.makeCanvas(S, S);
    const g = small.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
    g.drawImage(canvas, 0, 0, S, S);
    const px = g.getImageData(0, 0, S, S).data;
    let mx = 1;
    for (let i = 0; i < px.length; i += 4) mx = Math.max(mx, px[i], px[i + 1], px[i + 2]);
    const n = S * S, inp = new Float32Array(3 * n);
    for (let p = 0, i = 0; p < n; p++, i += 4) for (let c = 0; c < 3; c++) inp[c * n + p] = (px[i + c] / mx - MEAN[c]) / STD[c];
    const feeds = {}; feeds[sess.inputNames[0]] = new ort.Tensor('float32', inp, [1, 3, S, S]);
    const res = await sess.run(feeds);
    const out = res[sess.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
    const rng = hi - lo || 1;
    const mc = U.makeCanvas(S, S);
    const mg = mc.getContext('2d');
    const im = mg.createImageData(S, S);
    for (let i = 0; i < n; i++) { const v = Math.round(((out[i] - lo) / rng) * 255); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    mg.putImageData(im, 0, 0);
    const big = U.makeCanvas(canvas.width, canvas.height);
    const bg = big.getContext('2d', { willReadFrequently: true });
    bg.imageSmoothingEnabled = true; bg.imageSmoothingQuality = 'high';
    bg.drawImage(mc, 0, 0, canvas.width, canvas.height);
    const d = bg.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let p = 0; p < alpha.length; p++) alpha[p] = d[p * 4];
    return alpha;
  };

  // ---------- shared helpers ----------
  const tick = () => new Promise((r) => setTimeout(r, 0));
  // runs fn(progress(f,text), ctl) under a modal with a progress bar and a Cancel button. Returns fn's result, or null when cancelled/failed.
  M.work = async (title, fn) => {
    const prog = PV.ui.progress();
    const ctl = { cancelled: false };
    const cancel = PV.ui.btn({ label: t('cancel'), onClick: () => { ctl.cancelled = true; cancel.disabled = true; } });
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' },
      h('div', { class: 'mtitle' }, title), h('div', { class: 'mbody' }, prog.el), h('div', { class: 'mbtns' }, cancel)));
    document.body.appendChild(overlay);
    await tick();
    try { return await fn((f, tx) => prog.set(f, tx || Math.round(f * 100) + '%'), ctl); }
    catch (e) { if (!ctl.cancelled) PV.ui.message(String(e.message || e)); return null; }
    finally { overlay.remove(); }
  };
  const toTensor = (ort, data, dims) => new ort.Tensor('float32', data, dims);
  const cropCanvas = (src, x, y, w, hh) => { const c = U.makeCanvas(w, hh); c.getContext('2d').drawImage(src, x, y, w, hh, 0, 0, w, hh); return c; };
  const scaleCanvas = (src, w, hh) => { const c = U.makeCanvas(w, hh); const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, hh); return c; };
  const flatWhite = (src) => { const c = U.makeCanvas(src.width, src.height); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0); return c; };
  const bboxOf = (mask, w, hh, thr = 127) => {
    let x0 = w, y0 = hh, x1 = -1, y1 = -1;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };
  const blurMask = (a, w, hh, r) => { // box blur on a Float32Array mask 0..1
    if (r < 1) return a;
    const t1 = new Float32Array(a.length), out = new Float32Array(a.length), k = 2 * r + 1;
    for (let y = 0; y < hh; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t1[y * w + x] = s / k; s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t1[Math.min(hh - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < hh; y++) { out[y * w + x] = s / k; s += t1[Math.min(hh - 1, y + r + 1) * w + x] - t1[Math.max(0, y - r) * w + x]; } }
    return out;
  };
  const dilate = (a, w, hh, r) => { // square dilation of a 0..1 mask
    if (r < 1) return a;
    const t1 = new Float32Array(a.length), out = new Float32Array(a.length);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w && a[y * w + xx] > m) m = a[y * w + xx]; } t1[y * w + x] = m; }
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < hh && t1[yy * w + x] > m) m = t1[yy * w + x]; } out[y * w + x] = m; }
    return out;
  };

  // ---------- upscaling (Real-ESRGAN, processed in tiles) ----------
  // returns a new canvas scale x larger (scale = 2 or 4)
  M.upscale = async (canvas, scale, prog, ctl) => {
    const id = scale >= 4 ? 'esr4' : 'esr2', m = M.byId(id);
    if (!(await M.ensure(id))) return null;
    const ort = await M.loadRuntime();
    const sess = await M.session(m);
    const W = canvas.width, H = canvas.height, hasA = U.canvasHasAlpha(canvas);
    const src = flatWhite(canvas), sg = src.getContext('2d', { willReadFrequently: true });
    const out = U.makeCanvas(W * scale, H * scale), og = out.getContext('2d');
    const TILE = 128, PAD = 12;
    const tilesX = Math.ceil(W / TILE), tilesY = Math.ceil(H / TILE), total = tilesX * tilesY;
    let n = 0;
    for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
      if (ctl && ctl.cancelled) return null;
      const x0 = tx * TILE, y0 = ty * TILE, x1 = Math.min(W, x0 + TILE), y1 = Math.min(H, y0 + TILE);
      const cx0 = Math.max(0, x0 - PAD), cy0 = Math.max(0, y0 - PAD), cx1 = Math.min(W, x1 + PAD), cy1 = Math.min(H, y1 + PAD);
      const w = cx1 - cx0, hh = cy1 - cy0, px = sg.getImageData(cx0, cy0, w, hh).data, np = w * hh, inp = new Float32Array(3 * np);
      for (let p = 0, i = 0; p < np; p++, i += 4) { inp[p] = px[i] / 255; inp[np + p] = px[i + 1] / 255; inp[2 * np + p] = px[i + 2] / 255; }
      const feeds = {}; feeds[sess.inputNames[0]] = toTensor(ort, inp, [1, 3, hh, w]);
      const res = await sess.run(feeds);
      const o = res[sess.outputNames[0]].data, ow = w * scale, oh = hh * scale, on = ow * oh;
      const tile = U.makeCanvas(ow, oh), tg = tile.getContext('2d'), im = tg.createImageData(ow, oh);
      for (let p = 0, i = 0; p < on; p++, i += 4) { im.data[i] = o[p] * 255; im.data[i + 1] = o[on + p] * 255; im.data[i + 2] = o[2 * on + p] * 255; im.data[i + 3] = 255; }
      tg.putImageData(im, 0, 0);
      const sx = (x0 - cx0) * scale, sy = (y0 - cy0) * scale, sw = (x1 - x0) * scale, sh = (y1 - y0) * scale;
      og.drawImage(tile, sx, sy, sw, sh, x0 * scale, y0 * scale, sw, sh);
      n++; if (prog) prog(n / total, t('model_tile_progress', n, total));
      await tick();
    }
    if (hasA) { // keep transparency: smooth-scale the original alpha
      const a = scaleCanvas(canvas, W * scale, H * scale), ad = a.getContext('2d').getImageData(0, 0, a.width, a.height), od = og.getImageData(0, 0, out.width, out.height);
      for (let i = 3; i < od.data.length; i += 4) od.data[i] = ad.data[i];
      og.putImageData(od, 0, 0);
    }
    return out;
  };

  // ---------- inpainting (LaMa) : fills the masked area of `canvas` (in place). mask: Uint8 canvas.width*canvas.height ----------
  M.inpaint = async (canvas, mask, prog, ctl) => {
    const m = M.byId('lama');
    const W = canvas.width, H = canvas.height;
    const bb = bboxOf(mask, W, H);
    if (!bb) { PV.ui.toast(t('nothing_to_fix')); return false; }
    if (!(await M.ensure('lama'))) return false;
    const ort = await M.loadRuntime();
    const sess = await M.session(m);
    const S = 512;
    const ctxMargin = Math.max(48, Math.round(Math.max(bb.w, bb.h) * 0.6));
    let side = Math.max(bb.w, bb.h) + 2 * ctxMargin;
    side = Math.max(side, 192);
    const cw = Math.min(W, side), chh = Math.min(H, side);
    const cx = Math.max(0, Math.min(W - cw, Math.round(bb.x + bb.w / 2 - cw / 2))), cy = Math.max(0, Math.min(H - chh, Math.round(bb.y + bb.h / 2 - chh / 2)));
    const colour = scaleCanvas(flatWhite(cropCanvas(canvas, cx, cy, cw, chh)), S, S);
    const px = colour.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S, S).data;
    // mask at model size
    const mc = U.makeCanvas(cw, chh), mg = mc.getContext('2d'), mi = mg.createImageData(cw, chh);
    for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) { const v = mask[(cy + y) * W + cx + x]; const i = (y * cw + x) * 4; mi.data[i] = mi.data[i + 1] = mi.data[i + 2] = 255; mi.data[i + 3] = v; }
    mg.putImageData(mi, 0, 0);
    const mm = scaleCanvas(mc, S, S).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S, S).data;
    let mk = new Float32Array(S * S);
    for (let p = 0; p < S * S; p++) mk[p] = mm[p * 4 + 3] > 40 ? 1 : 0;
    mk = dilate(mk, S, S, 2);
    const np = S * S, img = new Float32Array(3 * np);
    for (let p = 0, i = 0; p < np; p++, i += 4) { img[p] = px[i] / 255; img[np + p] = px[i + 1] / 255; img[2 * np + p] = px[i + 2] / 255; }
    const feeds = {};
    const nameMask = sess.inputNames.find((n) => /mask/i.test(n)) || sess.inputNames[1], nameImg = sess.inputNames.find((n) => n !== nameMask) || sess.inputNames[0];
    feeds[nameImg] = toTensor(ort, img, [1, 3, S, S]);
    feeds[nameMask] = toTensor(ort, Float32Array.from(mk), [1, 1, S, S]);
    if (prog) prog(0.3, t('working'));
    await tick();
    const res = await sess.run(feeds);
    const o = res[sess.outputNames[0]].data;
    let mx = 0; for (let i = 0; i < o.length; i += 97) if (o[i] > mx) mx = o[i];
    const k = mx > 2 ? 1 : 255;
    const oc = U.makeCanvas(S, S), og = oc.getContext('2d'), oi = og.createImageData(S, S);
    for (let p = 0, i = 0; p < np; p++, i += 4) { oi.data[i] = o[p] * k; oi.data[i + 1] = o[np + p] * k; oi.data[i + 2] = o[2 * np + p] * k; oi.data[i + 3] = 255; }
    og.putImageData(oi, 0, 0);
    const filled = scaleCanvas(oc, cw, chh), fd = filled.getContext('2d').getImageData(0, 0, cw, chh).data;
    // blend only where the user marked (soft edge)
    let sm = new Float32Array(cw * chh);
    for (let i = 0; i < sm.length; i++) sm[i] = mask[(cy + ((i / cw) | 0)) * W + cx + (i % cw)] / 255;
    sm = blurMask(dilate(sm, cw, chh, 2), cw, chh, 2);
    const g = canvas.getContext('2d'), cur = g.getImageData(cx, cy, cw, chh);
    for (let p = 0, i = 0; p < sm.length; p++, i += 4) { const a = Math.min(1, sm[p] * 1.4); cur.data[i] += (fd[i] - cur.data[i]) * a; cur.data[i + 1] += (fd[i + 1] - cur.data[i + 1]) * a; cur.data[i + 2] += (fd[i + 2] - cur.data[i + 2]) * a; if (cur.data[i + 3] < 255) cur.data[i + 3] += (255 - cur.data[i + 3]) * a; }
    g.putImageData(cur, cx, cy);
    if (prog) prog(1);
    return true;
  };

  // ---------- face restoration (GFPGAN) on the area the user marked ----------
  M.restoreFace = async (canvas, mask, prog, ctl, opts = {}) => {
    const fid = opts.engine === 'codeformer' ? 'codeformer' : 'gfpgan';
    const m = M.byId(fid);
    const W = canvas.width, H = canvas.height;
    const bb = bboxOf(mask, W, H);
    if (!bb) { PV.ui.toast(t('nothing_to_fix')); return false; }
    if (!(await M.ensure(fid))) return false;
    const ort = await M.loadRuntime();
    const sess = await M.session(m);
    const S = 512, side = Math.round(Math.max(bb.w, bb.h) * 1.25);
    const cw = Math.min(W, side), chh = Math.min(H, side);
    const cx = Math.max(0, Math.min(W - cw, Math.round(bb.x + bb.w / 2 - cw / 2))), cy = Math.max(0, Math.min(H - chh, Math.round(bb.y + bb.h / 2 - chh / 2)));
    const px = scaleCanvas(flatWhite(cropCanvas(canvas, cx, cy, cw, chh)), S, S).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S, S).data;
    const np = S * S, inp = new Float32Array(3 * np);
    for (let p = 0, i = 0; p < np; p++, i += 4) for (let c = 0; c < 3; c++) inp[c * np + p] = (px[i + c] / 255 - 0.5) / 0.5;
    const feeds = {}, inName = sess.inputNames.find((n) => /^(input|x|image)/i.test(n)) || sess.inputNames[0];
    feeds[inName] = toTensor(ort, inp, [1, 3, S, S]);
    const wv = opts.fidelity != null ? opts.fidelity : 0.7; // CodeFormer: 0 = best quality, 1 = most faithful to the original face
    const others = sess.inputNames.filter((n) => n !== inName);
    const setW = (f64) => others.forEach((n) => { feeds[n] = f64 ? new ort.Tensor('float64', Float64Array.of(wv), [1]) : toTensor(ort, Float32Array.of(wv), [1]); });
    if (prog) prog(0.3, t('working'));
    await tick();
    let res;
    try { setW(true); res = await sess.run(feeds); } catch (e) { if (!others.length) throw e; setW(false); res = await sess.run(feeds); }
    const o = res[sess.outputNames[0]].data;
    const oc = U.makeCanvas(S, S), og = oc.getContext('2d'), oi = og.createImageData(S, S);
    for (let p = 0, i = 0; p < np; p++, i += 4) for (let c = 0; c < 3; c++) oi.data[i + c] = Math.max(0, Math.min(255, (o[c * np + p] * 0.5 + 0.5) * 255)), oi.data[i + 3] = 255;
    og.putImageData(oi, 0, 0);
    const face = scaleCanvas(oc, cw, chh).getContext('2d').getImageData(0, 0, cw, chh).data;
    // blend with the user's marked area, softened
    let sm = new Float32Array(cw * chh);
    for (let i = 0; i < sm.length; i++) sm[i] = mask[(cy + ((i / cw) | 0)) * W + cx + (i % cw)] / 255;
    sm = blurMask(sm, cw, chh, Math.max(3, Math.round(Math.min(cw, chh) / 25)));
    const g = canvas.getContext('2d'), cur = g.getImageData(cx, cy, cw, chh);
    for (let p = 0, i = 0; p < sm.length; p++, i += 4) { const a = sm[p]; cur.data[i] += (face[i] - cur.data[i]) * a; cur.data[i + 1] += (face[i + 1] - cur.data[i + 1]) * a; cur.data[i + 2] += (face[i + 2] - cur.data[i + 2]) * a; }
    g.putImageData(cur, cx, cy);
    return true;
  };

  // ---------- colourise (DDColor) ----------
  const f = (c) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92);
  const finv = (c) => (c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c);
  const lf = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const lfi = (v) => { const v3 = v * v * v; return v3 > 0.008856 ? v3 : (v - 16 / 116) / 7.787; };
  function rgbToLab(r, g, b) { // r,g,b 0..1 -> [L 0..100, a, b]
    r = f(r); g = f(g); b = f(b);
    const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b, Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
    const fx = lf(X), fy = lf(Y), fz = lf(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function labToRgb(L, a, b) { // -> r,g,b 0..255
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const X = lfi(fx) * 0.95047, Y = lfi(fy), Z = lfi(fz) * 1.08883;
    const r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, bb = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    const c = (v) => Math.max(0, Math.min(255, finv(Math.max(0, Math.min(1, v))) * 255));
    return [c(r), c(g), c(bb)];
  }
  // intensity: 0.5..1.5 multiplier of the colour strength
  M.colorize = async (canvas, intensity = 1, prog, ctl) => {
    const m = M.byId('colorize');
    if (!(await M.ensure('colorize'))) return null;
    const ort = await M.loadRuntime();
    const sess = await M.session(m);
    const W = canvas.width, H = canvas.height, S = 512, np = S * S;
    const full = flatWhite(canvas).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const L = new Float32Array(W * H);
    for (let p = 0, i = 0; p < L.length; p++, i += 4) L[p] = rgbToLab(full[i] / 255, full[i + 1] / 255, full[i + 2] / 255)[0];
    const small = scaleCanvas(flatWhite(canvas), S, S).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S, S).data;
    const inp = new Float32Array(3 * np);
    for (let p = 0, i = 0; p < np; p++, i += 4) { const l = rgbToLab(small[i] / 255, small[i + 1] / 255, small[i + 2] / 255)[0]; const g = labToRgb(l, 0, 0); inp[p] = g[0] / 255; inp[np + p] = g[1] / 255; inp[2 * np + p] = g[2] / 255; }
    const feeds = {}; feeds[sess.inputNames[0]] = toTensor(ort, inp, [1, 3, S, S]);
    if (prog) prog(0.3, t('working'));
    await tick();
    const res = await sess.run(feeds);
    const ab = res[sess.outputNames[0]].data;
    if (ctl && ctl.cancelled) return null;
    const out = U.makeCanvas(W, H), og = out.getContext('2d'), oi = og.createImageData(W, H);
    const src = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    for (let y = 0; y < H; y++) {
      const fy = Math.min(S - 1, Math.max(0, (y + 0.5) * S / H - 0.5)), y0 = fy | 0, y1 = Math.min(S - 1, y0 + 1), ay = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(S - 1, Math.max(0, (x + 0.5) * S / W - 0.5)), x0 = fx | 0, x1 = Math.min(S - 1, x0 + 1), ax = fx - x0;
        const bl = (c) => { const o = c * np; return (ab[o + y0 * S + x0] * (1 - ax) + ab[o + y0 * S + x1] * ax) * (1 - ay) + (ab[o + y1 * S + x0] * (1 - ax) + ab[o + y1 * S + x1] * ax) * ay; };
        const p = y * W + x, rgb = labToRgb(L[p], bl(0) * intensity, bl(1) * intensity), i = p * 4;
        oi.data[i] = rgb[0]; oi.data[i + 1] = rgb[1]; oi.data[i + 2] = rgb[2]; oi.data[i + 3] = src[i + 3];
      }
      if (y % 64 === 0) { if (prog) prog(0.3 + 0.7 * y / H); await tick(); if (ctl && ctl.cancelled) return null; }
    }
    og.putImageData(oi, 0, 0);
    return out;
  };


  // ---------- smart select (MobileSAM): click on an object -> its mask ----------
  const SAM_MEAN = [123.675, 116.28, 103.53], SAM_STD = [58.395, 57.12, 57.375];
  const samCache = { key: null, emb: null, mode: null };
  // points: [{x,y,label}] (label 1 = inside). key identifies the image version so the encoder runs once per image.
  M.samSelect = async (canvas, key, points, prog, ctl, opts) => {
    const enc = M.byId('sam'), dec = M.byId('sam_dec');
    if (!(await M.ensure('sam'))) return null;
    const ort = await M.loadRuntime();
    const W = canvas.width, H = canvas.height, sc = 1024 / Math.max(W, H);
    if (samCache.key !== key || !samCache.emb) {
      const es = await M.session(enc);
      const nw = Math.max(1, Math.round(W * sc)), nh = Math.max(1, Math.round(H * sc));
      const px = scaleCanvas(flatWhite(canvas), nw, nh).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, nw, nh).data;
      if (prog) prog(0.2, t('sam_analyzing'));
      await tick();
      const nn = 1024 * 1024, inp = new Float32Array(3 * nn); // zero = padding after normalisation
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const i = (y * nw + x) * 4, p = y * 1024 + x; for (let c = 0; c < 3; c++) inp[c * nn + p] = (px[i + c] - SAM_MEAN[c]) / SAM_STD[c]; }
      let res;
      const feeds = {}; feeds[es.inputNames[0]] = toTensor(ort, inp, [1, 3, 1024, 1024]);
      try { res = await es.run(feeds); }
      catch (e) { // some exports do normalisation + padding inside the model and take the resized image as raw H x W x 3 pixels (0..255)
        const raw = scaleCanvas(flatWhite(canvas), nw, nh).getContext('2d').getImageData(0, 0, nw, nh).data, f = new Float32Array(nw * nh * 3);
        for (let p = 0, i = 0, j = 0; p < nw * nh; p++, i += 4) { f[j++] = raw[i]; f[j++] = raw[i + 1]; f[j++] = raw[i + 2]; }
        const f2 = {}; f2[es.inputNames[0]] = toTensor(ort, f, [nh, nw, 3]);
        res = await es.run(f2);
      }
      samCache.emb = res[es.outputNames[0]]; samCache.key = key;
    }
    if (ctl && ctl.cancelled) return null;
    const ds = await M.session(dec);
    const n = points.length + 1, pc = new Float32Array(n * 2), pl = new Float32Array(n);
    points.forEach((p, i) => { pc[i * 2] = p.x * sc; pc[i * 2 + 1] = p.y * sc; pl[i] = p.label; });
    pc[(n - 1) * 2] = 0; pc[(n - 1) * 2 + 1] = 0; pl[n - 1] = -1;
    const feeds = {};
    ds.inputNames.forEach((nm) => {
      if (/embed/i.test(nm)) feeds[nm] = samCache.emb;
      else if (/coord/i.test(nm)) feeds[nm] = toTensor(ort, pc, [1, n, 2]);
      else if (/label/i.test(nm)) feeds[nm] = toTensor(ort, pl, [1, n]);
      else if (/has_mask/i.test(nm)) feeds[nm] = toTensor(ort, new Float32Array([0]), [1]);
      else if (/mask/i.test(nm)) feeds[nm] = toTensor(ort, new Float32Array(256 * 256), [1, 1, 256, 256]);
      else if (/size/i.test(nm)) feeds[nm] = toTensor(ort, new Float32Array([H, W]), [2]);
    });
    const res = await ds.run(feeds);
    const mname = ds.outputNames.find((nm) => /^masks?$/i.test(nm)) || ds.outputNames[0], iname = ds.outputNames.find((nm) => /iou/i.test(nm));
    const mt = res[mname], dims = mt.dims, mh = dims[dims.length - 2], mw = dims[dims.length - 1], k = dims.length >= 4 ? dims[1] : 1;
    let best = 0;
    if (iname && k > 1) { const iou = res[iname].data; for (let i = 1; i < k; i++) if (iou[i] > iou[best]) best = i; }
    const md = mt.data;
    const build = (idx) => {
      const off = idx * mh * mw, o = new Uint8ClampedArray(W * H);
      for (let y = 0; y < H; y++) { const sy = Math.min(mh - 1, Math.floor((y + 0.5) * mh / H)); for (let x = 0; x < W; x++) { const sx = Math.min(mw - 1, Math.floor((x + 0.5) * mw / W)); o[y * W + x] = md[off + sy * mw + sx] > 0 ? 255 : 0; } }
      return o;
    };
    // a single click is ambiguous (part / object / whole): expose the candidate masks sorted small -> large so the user can pick the level
    const single = points.length === 1 && points[0].label === 1;
    if (single && k > 1) {
      const idxs = []; for (let i = (k >= 4 ? 1 : 0); i < k; i++) idxs.push(i);
      const area = (i) => { let n = 0; const off = i * mh * mw; for (let p = 0; p < mh * mw; p++) if (md[off + p] > 0) n++; return n; };
      const sorted = idxs.map((i) => ({ i, a: area(i) })).filter((v) => v.a > 0).sort((p, q) => p.a - q.a).map((v) => v.i);
      if (sorted.length) {
        const pick = [sorted[0], sorted[Math.floor((sorted.length - 1) / 2)], sorted[sorted.length - 1]];
        const lvl = Math.max(0, Math.min(2, (opts && opts.level != null) ? opts.level : 1));
        const cache = {}, get = (i) => cache[i] || (cache[i] = build(i));
        const out = get(pick[lvl]);
        out.levels = pick.map(get);
        return out;
      }
    }
    return build(best);
  };

  // ---------- precise OCR (PaddleOCR Arabic, runs offline) ----------
  const bytesToText = (b) => new TextDecoder('utf-8').decode(b);
  const isRtlChar = (c) => !/[a-zA-Z0-9 :*./%+-]/.test(c);
  const predReverse = (str) => { // as PaddleOCR does for Arabic: reverse the visual order, keep latin/digit runs intact
    const items = []; let cur = '';
    for (const c of str) { if (isRtlChar(c)) { if (cur) { items.push(cur); cur = ''; } items.push(c); } else cur += c; }
    if (cur) items.push(cur);
    return items.reverse().join('');
  };
  async function ocrDetect(sess, ort, canvas) {
    const W = canvas.width, H = canvas.height, lim = 1280;
    let r = Math.min(1, lim / Math.max(W, H));
    let nw = Math.max(32, Math.round(W * r / 32) * 32), nh = Math.max(32, Math.round(H * r / 32) * 32);
    const px = scaleCanvas(flatWhite(canvas), nw, nh).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, nw, nh).data;
    const np = nw * nh, inp = new Float32Array(3 * np), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    for (let p = 0, i = 0; p < np; p++, i += 4) { inp[p] = (px[i + 2] / 255 - mean[0]) / std[0]; inp[np + p] = (px[i + 1] / 255 - mean[1]) / std[1]; inp[2 * np + p] = (px[i] / 255 - mean[2]) / std[2]; } // BGR order like PaddleOCR
    const feeds = {}; feeds[sess.inputNames[0]] = toTensor(ort, inp, [1, 3, nh, nw]);
    const res = await sess.run(feeds), prob = res[sess.outputNames[0]].data;
    const lab = new Int32Array(np), boxes = [];
    let id = 0;
    for (let s0 = 0; s0 < np; s0++) {
      if (prob[s0] <= 0.3 || lab[s0]) continue;
      id++; const stack = [s0]; lab[s0] = id;
      let x0 = nw, y0 = nh, x1 = 0, y1 = 0, cnt = 0, sum = 0;
      while (stack.length) {
        const p = stack.pop(), x = p % nw, y = (p / nw) | 0;
        cnt++; sum += prob[p]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && prob[p - 1] > 0.3 && !lab[p - 1]) { lab[p - 1] = id; stack.push(p - 1); }
        if (x < nw - 1 && prob[p + 1] > 0.3 && !lab[p + 1]) { lab[p + 1] = id; stack.push(p + 1); }
        if (y > 0 && prob[p - nw] > 0.3 && !lab[p - nw]) { lab[p - nw] = id; stack.push(p - nw); }
        if (y < nh - 1 && prob[p + nw] > 0.3 && !lab[p + nw]) { lab[p + nw] = id; stack.push(p + nw); }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (cnt < 12 || Math.min(bw, bh) < 3 || sum / cnt < 0.5) continue;
      const un = (bw * bh * 1.5) / (2 * (bw + bh));
      const fx = W / nw, fy = H / nh;
      const bx0 = Math.max(0, (x0 - un) * fx), by0 = Math.max(0, (y0 - un) * fy), bx1 = Math.min(W, (x1 + 1 + un) * fx), by1 = Math.min(H, (y1 + 1 + un) * fy);
      boxes.push({ x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 });
    }
    return boxes;
  }
  // returns { text, lines: [[{t,x,y,w,h}]] } in canvas coordinates, or null
  M.ocrPrecise = async (canvas, prog, ctl) => {
    const m = M.byId('ocr_ar');
    if (!(await M.ensure('ocr_ar'))) return null;
    const ort = await M.loadRuntime();
    const det = await M.session(M.byId('ocr_det')), rec = await M.session(m);
    const dict = bytesToText(await PV.api.readBytes(await pathOf(M.byId('ocr_dict')))).split('\n').map((x) => x.replace(/\r$/, '')).filter((x, i, a) => x !== '' || i < a.length - 1);
    if (prog) prog(0.05, t('ocr_detecting'));
    await tick();
    const boxes = await ocrDetect(det, ort, canvas);
    if (!boxes.length) return { text: '', lines: [] };
    // group boxes into rows, top to bottom
    boxes.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    const rows = [];
    boxes.forEach((b) => { const r = rows.find((row) => { const c = b.y + b.h / 2; return c > row.y0 && c < row.y1; }); if (r) { r.items.push(b); r.y0 = Math.min(r.y0, b.y); r.y1 = Math.max(r.y1, b.y + b.h); } else rows.push({ y0: b.y, y1: b.y + b.h, items: [b] }); });
    rows.sort((a, b) => a.y0 - b.y0);
    const src = flatWhite(canvas);
    const lines = [], texts = [];
    let done = 0; const total = boxes.length;
    let recH = 48;
    for (const row of rows) {
      const arabicVotes = { ar: 0, other: 0 }, rowWords = [];
      row.items.sort((a, b) => a.x - b.x);
      const rowRes = [];
      for (const b of row.items) {
        if (ctl && ctl.cancelled) return null;
        const bw = Math.max(1, Math.round(b.w)), bh = Math.max(1, Math.round(b.h));
        const crop = cropCanvas(src, Math.round(b.x), Math.round(b.y), Math.min(bw, src.width - Math.round(b.x)), Math.min(bh, src.height - Math.round(b.y)));
        let out = null;
        for (let attempt = 0; attempt < 2 && !out; attempt++) {
          const w2 = Math.max(16, Math.min(2000, Math.round(recH * crop.width / crop.height)));
          const px = scaleCanvas(crop, w2, recH).getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w2, recH).data, np = w2 * recH, inp = new Float32Array(3 * np);
          for (let p = 0, i = 0; p < np; p++, i += 4) { inp[p] = (px[i + 2] / 255 - 0.5) / 0.5; inp[np + p] = (px[i + 1] / 255 - 0.5) / 0.5; inp[2 * np + p] = (px[i] / 255 - 0.5) / 0.5; }
          const feeds = {}; feeds[rec.inputNames[0]] = toTensor(ort, inp, [1, 3, recH, w2]);
          try { out = await rec.run(feeds); } catch (e) { if (attempt === 0) recH = recH === 48 ? 32 : 48; else throw e; }
        }
        const o = out[rec.outputNames[0]], dd = o.dims, T_ = dd[dd.length - 2], C = dd[dd.length - 1], data = o.data;
        const chars = [''].concat(dict); if (C === chars.length + 1) chars.push(' ');
        const emitted = []; let prev = 0;
        for (let ti = 0; ti < T_; ti++) {
          let bi = 0, bv = -Infinity; for (let c = 0; c < C; c++) { const v = data[ti * C + c]; if (v > bv) { bv = v; bi = c; } }
          if (bi !== 0 && bi !== prev && chars[bi] !== undefined) emitted.push({ ch: chars[bi], t0: ti, t1: ti }); else if (bi !== 0 && bi === prev && emitted.length) emitted[emitted.length - 1].t1 = ti;
          prev = bi;
        }
        // split into words at spaces, with x ranges from the time steps
        let cur = null; const words = [];
        emitted.forEach((e) => { if (e.ch === ' ') { if (cur) { words.push(cur); cur = null; } } else { if (!cur) cur = { chars: '', t0: e.t0, t1: e.t1 }; cur.chars += e.ch; cur.t1 = e.t1; } });
        if (cur) words.push(cur);
        words.forEach((w) => { for (const c of w.chars) { if (/[\u0600-\u06FF]/.test(c)) arabicVotes.ar++; else if (/[a-zA-Z]/.test(c)) arabicVotes.other++; }
          rowRes.push({ chars: w.chars, x: b.x + (w.t0 / T_) * b.w, w: Math.max(2, ((w.t1 - w.t0 + 1) / T_) * b.w), y: b.y, h: b.h }); });
        done++; if (prog) prog(0.1 + 0.9 * done / total, t('ocr_reading_n', done, total));
        await tick();
      }
      const rtl = arabicVotes.ar >= arabicVotes.other;
      rowRes.sort((a, b) => a.x - b.x);
      const ordered = (rtl ? rowRes.reverse() : rowRes).map((w) => ({ t: rtl ? predReverse(w.chars) : w.chars, x: w.x, y: w.y, w: w.w, h: w.h }));
      if (ordered.length) { lines.push(ordered); texts.push(ordered.map((w) => w.t).join(' ')); }
    }
    return { text: texts.join('\n'), lines };
  };

  // ---------- open folder / backup / restore ----------
  M.openFolder = async () => {
    try { const dir = await M.dir(); await PV.api.createDir(dir).catch(() => {}); await PV.api.openFolder(dir); } catch (e) { PV.ui.message(String(e.message || e)); }
  };
  M.backup = async () => {
    try {
      const dest = await PV.api.pickFolder();
      if (!dest) return;
      const dir = await M.dir();
      const n = await PV.api.copyContents(dir, U.join(dest, 'IMGGlass-models-backup'));
      PV.ui.message(t('models_backup_done', n, U.join(dest, 'IMGGlass-models-backup')));
    } catch (e) { PV.ui.message(String(e.message || e)); }
  };
  M.restore = async () => {
    try {
      const src = await PV.api.pickFolder();
      if (!src) return;
      if (!(await PV.ui.confirm(t('models_restore_confirm'), t('models_restore'), t('cancel')))) return;
      const dir = await M.dir();
      const n = await PV.api.copyContents(src, dir);
      M.REG.forEach((x) => M.release(x.id));
      PV.ui.message(t('models_restore_done', n));
      return true;
    } catch (e) { PV.ui.message(String(e.message || e)); }
  };

  // ---------- settings section ----------
  M.settingsSection = () => {
    const list = h('div', { class: 'modellist' });
    const render = async () => {
      list.textContent = '';
      const st = await M.status();
      M.REG.filter((m) => !m.hidden).forEach((m) => {
        const has = st[m.id];
        list.appendChild(h('div', { class: 'modelrow' },
          h('div', { class: 'minfo' }, h('div', { class: 'mname' }, t(m.name) + ' — ' + m.mb + ' MB'), h('div', { class: 'hint' }, t(m.desc)),
            h('div', { class: 'mstate ' + (has ? 'on' : '') }, has ? t('model_installed') : t('model_not_installed'))),
          has
            ? PV.ui.btn({ icon: 'trash', label: t('delete'), onClick: async () => { try { await M.remove(m); M.release(m.id); } catch (e) { PV.ui.message(String(e.message || e)); } render(); } })
            : h('div', { class: 'btnrow' },
              PV.ui.btn({ icon: 'download', label: t('model_download'), cls: 'primary', onClick: async () => { await M.downloadModel(m); render(); } }),
              PV.ui.btn({ icon: 'folder', label: t('model_import'), title: t('model_import_hint'), onClick: async () => { await M.importFile(m); render(); } }))));
      });
    };
    if (PV.api.inTauri) render(); else list.appendChild(h('div', { class: 'hint' }, t('windows_only')));
    const tools = PV.api.inTauri ? h('div', { class: 'btnrow' },
      PV.ui.btn({ icon: 'folder', label: t('models_open_folder'), onClick: () => M.openFolder() }),
      PV.ui.btn({ icon: 'download', label: t('models_backup'), onClick: () => M.backup() }),
      PV.ui.btn({ icon: 'upload', label: t('models_restore'), onClick: async () => { if (await M.restore()) render(); } })) : null;
    return h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('set_ai_models')), h('div', { class: 'hint' }, t('models_hint')), tools, list);
  };
})();
