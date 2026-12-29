// Tool: Smart tools (remove / replace background, read text, fix documents, compare images)
(function () {
  const U = PV.util;
  const px = PV.px;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const T = PV.tools;
  const ui = () => PV.ui;
  const doc = () => PV.state.cur;

  const ai = {
    tab: 'bg', engine: 'classic', tol: 28, feather: 1.2, useSel: false, brush: 'none', bsize: 30,
    bgKey: '#ffffff', bgEdge: true, bgMode: 'color', bgColor: '#ffffff', bg2: '#bcd7ff', bgAngle: 90, bgImage: null,
    lang: 'auto', ocrEngine: 'windows', ocrText: '', quad: null, quadDoc: null, drag: -1, docMode: 'color', docStrength: 60, docShadow: false, docSmart: false, words: null, wordsDoc: null, restore: null, preview: null,
    cmpPicked: [], cmp: { on: false, pos: 0.5, before: null, doc: null }, fix: null, rs: null, faceEngine: 'gfpgan', faceFid: 70, fixBrush: 'paint', fixSize: 30, fixSens: 50, fixDenoise: 50, fixFade: 60, colorStrength: 100, repl: null,
  };

  const busy = async (msg, fn) => {
    const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' }, h('div', { class: 'mbody center' }, msg || t('working'))));
    document.body.appendChild(overlay);
    await new Promise((r) => setTimeout(r, 40));
    try { return await fn(); } finally { overlay.remove(); }
  };

  // ---------- background ----------
  // alpha for a canvas using the chosen engine (classic = colour based, others = local AI model)
  const localEngine = () => ai.engine === 'classic' || ai.engine === 'color';
  const localAlpha = (c, feather) => (ai.engine === 'color' ? PV.seg.removeColor(c, ai.bgKey, ai.tol, feather, ai.bgEdge) : PV.seg.removeBackground(c, ai.tol, feather));
  async function bgAlphaFor(c, d, useSelection) {
    if (useSelection && ai.useSel && d.mask) { const m = U.makeCanvas(c.width, c.height); m.getContext('2d').drawImage(d.mask, 0, 0, c.width, c.height); return px.maskFromCanvas(m); }
    if (localEngine()) return localAlpha(c, ai.feather * (c.width / d.w) + 0.4);
    return PV.models.bgAlpha(c, ai.engine === 'smart_high' ? 'bg_high' : 'bg_fast');
  }
  async function previewRemoval() {
    const d = doc();
    if (!d) return;
    const { c } = PV.seg.downscale(d.composite(), 900);
    let alpha;
    if (localEngine()) alpha = await bgAlphaFor(c, d, true);
    else { await busy(t('working'), async () => { alpha = await bgAlphaFor(c, d, true).catch((e) => { PV.ui.message(String(e.message || e)); return null; }); }); }
    if (!alpha) return;
    const out = PV.seg.applyAlpha(c, alpha);
    ai.preview = { doc: d, canvas: out };
    PV.viewer.preview = ai.preview;
    PV.viewer.requestRender();
  }
  const previewLater = U.debounce(() => { if (localEngine()) previewRemoval(); }, 250);

  function endPreview() { if (PV.viewer.preview === ai.preview) PV.viewer.preview = null; ai.preview = null; PV.viewer.requestRender(); }

  async function removeBackground(d) {
    await busy(t('working'), async () => {
      d.flatten();
      ai.restore = U.copyCanvas(d.base);
      let alpha;
      if (ai.useSel && d.mask) alpha = d.maskArray();
      else if (localEngine()) alpha = localAlpha(d.base, ai.feather);
      else alpha = await PV.models.bgAlpha(d.base, ai.engine === 'smart_high' ? 'bg_high' : 'bg_fast').catch((e) => { PV.ui.message(String(e.message || e)); return null; });
      if (!alpha) return;
      d.setBase(PV.seg.applyAlpha(d.base, alpha), 'remove background');
    });
    endPreview();
    T.renderPanel();
    PV.ui.toast(t('bg_removed_note'), 4500);
  }

  async function replaceBackground(d) {
    await busy(t('working'), async () => {
      d.flatten();
      let subject = d.base;
      if (!U.canvasHasAlpha(subject)) {
        const alpha = ai.useSel && d.mask ? d.maskArray() : localEngine() ? localAlpha(subject, ai.feather)
          : await PV.models.bgAlpha(subject, ai.engine === 'smart_high' ? 'bg_high' : 'bg_fast').catch((e) => { PV.ui.message(String(e.message || e)); return null; });
        if (!alpha) return;
        subject = PV.seg.applyAlpha(subject, alpha);
      }
      const out = U.makeCanvas(d.w, d.h);
      const g = out.getContext('2d');
      if (ai.bgMode === 'color') { g.fillStyle = ai.bgColor; g.fillRect(0, 0, d.w, d.h); }
      else if (ai.bgMode === 'gradient') {
        const a = U.rad(ai.bgAngle), cx = d.w / 2, cy = d.h / 2, len = (Math.abs(d.w * Math.cos(a)) + Math.abs(d.h * Math.sin(a))) / 2;
        const gr = g.createLinearGradient(cx - Math.cos(a) * len, cy - Math.sin(a) * len, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        gr.addColorStop(0, ai.bgColor); gr.addColorStop(1, ai.bg2);
        g.fillStyle = gr; g.fillRect(0, 0, d.w, d.h);
      } else if (ai.bgMode === 'image' && ai.bgImage) {
        const k = Math.max(d.w / ai.bgImage.width, d.h / ai.bgImage.height);
        g.drawImage(ai.bgImage, (d.w - ai.bgImage.width * k) / 2, (d.h - ai.bgImage.height * k) / 2, ai.bgImage.width * k, ai.bgImage.height * k);
      }
      g.drawImage(subject, 0, 0);
      ai.repl = { doc: d, before: d.history[d.hi] };
      d.setBase(out, 'replace background');
    });
    T.renderPanel();
  }


  // ---------- colourise ----------
  function colorPanel(body, d) {
    body.appendChild(ui().section(t('ai_colorize'),
      h('div', { class: 'hint' }, t('colorize_hint')),
      ui().slider({ label: t('colorize_strength'), min: 40, max: 150, value: ai.colorStrength, unit: '%', onInput: (v) => { ai.colorStrength = v; } }).el,
      h('div', { class: 'applyrow' },
        ui().btn({ label: t('colorize_do'), icon: 'ai', cls: 'primary', onClick: () => runColorize(d) }),
        T.restoreBtn())));
  }
  async function runColorize(d) {
    d.flatten();
    const out = await PV.models.work(t('ai_colorize'), (prog, ctl) => PV.models.colorize(d.base, ai.colorStrength / 100, prog, ctl));
    if (!out) return;
    d.setBase(out, 'colorize');
    T.renderPanel();
  }

  // ---------- restore damaged photos ----------
  const fixMask = (d) => {
    if (!ai.fix || ai.fix.doc !== d || ai.fix.c.width !== d.w || ai.fix.c.height !== d.h) ai.fix = { doc: d, c: U.makeCanvas(d.w, d.h) };
    return ai.fix.c;
  };
  const fixAlpha = (d) => { const c = fixMask(d), data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height); for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3] > 40 ? 255 : 0; return a; };
  const fixDab = (d, a, b) => {
    const g = fixMask(d).getContext('2d');
    g.save(); g.lineCap = g.lineJoin = 'round'; g.lineWidth = ai.fixSize; g.strokeStyle = g.fillStyle = '#ff3030';
    if (ai.fixBrush === 'erase') g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.beginPath(); g.arc(b.x, b.y, ai.fixSize / 2, 0, Math.PI * 2); g.fill(); g.restore();
    PV.viewer.requestRender();
  };
  async function fixRun(d, kind) {
    const mask = fixAlpha(d);
    if (!mask.some((v) => v)) { PV.ui.toast(t('fix_paint_first')); return; }
    d.flatten();
    const ok = await PV.models.work(t(kind === 'face' ? 'fix_face' : 'fix_fill'), (prog, ctl) => (kind === 'face' ? PV.models.restoreFace(d.base, mask, prog, ctl) : PV.models.inpaint(d.base, mask, prog, ctl)));
    if (!ok) return;
    d.commit(kind === 'face' ? 'AI face' : 'AI repair');
    fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h);
    PV.viewer.requestRender(); T.renderPanel();
  }
  function fixPanel(body, d) {
    fixMask(d);
    body.appendChild(ui().check({ label: t('before_after'), value: ai.cmp.on, onChange: (v) => { ai.cmp.on = v; PV.viewer.requestRender(); } }).el);
    if (ai.rs && ai.rs.doc !== d) ai.rs = null;
    if (ai.rs) { if (ai.rs.phase === 'review') rsReviewPanel(body, d); else rsResultPanel(body, d); return; }
    body.appendChild(ui().section(t('crest_title'),
      h('div', { class: 'hint' }, t('crest_hint')),
      h('div', { class: 'applyrow' }, ui().btn({ label: t('crest_btn'), icon: 'ai', cls: 'primary', onClick: () => comprehensiveRestore(d) }))));
    body.appendChild(ui().section(t('fix_damage'),
      h('div', { class: 'hint' }, t('fix_hint')),
      ui().seg({ value: ai.fixBrush, onChange: (v) => { ai.fixBrush = v; }, items: [{ v: 'paint', icon: 'brush', label: t('fix_paint') }, { v: 'erase', icon: 'trash', label: t('erase') }] }).el,
      ui().slider({ label: t('brush_size'), min: 3, max: 200, value: ai.fixSize, onInput: (v) => { ai.fixSize = v; } }).el,
      ui().slider({ label: t('fix_sensitivity'), min: 0, max: 100, value: ai.fixSens, onInput: (v) => { ai.fixSens = v; } }).el,
      h('div', { class: 'btnrow' },
        ui().btn({ label: t('fix_detect_s'), title: t('fix_detect'), icon: 'eyedrop', cls: 'compact tight', onClick: () => {
          const c = fixMask(d), src = d.composite(), g = src.getContext('2d'), img = g.getImageData(0, 0, d.w, d.h), m = px.scratchMask(img, ai.fixSens);
          const mg = c.getContext('2d'), mi = mg.getImageData(0, 0, d.w, d.h);
          for (let p = 0; p < m.length; p++) if (m[p]) { mi.data[p * 4] = 255; mi.data[p * 4 + 1] = 48; mi.data[p * 4 + 2] = 48; mi.data[p * 4 + 3] = 255; }
          mg.putImageData(mi, 0, 0); PV.viewer.requestRender();
        } }),
        ui().btn({ label: t('fix_clear'), icon: 'trash', cls: 'compact tight', onClick: () => { fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h); PV.viewer.requestRender(); } })),
      h('div', { class: 'applyrow' },
        ui().btn({ label: t('fix_fill'), icon: 'ai', cls: 'primary', onClick: () => fixRun(d, 'fill') }),
        ui().btn({ label: t('fix_face'), icon: 'ai', onClick: () => fixRun(d, 'face') }))));
    body.appendChild(ui().section(t('fix_noise'),
      ui().slider({ label: t('strength'), min: 0, max: 100, value: ai.fixDenoise, onInput: (v) => { ai.fixDenoise = v; } }).el,
      h('div', { class: 'applyrow' }, ui().btn({ label: t('fix_denoise_do'), icon: 'check', onClick: () => classicFix(d, 'denoise') }))));
    body.appendChild(ui().section(t('fix_fade'),
      ui().slider({ label: t('strength'), min: 0, max: 100, value: ai.fixFade, onInput: (v) => { ai.fixFade = v; } }).el,
      h('div', { class: 'applyrow' }, ui().btn({ label: t('fix_fade_do'), icon: 'check', onClick: () => classicFix(d, 'fade') }))));
    body.appendChild(h('div', { class: 'applyrow' }, T.restoreBtn()));
  }
  // ======== comprehensive restore wizard: analyse -> review damaged areas -> staged restore (layers with strength) -> apply ========
  let rsKey = 0;
  const copyC = (c) => { const n = U.makeCanvas(c.width, c.height); n.getContext('2d').drawImage(c, 0, 0); return n; };
  const fxOn = (c, fn) => { const g = c.getContext('2d'), img = g.getImageData(0, 0, c.width, c.height); fn(img); g.putImageData(img, 0, 0); };
  const tick20 = () => new Promise((r) => setTimeout(r, 20));
  async function detectFaceBoxes(d) {
    try { if ('FaceDetector' in window) { const fd = new window.FaceDetector({ maxDetectedFaces: 6 }); return (await fd.detect(d.base)).map((f) => f.boundingBox); } } catch (e) { /* not available */ }
    return [];
  }
  function rsSetFace(d, arr) {
    const rs = ai.rs;
    if (!arr || !arr.some((v) => v)) { rs.faceC = null; return; }
    const c = U.makeCanvas(d.w, d.h), g = c.getContext('2d'), im = g.createImageData(d.w, d.h);
    for (let p = 0; p < arr.length; p++) if (arr[p]) { im.data[p * 4] = 40; im.data[p * 4 + 1] = 140; im.data[p * 4 + 2] = 255; im.data[p * 4 + 3] = 255; }
    g.putImageData(im, 0, 0); rs.faceC = c;
  }
  // the marked face area lives in a canvas (blue) so it can be edited with a brush; this reads it back as a 0/1 array
  function rsFaceArr(d) {
    const rs = ai.rs; if (!rs || !rs.faceC) return null;
    const data = rs.faceC.getContext('2d').getImageData(0, 0, d.w, d.h).data, a = new Uint8Array(d.w * d.h); let any = false;
    for (let p = 0; p < a.length; p++) if (data[p * 4 + 3] > 40) { a[p] = 1; any = true; }
    return any ? a : null;
  }
  function rsFaceDab(d, a, b) {
    const rs = ai.rs; if (!rs.faceC) rs.faceC = U.makeCanvas(d.w, d.h);
    const g = rs.faceC.getContext('2d');
    g.save(); g.lineCap = g.lineJoin = 'round'; g.lineWidth = ai.fixSize; g.strokeStyle = g.fillStyle = '#288cff';
    if (rs.mode === 'faceerase') g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.beginPath(); g.arc(b.x, b.y, ai.fixSize / 2, 0, Math.PI * 2); g.fill(); g.restore();
    PV.viewer.requestRender();
  }
  function rsFaceFromBoxes(d, boxes) {
    const c = U.makeCanvas(d.w, d.h), g = c.getContext('2d'); g.fillStyle = '#fff';
    boxes.forEach((b) => { g.beginPath(); g.ellipse(b.x + b.width / 2, b.y + b.height / 2, b.width * 0.58, b.height * 0.62, 0, 0, Math.PI * 2); g.fill(); });
    const data = g.getImageData(0, 0, d.w, d.h).data, a = new Uint8Array(d.w * d.h);
    for (let p = 0; p < a.length; p++) a[p] = data[p * 4 + 3] > 127 ? 1 : 0;
    return a;
  }
  async function comprehensiveRestore(d) {
    d.flatten();
    const scale = Math.min(1, 900 / Math.max(d.w, d.h)), sw = Math.max(8, Math.round(d.w * scale)), sh = Math.max(8, Math.round(d.h * scale));
    const sm = U.makeCanvas(sw, sh); sm.getContext('2d').drawImage(d.base, 0, 0, sw, sh);
    const rep = await busy(t('crest_analyzing'), async () => px.analyze(sm.getContext('2d').getImageData(0, 0, sw, sh)));
    const list = ['cracks', 'light', 'face'].concat(rep.issues.filter((k) => k !== 'tear' && k !== 'scratch'), ['color']);
    if (Math.min(d.w, d.h) < 700) list.push('small');
    const info = { cracks: '', light: '', face: '', color: '', noise: rep.noise.toFixed(1), fade: Math.round(rep.range / 2.55) + '%', cast: Math.round(rep.cast * 100) + '%', blur: Math.round(rep.lapVar), small: d.w + '×' + d.h };
    const checks = {};
    const body = h('div', { class: 'crest' }, h('div', { class: 'hint' }, t('crest_found')),
      list.map((k) => { const v = k !== 'small' && k !== 'color'; checks[k] = { v }; return ui().check({ label: t('crest_' + k) + (info[k] ? '  (' + info[k] + ')' : ''), value: v, onChange: (x) => { checks[k].v = x; } }).el; }),
      h('div', { class: 'hint' }, t('crest_models_note')));
    const go = await PV.ui.modal({ title: t('crest_title'), body, buttons: [{ v: true, l: t('crest_do'), primary: true }, { v: false, l: t('cancel') }] });
    if (!go) return;
    const on = {}; list.forEach((k) => { on[k] = checks[k].v; });
    const rs = { doc: d, phase: 'review', key: ++rsKey, mode: 'paint', on, rep, faceC: null, faceDrag: null, stages: [], orig: null };
    ai.rs = rs; ai.tab = 'fix'; ai.cmp.on = false;
    fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h);
    if (!on.cracks && !on.face) { await rsRun(d); return; }
    if (on.face) await busy(t('crest_analyzing'), async () => { const boxes = await detectFaceBoxes(d); if (boxes.length) rsSetFace(d, rsFaceFromBoxes(d, boxes)); });
    const marked = on.cracks ? await rsDetect(d) : 0;
    PV.viewer.requestRender(); T.renderPanel();
    if (on.cracks && !marked) PV.ui.toast(t('rs_nocracks'), 5000);
  }
  // (re)detect cracks and paint them in red; faces already marked make the detectors stricter inside the face
  async function rsDetect(d) {
    let marked = 0;
    fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h);
    await busy(t('crest_analyzing'), async () => {
      const full = d.base.getContext('2d').getImageData(0, 0, d.w, d.h);
      const fa0 = rsFaceArr(d), dark = px.darkTears(full), white = px.whiteCracks(full, 50, fa0), wide = px.wideCracks(full, 50, fa0);
      const c = fixMask(d), g = c.getContext('2d'), mi = g.getImageData(0, 0, d.w, d.h);
      for (let p = 0; p < dark.length; p++) if (dark[p] || white[p] || wide[p]) { mi.data[p * 4] = 255; mi.data[p * 4 + 1] = 48; mi.data[p * 4 + 2] = 48; mi.data[p * 4 + 3] = 255; marked++; }
      g.putImageData(mi, 0, 0);
    });
    PV.viewer.requestRender();
    return marked;
  }
  async function inpaintTiled(canvas, mask, prog, ctl) {
    const W = canvas.width, H = canvas.height;
    let tile = 320;
    if (Math.ceil(W / tile) * Math.ceil(H / tile) > 80) tile = Math.ceil(Math.sqrt((W * H) / 80));
    const jobs = [];
    for (let y0 = 0; y0 < H; y0 += tile) for (let x0 = 0; x0 < W; x0 += tile) {
      const x1 = Math.min(W, x0 + tile), y1 = Math.min(H, y0 + tile); let any = false;
      for (let y = y0; y < y1 && !any; y++) for (let x = x0; x < x1; x++) if (mask[y * W + x]) { any = true; break; }
      if (any) jobs.push([x0, y0, x1, y1]);
    }
    let ok = false;
    for (let i = 0; i < jobs.length; i++) {
      if (ctl && ctl.cancelled) return ok;
      const [x0, y0, x1, y1] = jobs[i], tm = new Uint8Array(W * H);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (mask[y * W + x]) tm[y * W + x] = 255;
      const r = await PV.models.inpaint(canvas, tm, (f) => prog((i + f) / jobs.length), ctl);
      if (r === false && !ok) return false;
      ok = ok || r;
    }
    return ok;
  }
  async function rsRun(d) {
    const rs = ai.rs, on = rs.on, rep = rs.rep;
    d.flatten();
    rs.orig = copyC(d.base);
    const maskA = fixAlpha(d), hasMask = maskA.some((v) => v);
    const stages = [], skipped = [];
    const res = await PV.models.work(t('rs_running'), async (prog, ctl) => {
      let cur = copyC(d.base);
      const push = (id, c) => { stages.push({ id, canvas: c, prev: cur, s: 100, on: true }); cur = c; };
      if (on.cracks && hasMask) {
        prog(0.02, t('rs_st_cracks')); await tick20();
        const c = copyC(cur);
        const ok = await inpaintTiled(c, maskA, (f) => prog(0.02 + f * 0.5, t('rs_st_cracks')), ctl);
        if (ctl.cancelled) return null;
        if (ok) push('cracks', c); else skipped.push('cracks');
      }
      if (on.noise || on.blur) {
        prog(0.55, t('rs_st_clean')); await tick20();
        const c = copyC(cur);
        fxOn(c, (img) => { if (on.noise) px.denoise(img, Math.max(25, Math.min(60, rep.noise * 4))); if (on.blur) px.sharpen(img, 35); });
        push('clean', c);
      }
      if (on.fade || on.cast) {
        prog(0.62, t('rs_st_tone')); await tick20();
        const c = copyC(cur);
        fxOn(c, (img) => { if (on.fade) px.restoreFade(img, Math.max(30, Math.min(70, (225 - rep.range) * 1.4))); if (on.cast) px.fixCast(img, Math.min(0.8, 0.4 + rep.cast)); });
        push('tone', c);
      }
      if (on.light) {
        prog(0.7, t('rs_st_light')); await tick20();
        const c = copyC(cur); fxOn(c, (img) => px.autoLight(img, 0.6)); push('light', c);
      }
      if (on.face) {
        const fa = rsFaceArr(d);
        if (!fa) skipped.push('face');
        else {
          prog(0.75, t('rs_st_face'));
          const c = copyC(cur), fm = new Uint8Array(fa.length); for (let p = 0; p < fm.length; p++) fm[p] = fa[p] ? 255 : 0;
          const fp = (f) => prog(0.75 + f * 0.1, t('rs_st_face'));
          let ok = false;
          try { ok = await PV.models.restoreFace(c, fm, fp, ctl, { engine: ai.faceEngine, fidelity: ai.faceFid / 100 }); }
          catch (e) { ok = false; }
          if (!ok && !ctl.cancelled && ai.faceEngine === 'codeformer') { PV.ui.toast(t('rs_cf_fallback'), 5000); ok = await PV.models.restoreFace(c, fm, fp, ctl, { engine: 'gfpgan' }); }
          if (ctl.cancelled) return null;
          if (ok) push('face', c); else skipped.push('face');
        }
      }
      if (on.color) {
        prog(0.88, t('rs_st_color'));
        const out = await PV.models.colorize(cur, ai.colorStrength / 100, (f) => prog(0.88 + f * 0.1, t('rs_st_color')), ctl);
        if (ctl.cancelled) return null;
        if (out) push('color', out); else skipped.push('color');
      }
      return true;
    });
    if (!res || !stages.length) { PV.ui.toast(t('rs_nothing')); ai.rs = null; fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h); T.renderPanel(); PV.viewer.requestRender(); return; }
    rs.phase = 'result'; rs.stages = stages; rs.skipped = skipped;
    fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h); rs.faceC = null;
    rsCompose(d); T.renderPanel();
  }
  // every stage is stored with its own input, so its effect is an independent delta (stage output - stage input);
  // the preview = original + sum of (strength x delta) of the enabled stages, which makes each switch/slider work on its own
  function rsCompose(d) {
    const rs = ai.rs; if (!rs || !rs.orig) return;
    const P = rs.orig.getContext('2d').getImageData(0, 0, d.w, d.h), pd = P.data, acc = new Float32Array(pd.length);
    for (let i = 0; i < pd.length; i++) acc[i] = pd[i];
    rs.stages.forEach((st) => {
      if (!st.on || st.s <= 0) return;
      const sd = st.canvas.getContext('2d').getImageData(0, 0, d.w, d.h).data, bd = (st.prev === rs.orig || !st.prev ? rs.orig : st.prev).getContext('2d').getImageData(0, 0, d.w, d.h).data, a = st.s / 100;
      for (let i = 0; i < acc.length; i += 4) { acc[i] += (sd[i] - bd[i]) * a; acc[i + 1] += (sd[i + 1] - bd[i + 1]) * a; acc[i + 2] += (sd[i + 2] - bd[i + 2]) * a; }
    });
    for (let i = 0; i < pd.length; i += 4) { pd[i] = acc[i]; pd[i + 1] = acc[i + 1]; pd[i + 2] = acc[i + 2]; }
    d.base.getContext('2d').putImageData(P, 0, 0);
    PV.viewer.requestRender();
  }
  let rsRaf = 0;
  const rsComposeSoon = (d) => { if (rsRaf) return; rsRaf = requestAnimationFrame(() => { rsRaf = 0; rsCompose(d); }); };
  function rsCancel(d, silent) {
    const rs = ai.rs; if (!rs) return;
    if (rs.phase === 'result' && rs.orig) { const g = d.base.getContext('2d'); g.clearRect(0, 0, d.w, d.h); g.drawImage(rs.orig, 0, 0); }
    ai.rs = null; fixMask(d).getContext('2d').clearRect(0, 0, d.w, d.h);
    PV.viewer.requestRender(); if (!silent) T.renderPanel();
  }
  async function rsApply(d) {
    const rs = ai.rs, wantUp = rs.on.small;
    ai.rs = null;
    d.commit('AI restore');
    if (wantUp) await PV.edit.resizeAI(d, d.w * 2, d.h * 2);
    PV.viewer.requestRender(); T.renderPanel();
  }
  async function rsSam(d, prompts) {
    const rs = ai.rs; if (!rs || rs.busy) return;
    rs.busy = true;
    try {
      const m = await PV.models.work(t('sam_analyzing'), (prog, ctl) => PV.models.samSelect(d.base, 'rs' + rs.key, prompts, prog, ctl, { level: 1 }));
      if (!m) return;
      if (rs.mode === 'face') { const a = new Uint8Array(d.w * d.h); for (let p = 0; p < a.length; p++) a[p] = m[p] ? 1 : 0; rsSetFace(d, a); PV.viewer.requestRender(); }
      else {
        const g = fixMask(d).getContext('2d'), mi = g.getImageData(0, 0, d.w, d.h), add = rs.mode === 'samadd';
        for (let p = 0; p < m.length; p++) if (m[p]) { mi.data[p * 4] = 255; mi.data[p * 4 + 1] = 48; mi.data[p * 4 + 2] = 48; mi.data[p * 4 + 3] = add ? 255 : 0; }
        g.putImageData(mi, 0, 0);
      }
      PV.viewer.requestRender(); T.renderPanel();
    } finally { rs.busy = false; }
  }
  function rsReviewPanel(body, d) {
    const rs = ai.rs;
    body.appendChild(ui().section(t('rs_review_title'),
      h('div', { class: 'hint' }, t('rs_review_hint')),
      ui().seg({ value: rs.mode, onChange: (v) => { rs.mode = v; T.renderPanel(); }, items: [{ v: 'paint', label: t('rs_mode_paint') }, { v: 'erase', label: t('erase') }, { v: 'samadd', label: t('rs_mode_samadd') }, { v: 'samdel', label: t('rs_mode_samdel') }] }).el,
      rs.on.face ? h('div', { class: 'hint' }, t('rs_face_modes')) : null,
      rs.on.face ? ui().seg({ value: rs.mode, onChange: (v) => { rs.mode = v; T.renderPanel(); }, items: [{ v: 'face', label: t('rs_mode_face') }, { v: 'facebrush', label: t('rs_mode_facebrush') }, { v: 'faceerase', label: t('rs_mode_faceerase') }] }).el : null,
      ui().slider({ label: t('brush_size'), min: 3, max: 200, value: ai.fixSize, onInput: (v) => { ai.fixSize = v; } }).el,
      rs.on.face ? h('div', { class: 'hint' }, rs.faceC ? t('rs_face_set') : t('rs_face_none')) : null,
      rs.on.face ? ui().seg({ value: ai.faceEngine, onChange: (v) => { ai.faceEngine = v; T.renderPanel(); }, items: [{ v: 'gfpgan', label: 'GFPGAN' }, { v: 'codeformer', label: 'CodeFormer' }] }).el : null,
      rs.on.face && ai.faceEngine === 'codeformer' ? ui().slider({ label: t('rs_face_fid'), min: 0, max: 100, value: ai.faceFid, unit: '%', onInput: (v) => { ai.faceFid = v; } }).el : null,
      rs.on.cracks ? h('div', { class: 'btnrow' }, ui().btn({ label: t('rs_redetect'), icon: 'eyedrop', onClick: async () => { const n = await rsDetect(d); if (!n) PV.ui.toast(t('rs_nocracks'), 4000); } })) : null,
      rs.faceC ? h('div', { class: 'btnrow' }, ui().btn({ label: t('rs_face_clear'), icon: 'trash', onClick: () => { rsSetFace(d, null); PV.viewer.requestRender(); T.renderPanel(); } })) : null,
      h('div', { class: 'applyrow' },
        ui().btn({ label: t('rs_continue'), icon: 'ai', cls: 'primary', onClick: () => rsRun(d) }),
        ui().btn({ label: t('cancel'), icon: 'close', onClick: () => rsCancel(d) }))));
  }
  function rsResultPanel(body, d) {
    const rs = ai.rs, names = { cracks: 'rs_st_cracks', clean: 'rs_st_clean', tone: 'rs_st_tone', light: 'rs_st_light', face: 'rs_st_face', color: 'rs_st_color' };
    const rows = rs.stages.map((st) => h('div', { class: 'rsstage' },
      ui().check({ label: t(names[st.id]), value: st.on, onChange: (v) => { st.on = v; rsComposeSoon(d); } }).el,
      ui().slider({ label: t('strength'), min: 0, max: 100, value: st.s, unit: '%', onInput: (v) => { st.s = v; rsComposeSoon(d); } }).el));
    const did = rs.stages.map((st) => t(names[st.id])).join(' · ');
    const skip = rs.skipped.map((k) => t(names[k])).join(' · ');
    body.appendChild(ui().section(t('rs_result_title'),
      h('div', { class: 'hint' }, t('rs_result_hint')),
      rows,
      h('div', { class: 'hint' }, h('b', null, t('rs_report') + ': '), t('rs_rep_done', did), skip ? ' — ' + t('rs_rep_skip', skip) : ''),
      h('div', { class: 'hint' }, t('rs_rep_limits')),
      h('div', { class: 'applyrow' },
        ui().btn({ label: t('rs_apply'), icon: 'check', cls: 'primary', onClick: () => rsApply(d) }),
        ui().btn({ label: t('cancel'), icon: 'close', onClick: () => rsCancel(d) }))));
  }

  async function classicFix(d, kind) {
    d.flatten();
    await busy(t('working'), async () => {
      await new Promise((r) => setTimeout(r, 30));
      const s = kind === 'denoise' ? ai.fixDenoise : ai.fixFade;
      d.applyPixels((img) => (kind === 'denoise' ? px.denoise(img, s) : px.restoreFade(img, s)));
      d.commit(kind);
    });
    PV.viewer.requestRender();
  }

  function cancelReplace(d) {
    const i = ai.repl && ai.repl.doc === d ? d.history.indexOf(ai.repl.before) : -1;
    if (i < 0 || i === d.hi) { PV.ui.toast(t('nothing_to_restore')); return; }
    d.restore(i); ai.repl = null; PV.viewer.fitToWindow(d); T.renderPanel();
  }

  function bgPanel(body, d) {
    const sec = h('div');
    sec.appendChild(ui().select({
      label: t('bg_engine'), value: ai.engine, onChange: (v) => { ai.engine = v; T.renderPanel(); },
      options: [{ v: 'classic', l: t('bg_engine_classic') }, { v: 'color', l: t('bg_engine_color') }, { v: 'smart_fast', l: t('bg_engine_fast') }, { v: 'smart_high', l: t('bg_engine_high') }],
    }).el);
    if (!localEngine()) sec.appendChild(h('div', { class: 'hint' }, t('bg_engine_hint')));
    if (ai.engine === 'color') {
      sec.appendChild(ui().color({ label: t('bg_key_color'), value: ai.bgKey, onInput: (v) => { ai.bgKey = v; previewLater(); } }).el);
      sec.appendChild(ui().check({ label: t('bg_edge_only'), value: ai.bgEdge, onChange: (v) => { ai.bgEdge = v; previewLater(); } }).el);
      sec.appendChild(h('div', { class: 'hint' }, t('bg_color_hint')));
    }
    if (localEngine()) sec.appendChild(ui().slider({ label: t('tolerance'), min: 3, max: 90, value: ai.tol, onInput: (v) => { ai.tol = v; previewLater(); } }).el);
    if (localEngine()) sec.appendChild(ui().slider({ label: t('edge_softness'), min: 0, max: 6, step: 0.1, value: ai.feather, onInput: (v) => { ai.feather = v; previewLater(); } }).el);
    if (d.mask) sec.appendChild(ui().check({ label: t('use_selection_subject'), value: ai.useSel, onChange: (v) => { ai.useSel = v; previewLater(); } }).el);
    sec.appendChild(h('div', { class: 'hint' }, t('bg_remove_hint')));
    sec.appendChild(h('div', { class: 'btnrow' },
      ui().btn({ label: t('preview'), icon: 'eyedrop', cls: 'compact tight', onClick: previewRemoval }),
      ui().btn({ label: t('remove_bg_s'), title: t('remove_bg'), icon: 'check', cls: 'primary compact tight', onClick: () => removeBackground(d) }),
      ui().btn({ label: t('restore_changes'), icon: 'undo', cls: 'compact tight', onClick: () => { endPreview(); T.restoreSession(); } })));
    body.appendChild(ui().section(t('remove_bg'), sec));

    const refine = h('div');
    refine.appendChild(ui().seg({
      value: ai.brush, onChange: (v) => { ai.brush = v; },
      items: [{ v: 'none', icon: 'close', label: t('off') }, { v: 'erase', icon: 'trash', label: t('erase') }, { v: 'restore', icon: 'brush', label: t('restore') }],
    }).el);
    refine.appendChild(ui().slider({ label: t('brush_size'), min: 5, max: 200, value: ai.bsize, onInput: (v) => { ai.bsize = v; } }).el);
    refine.appendChild(h('div', { class: 'hint' }, t('refine_hint')));
    body.appendChild(ui().section(t('refine_edges'), refine));

    const rep = h('div');
    rep.appendChild(ui().select({
      label: t('new_background'), value: ai.bgMode, onChange: (v) => { ai.bgMode = v; T.renderPanel(); },
      options: [{ v: 'color', l: t('solid_color') }, { v: 'gradient', l: t('gradient') }, { v: 'image', l: t('image') }],
    }).el);
    if (ai.bgMode !== 'image') rep.appendChild(ui().color({ label: t('color'), value: ai.bgColor, onInput: (v) => { ai.bgColor = v; } }).el);
    if (ai.bgMode === 'gradient') {
      rep.appendChild(ui().color({ label: t('second_color'), value: ai.bg2, onInput: (v) => { ai.bg2 = v; } }).el);
      rep.appendChild(ui().slider({ label: t('angle'), min: 0, max: 360, value: ai.bgAngle, unit: '°', onInput: (v) => { ai.bgAngle = v; } }).el);
    }
    if (ai.bgMode === 'image') {
      rep.appendChild(ui().btn({
        label: ai.bgImage ? t('image_chosen') : t('choose_image'), icon: 'image', onClick: async () => {
          const f = await PV.api.pickFiles({ multiple: false });
          if (f.length) { ai.bgImage = (await PV.api.loadCanvas(f[0])).canvas; T.renderPanel(); }
        },
      }));
    }
    rep.appendChild(h('div', { class: 'applyrow' }, ui().btn({ label: t('replace_bg_s'), title: t('replace_bg'), icon: 'check', cls: 'primary compact tight', onClick: () => replaceBackground(d) }),
      ui().btn({ label: t('cancel_replace_s'), title: t('cancel_replace'), icon: 'undo', cls: 'compact tight', onClick: () => cancelReplace(d) })));
    body.appendChild(ui().section(t('replace_bg'), rep));
  }

  // ---------- OCR ----------

  PV._ai = ai;

  async function runOcrPrecise(d) {
    if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return; }
    const r = d.mask ? PV.edit.maskBounds(d) : null;
    let src = d.composite();
    if (r) { const c = U.makeCanvas(r.w, r.h); c.getContext('2d').drawImage(src, -r.x, -r.y); src = c; }
    const res = await PV.models.work(t('reading_text'), (prog, ctl) => PV.models.ocrPrecise(src, prog, ctl));
    if (!res) return;
    ai.ocrText = res.text;
    if (!res.text) PV.ui.toast(t('ocr_nothing'));
    T.renderPanel();
  }

  async function runOcr(d) {
    if (ai.ocrEngine === 'precise') return runOcrPrecise(d);
    if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return; }
    await busy(t('reading_text'), async () => {
      const r = d.mask ? PV.edit.maskBounds(d) : null;
      let src = d.composite();
      if (r) { const c = U.makeCanvas(r.w, r.h); c.getContext('2d').drawImage(src, -r.x, -r.y); src = c; }
      const target = 1800; let kk = 1;
      if (Math.max(src.width, src.height) < target) { kk = Math.min(3, target / Math.max(src.width, src.height)); src = U.resizeCanvas(src, src.width * kk, src.height * kk); }
      const bytes = await U.blobToBytes(await U.canvasToBlob(U.flattenOn(src, '#ffffff'), 'image/png'));
      const dir = await PV.api.tempDir();
      const path = U.join(dir, 'pv_ocr_' + Date.now() + '.png');
      await PV.api.writeBytes(path, bytes);
      let res;
      try { res = await PV.api.runPs('ocr', [path, ai.lang]); } finally { /* temp file is removed by the OS temp cleanup */ }
      if (res.startsWith('ERROR:')) { ai.ocrText = ''; PV.ui.message(ocrError(res)); }
      else {
        let txt = res, words = null;
        const ix = res.indexOf('@@WORDS@@');
        if (ix >= 0) {
          txt = res.slice(0, ix).replace(/\s+$/, '');
          try {
            const lines = JSON.parse(res.slice(ix + 9).trim() || '[]');
            const k = kk;
            words = lines.map((ln) => (ln.w || []).map((w) => ({ t: w.t, x: w.x / k + (r ? r.x : 0), y: w.y / k + (r ? r.y : 0), w: w.w / k, h: w.h / k })));
            // Arabic is read from right to left: put the words of such lines in reading order (rightmost first)
            const isAr = (ln) => { let a = 0, o = 0; ln.forEach((w) => { for (const c of w.t) { if (/[\u0600-\u06FF\u0750-\u077F]/.test(c)) a++; else if (/[A-Za-z0-9]/.test(c)) o++; } }); return a > o; };
            words = words.map((ln) => (isAr(ln) ? ln.slice().sort((p, q) => (q.x + q.w / 2) - (p.x + p.w / 2)) : ln.slice().sort((p, q) => p.x - q.x)));
            if (words.length) txt = words.map((ln) => ln.map((w) => w.t).join(' ')).join('\n');
          } catch (e) { words = null; }
        }
        ai.ocrText = txt;
      }
    });
    T.renderPanel();
  }
  function ocrError(res) {
    if (/no_engine/.test(res)) return t('ocr_no_engine');
    return res.replace(/^ERROR:\s*/, '');
  }

  function ocrPanel(body, d) {
    body.appendChild(ui().section(t('read_text'),
      ui().select({
        label: t('ocr_engine'), value: ai.ocrEngine, onChange: (v) => { ai.ocrEngine = v; T.renderPanel(); },
        options: [{ v: 'windows', l: t('ocr_engine_windows') }, { v: 'precise', l: t('ocr_engine_precise') }],
      }).el,
      ai.ocrEngine === 'precise' ? h('div', { class: 'hint' }, t('ocr_precise_hint')) : null,
      ai.ocrEngine === 'precise' ? null : ui().select({
        label: t('language'), value: ai.lang, onChange: (v) => { ai.lang = v; },
        options: [{ v: 'auto', l: t('lang_auto') }, { v: 'ar-SA', l: 'العربية (Arabic)' }, { v: 'en-US', l: 'English' }],
      }).el,
      h('div', { class: 'hint' }, d.mask ? t('ocr_selection_hint') : t('ocr_hint')),
      h('div', { class: 'applyrow' }, ui().btn({ label: t('recognize'), icon: 'document', cls: 'primary', onClick: () => runOcr(d) }))));
    if (ai.ocrText !== '') {
      const ta = h('textarea', { class: 'textarea big', rows: 10, dir: 'auto' });
      ta.value = ai.ocrText;
      ta.addEventListener('input', () => { ai.ocrText = ta.value; });
      body.appendChild(ui().section(t('result'), ta, h('div', { class: 'btnrow' },
        ui().btn({ label: t('copy'), icon: 'copy', cls: 'eq', onClick: async () => { try { await navigator.clipboard.writeText(ai.ocrText); PV.ui.toast(t('copied')); } catch (e) { ta.select(); document.execCommand('copy'); PV.ui.toast(t('copied')); } } }),
        ui().btn({
          label: t('save_txt'), icon: 'save', cls: 'eq', onClick: async () => {
            const p = await PV.api.saveDialog({ defaultPath: (d.path ? U.stem(d.path) : 'text') + '.txt', ext: 'txt' });
            if (p) { await PV.api.writeText(p, ai.ocrText); PV.ui.toast(t('saved')); }
          },
        })
        )));
    }
  }

  // ---------- document correction ----------
  function ensureQuad(d) {
    if (ai.quad && ai.quadDoc === d && ai.quadHist === d.hi) return;
    ai.quad = PV.seg.detectDocument(d.base);
    ai.quadDoc = d; ai.quadHist = d.hi;
    if (ai.quad.uncertain) PV.ui.toast(t('doc_uncertain'));
  }

  function enhanceCanvas(c) {
    if (ai.docMode === 'original' && !ai.docShadow && !ai.docSmart) return c;
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    px.docEnhance(img, ai.docMode, ai.docStrength, { shadows: ai.docShadow, smart: ai.docSmart });
    g.putImageData(img, 0, 0);
    return c;
  }

  async function applyDoc(d, perspective) {
    await busy(t('working'), async () => {
      d.flatten();
      let out = perspective ? PV.seg.perspective(d.base, ai.quad) : U.copyCanvas(d.base);
      out = enhanceCanvas(out);
      d.setBase(out, perspective ? 'fix document' : 'enhance document');
    });
    ai.quad = null;
    PV.viewer.fitToWindow(d);
    T.renderPanel();
  }

  function docPanel(body, d) {
    ensureQuad(d);
    body.appendChild(ui().section(t('fix_document'),
      h('div', { class: 'hint' }, t('doc_hint')),
      h('div', { class: 'btnrow wrap' },
        ui().btn({ label: t('detect_corners_s'), title: t('detect_corners'), icon: 'fit', cls: 'compact tight', onClick: () => { ai.quad = PV.seg.detectDocument(d.base); ai.quadHist = d.hi; if (ai.quad.uncertain) PV.ui.toast(t('doc_uncertain')); PV.viewer.requestRender(); } }),
        ui().btn({ label: t('reset_corners'), icon: 'refresh', cls: 'compact tight', onClick: () => { ai.quad = [[0, 0], [d.w, 0], [d.w, d.h], [0, d.h]]; PV.viewer.requestRender(); } })),
      ui().select({
        label: t('doc_look'), value: ai.docMode, onChange: (v) => { ai.docMode = v; },
        options: [{ v: 'color', l: t('doc_color') }, { v: 'gray', l: t('doc_gray') }, { v: 'bw', l: t('doc_bw') }, { v: 'original', l: t('doc_original') }],
      }).el,
      ui().check({ label: t('doc_remove_shadows'), value: ai.docShadow, onChange: (v) => { ai.docShadow = v; } }).el,
      ui().check({ label: t('doc_smart'), value: ai.docSmart, onChange: (v) => { ai.docSmart = v; } }).el,
      h('div', { class: 'hint' }, t('doc_smart_hint')),
      ui().slider({ label: t('strength'), min: 0, max: 100, value: ai.docStrength, onInput: (v) => { ai.docStrength = v; } }).el,
      h('div', { class: 'applyrow' },
        ui().btn({ label: t('straighten_and_enhance'), icon: 'check', cls: 'primary', onClick: () => applyDoc(d, true) }),
        ui().btn({ label: t('enhance_only'), icon: 'sun', onClick: () => applyDoc(d, false) })),
      h('div', { class: 'applyrow' }, T.restoreBtn())));
  }

  // ---------- compare ----------
  function comparePanel(body) {
    const docs = PV.state.docs;
    const list = h('div', { class: 'cmplist' });
    docs.forEach((dd) => {
      const cb = h('input', { type: 'checkbox', checked: ai.cmpPicked.includes(dd.id) || dd === doc() });
      cb.addEventListener('change', () => { ai.cmpPicked = ai.cmpPicked.filter((x) => x !== dd.id); if (cb.checked) ai.cmpPicked.push(dd.id); });
      list.appendChild(h('label', { class: 'check' }, cb, h('span', null, dd.name)));
    });
    body.appendChild(ui().section(t('compare_images'),
      h('div', { class: 'hint' }, t('compare_hint')), list,
      h('div', { class: 'btnrow wrap' },
        ui().btn({
          label: t('compare_open_files'), icon: 'folder', cls: 'cmpbig', onClick: async () => {
            const files = await PV.api.pickFiles({ multiple: true });
            if (!files.length) return;
            const items = [];
            for (const f of files) { try { items.push({ name: U.basename(f), canvas: (await PV.api.loadCanvas(f)).canvas }); } catch (e) { /* skip */ } }
            const cur = doc();
            if (cur) items.unshift({ name: cur.name, canvas: cur.composite() });
            if (items.length >= 2) PV.app.showPanel('compare_images', buildCompare(items)); else PV.ui.toast(t('need_two'));
          },
        }),
        ui().btn({
          label: t('compare_selected'), icon: 'compare', cls: 'primary cmpbig', onClick: () => {
            const picked = docs.filter((dd) => dd === doc() || ai.cmpPicked.includes(dd.id));
            if (picked.length < 2) { PV.ui.toast(t('need_two')); return; }
            PV.app.showPanel('compare_images', buildCompare(picked.map((dd) => ({ name: dd.name, canvas: dd.composite() }))));
          },
        }))));
  }

  function buildCompare(items) {
    const root = h('div', { class: 'compare' });
    let mode = 'slider', bIdx = 1, pos = 0.5, linked = true;
    const views = items.map(() => ({ k: 1, cx: 0.5, cy: 0.5 }));
    const toolbar = h('div', { class: 'cmptools' });
    const stage = h('div', { class: 'cmpstage' });
    const info = h('div', { class: 'cmpinfo' });
    root.appendChild(toolbar); root.appendChild(stage); root.appendChild(info);
    const A = items[0].canvas;
    const sized = (c) => { if (c.width === A.width && c.height === A.height) return c; const o = U.makeCanvas(A.width, A.height); const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, A.width, A.height); return o; };

    function metrics(a, b) {
      const w = Math.min(a.width, 1200), k = w / a.width, hh = Math.round(a.height * k);
      const ca = U.resizeCanvas(a, w, hh), cb = U.resizeCanvas(sized(b), w, hh);
      const da = ca.getContext('2d').getImageData(0, 0, w, hh).data, db = cb.getContext('2d').getImageData(0, 0, w, hh).data;
      let sum = 0, sq = 0, n = 0;
      for (let i = 0; i < da.length; i += 4) for (let c = 0; c < 3; c++) { const df = da[i + c] - db[i + c]; sum += Math.abs(df); sq += df * df; n++; }
      const mse = sq / n;
      return { same: 100 - (sum / n / 255) * 100, psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse) };
    }

    function render() {
      stage.innerHTML = ''; info.textContent = '';
      toolbar.innerHTML = '';
      toolbar.appendChild(ui().seg({
        value: mode, onChange: (v) => { mode = v; render(); },
        items: [{ v: 'slider', icon: 'compare', label: t('cmp_slider') }, { v: 'side', icon: 'merge', label: t('cmp_side') }, { v: 'diff', icon: 'effects', label: t('cmp_diff') }],
      }).el);
      if (mode !== 'side' && items.length > 2) {
        toolbar.appendChild(ui().select({ value: bIdx, options: items.slice(1).map((it, i) => ({ v: i + 1, l: it.name })), onChange: (v) => { bIdx = +v; render(); } }).el);
      }
      // ---- shared zoom / pan (wheel = zoom at the cursor, drag = pan, double-click = reset) ----
      const viewOf = (i) => (linked ? views[0] : views[i]);
      const drawImg = (g, img, v, W, H) => {
        const iw = img.width, ih = img.height, f = Math.min(W / iw, H / ih), sc = f * v.k;
        g.imageSmoothingEnabled = sc < 3; g.imageSmoothingQuality = 'high';
        g.drawImage(img, W / 2 - v.cx * iw * sc, H / 2 - v.cy * ih * sc, iw * sc, ih * sc);
      };
      const zoomAt = (v, img, W, H, px, py, factor) => {
        const iw = img.width, ih = img.height, f = Math.min(W / iw, H / ih);
        const s0 = f * v.k, u = v.cx + (px - W / 2) / (iw * s0), w = v.cy + (py - H / 2) / (ih * s0);
        v.k = U.clamp(v.k * factor, 1, 60);
        const s1 = f * v.k;
        v.cx = U.clamp(u - (px - W / 2) / (iw * s1), 0, 1); v.cy = U.clamp(w - (py - H / 2) / (ih * s1), 0, 1);
      };
      const panBy = (v, img, W, H, dx, dy) => {
        const iw = img.width, ih = img.height, sc = Math.min(W / iw, H / ih) * v.k;
        v.cx = U.clamp(v.cx - dx / (iw * sc), 0, 1); v.cy = U.clamp(v.cy - dy / (ih * sc), 0, 1);
      };
      // attaches zoom/pan to a canvas; targetsAt(px) gives the [image index, image] pairs that move
      const attach = (cv, targetsAt, redraw, onDown) => {
        cv.addEventListener('wheel', (e) => {
          e.preventDefault();
          const r = cv.getBoundingClientRect();
          targetsAt(e.clientX - r.left, r).forEach(([i, img]) => zoomAt(viewOf(i), img, cv.width, cv.height, e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.18 : 1 / 1.18));
          redraw();
        }, { passive: false });
        let drag = null;
        cv.addEventListener('pointerdown', (e) => {
          const r = cv.getBoundingClientRect();
          if (onDown && onDown(e, r)) return;
          cv.setPointerCapture(e.pointerId);
          drag = { x: e.clientX, y: e.clientY, t: targetsAt(e.clientX - r.left, r) };
          cv.style.cursor = 'grabbing';
        });
        cv.addEventListener('pointermove', (e) => {
          if (!drag) return;
          drag.t.forEach(([i, img]) => panBy(viewOf(i), img, cv.width, cv.height, e.clientX - drag.x, e.clientY - drag.y));
          drag.x = e.clientX; drag.y = e.clientY; redraw();
        });
        const end = () => { drag = null; cv.style.cursor = 'grab'; };
        cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
        cv.addEventListener('dblclick', () => { views.forEach((v) => { v.k = 1; v.cx = 0.5; v.cy = 0.5; }); redraw(); });
        cv.style.cursor = 'grab';
      };
      toolbar.appendChild(ui().check({ label: t('cmp_link'), value: linked, onChange: (v) => { linked = v; if (v) views.forEach((q) => Object.assign(q, views[0])); } }).el);
      toolbar.appendChild(h('span', { class: 'hint' }, t('cmp_zoom_hint')));

      if (mode === 'side') {
        const grid = h('div', { class: 'cmpgrid', style: { gridTemplateColumns: `repeat(${Math.min(items.length, 3)}, 1fr)` } });
        const panes = items.map((it, i) => {
          const c = h('canvas', { class: 'pane' });
          grid.appendChild(h('figure', null, c, h('figcaption', null, `${it.name} — ${it.canvas.width}×${it.canvas.height}`)));
          return { c, it, i };
        });
        stage.appendChild(grid);
        const redrawAll = () => panes.forEach(({ c, it, i }) => { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); drawImg(g, it.canvas, viewOf(i), c.width, c.height); });
        panes.forEach(({ c, it, i }) => attach(c, () => (linked ? panes.map((p) => [p.i, p.it.canvas]) : [[i, it.canvas]]), redrawAll));
        requestAnimationFrame(() => { panes.forEach(({ c }) => { const r = c.getBoundingClientRect(); c.width = Math.max(10, Math.round(r.width)); c.height = Math.max(10, Math.round(r.height)); }); redrawAll(); });
        return;
      }
      const B = sized(items[bIdx].canvas);
      const cv = h('canvas', { class: 'cmpcv' });
      stage.appendChild(cv);
      const fit = () => {
        const W = cv.width, H = cv.height, g = cv.getContext('2d');
        g.clearRect(0, 0, W, H);
        if (mode === 'slider') {
          drawImg(g, A, viewOf(0), W, H);
          g.save(); g.beginPath(); g.rect(W * pos, 0, W, H); g.clip(); drawImg(g, B, viewOf(bIdx), W, H); g.restore();
          g.fillStyle = '#fff'; g.fillRect(W * pos - 1, 0, 2, H);
          g.beginPath(); g.arc(W * pos, H / 2, 13, 0, Math.PI * 2); g.fillStyle = '#2f7df6'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
        } else {
          const a = U.makeCanvas(W, H), b = U.makeCanvas(W, H);
          drawImg(a.getContext('2d'), A, viewOf(0), W, H); drawImg(b.getContext('2d'), B, viewOf(bIdx), W, H);
          const da = a.getContext('2d').getImageData(0, 0, W, H), db = b.getContext('2d').getImageData(0, 0, W, H);
          for (let i = 0; i < da.data.length; i += 4) for (let c = 0; c < 3; c++) da.data[i + c] = Math.min(255, Math.abs(da.data[i + c] - db.data[i + c]) * 4);
          da.data.forEach((_, i) => { if (i % 4 === 3) da.data[i] = 255; });
          g.putImageData(da, 0, 0);
        }
      };
      let slide = false;
      const targets = (px, r) => (linked ? [[0, A], [bIdx, B]] : (mode === 'slider' && px < r.width * pos ? [[0, A]] : [[bIdx, B]]));
      attach(cv, targets, fit, (e, r) => {
        if (mode === 'slider' && Math.abs(e.clientX - r.left - r.width * pos) < 18) {
          cv.setPointerCapture(e.pointerId); slide = true;
          cv.onpointermove = (ev) => { pos = U.clamp((ev.clientX - r.left) / r.width, 0, 1); fit(); };
          cv.onpointerup = () => { cv.onpointermove = null; cv.onpointerup = null; slide = false; };
          return true;
        }
        return false;
      });
      requestAnimationFrame(() => { const r = stage.getBoundingClientRect(); cv.width = Math.max(10, Math.round(r.width)); cv.height = Math.max(10, Math.round(r.height)); fit(); });
      const m = metrics(A, B);
      info.textContent = `${t('similarity')}: ${m.same.toFixed(2)}%   PSNR: ${m.psnr === Infinity ? '∞' : m.psnr.toFixed(1) + ' dB'}   (${items[0].name} ↔ ${items[bIdx].name})`;
    }
    render();
    return root;
  }
  PV.buildCompare = buildCompare;

  // ======================= the tool =======================
  const TABS = [['bg', 'ai_bg'], ['ocr', 'ai_ocr'], ['doc', 'ai_doc'], ['color', 'ai_colorize'], ['fix', 'ai_restore'], ['cmp', 'ai_compare']];

  T.register({
    id: 'ai', icon: 'ai', title: 'tool_ai', cursor: 'default',
    activate() {
      ai.quad = null;
      const d = doc();
      if (d && ai.cmp.doc !== d) { ai.cmp.doc = d; ai.cmp.before = U.copyCanvas(d.base); ai.cmp.on = false; } // 'before' = image as it was when the tool was opened
    },
    deactivate() { if (ai.rs) rsCancel(doc() || ai.rs.doc, true); endPreview(); ai.cmp.on = false; },
    wheel(e) { // Ctrl + wheel: brush size
      if (!(e.ctrlKey || e.metaKey)) return false;
      const k = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      if (ai.tab === 'fix') { ai.fixSize = Math.round(U.clamp(ai.fixSize * k + (e.deltaY < 0 ? 1 : -1), 3, 200)); }
      else if (ai.tab === 'bg' && ai.brush !== 'none') { ai.bsize = Math.round(U.clamp(ai.bsize * k + (e.deltaY < 0 ? 1 : -1), 3, 200)); }
      else return false;
      e.preventDefault(); T.renderPanel(); PV.viewer.requestRender(); return true;
    },
    panel(body) {
      const d = doc();
      const TICON = { bg: 'image', ocr: 'text', doc: 'document', color: 'palette', fix: 'heal', cmp: 'compare' };
      body.appendChild(h('div', { class: 'tabsmall modetabs' }, TABS.map(([id, key]) => h('button', {
        type: 'button', title: t(key), class: 'tabbtn' + (ai.tab === id ? ' on' : ''), onclick: () => { endPreview(); ai.tab = id; T.renderPanel(); PV.viewer.requestRender(); },
      }, ui().icon(TICON[id], 18), h('span', { class: 'lfull' }, t(key)), h('span', { class: 'lshort' }, t('ai_' + id + '_s'))))));
      const inner = h('div', { class: 'secbody' });
      body.appendChild(inner);
      if (ai.tab === 'bg') bgPanel(inner, d);
      else if (ai.tab === 'ocr') ocrPanel(inner, d);
      else if (ai.tab === 'doc') docPanel(inner, d);
      else if (ai.tab === 'color') colorPanel(inner, d);
      else if (ai.tab === 'fix') fixPanel(inner, d);
      else comparePanel(inner);
    },
    pointerDown(pt, e) {
      const d = doc();
      if (ai.tab === 'doc' && ai.quad) {
        const z = d.zoom;
        const i = ai.quad.findIndex((p) => Math.hypot(pt.x - p[0], pt.y - p[1]) < 16 / z);
        if (i >= 0) { ai.drag = i; return true; }
        return false;
      }
      if (ai.tab === 'bg' && ai.engine === 'color' && ai.brush === 'none') {
        const c = d.composite(), x = U.clamp(Math.round(pt.x), 0, c.width - 1), y = U.clamp(Math.round(pt.y), 0, c.height - 1);
        const px1 = c.getContext('2d').getImageData(x, y, 1, 1).data;
        ai.bgKey = '#' + [px1[0], px1[1], px1[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
        T.renderPanel(); previewRemoval();
        return true;
      }
      if (ai.tab === 'bg' && ai.brush !== 'none') { ai.stroke = { last: pt }; brushDab(d, pt, pt); return true; }
      if (ai.tab === 'fix' && ai.cmp.on && Math.abs(pt.x - ai.cmp.pos * d.w) < 18 / d.zoom) { ai.cmpDrag = true; return true; }
      if (ai.tab === 'fix' && ai.rs) {
        if (ai.rs.phase !== 'review') return false;
        if (ai.rs.busy) return true;
        if (/^(samadd|samdel)$/.test(ai.rs.mode)) { rsSam(d, [{ x: pt.x, y: pt.y, label: 1 }]); return true; }
        if (ai.rs.mode === 'face') { ai.rs.faceDrag = { a: pt, b: pt }; return true; }
        if (/^(facebrush|faceerase)$/.test(ai.rs.mode)) { ai.rs.fstroke = { last: pt }; rsFaceDab(d, pt, pt); return true; }
        ai.fixBrush = ai.rs.mode === 'erase' ? 'erase' : 'paint';
      }
      if (ai.tab === 'fix') { ai.fixStroke = { last: pt }; fixDab(d, pt, pt); return true; }
      return false;
    },
    pointerMove(pt, e) {
      const d = doc();
      if (ai.cmpDrag) { ai.cmp.pos = U.clamp(pt.x / d.w, 0, 1); PV.viewer.requestRender(); return; }
      if (ai.drag >= 0) {
        let q = [U.clamp(pt.x, -d.w * 0.2, d.w * 1.2), U.clamp(pt.y, -d.h * 0.2, d.h * 1.2)];
        if (!(e && e.altKey)) q = PV.seg.snapCorner(d.base, d.hi + ':' + d.w + 'x' + d.h, q, 14 / d.zoom);
        ai.quad[ai.drag] = q; PV.viewer.requestRender(); return;
      }
      if (ai.rs && ai.rs.faceDrag) { ai.rs.faceDrag.b = pt; PV.viewer.requestRender(); return; }
      if (ai.rs && ai.rs.fstroke) { rsFaceDab(d, ai.rs.fstroke.last, pt); ai.rs.fstroke.last = pt; return; }
      if (ai.stroke) { brushDab(d, ai.stroke.last, pt); ai.stroke.last = pt; }
      if (ai.fixStroke) { fixDab(d, ai.fixStroke.last, pt); ai.fixStroke.last = pt; }
    },
    pointerUp() {
      if (ai.rs && ai.rs.fstroke) { ai.rs.fstroke = null; T.renderPanel(); return; }
      if (ai.rs && ai.rs.faceDrag) {
        const dr = ai.rs.faceDrag, d = doc(); ai.rs.faceDrag = null;
        const big = Math.hypot(dr.b.x - dr.a.x, dr.b.y - dr.a.y) * d.zoom >= 8;
        const prompts = big ? [{ x: Math.min(dr.a.x, dr.b.x), y: Math.min(dr.a.y, dr.b.y), label: 2 }, { x: Math.max(dr.a.x, dr.b.x), y: Math.max(dr.a.y, dr.b.y), label: 3 }] : [{ x: dr.a.x, y: dr.a.y, label: 1 }];
        PV.viewer.requestRender(); rsSam(d, prompts); return;
      }
      if (ai.cmpDrag) { ai.cmpDrag = false; return; }
      if (ai.drag >= 0) { ai.drag = -1; return; }
      if (ai.stroke) { ai.stroke = null; doc().commit('refine'); }
      ai.fixStroke = null;
    },
    hover(pt) { const br = (ai.tab === 'bg' && ai.brush !== 'none') || ai.tab === 'fix'; PV.viewer.canvas.style.cursor = br ? 'crosshair' : 'default'; ai.hover = pt; if (br) PV.viewer.requestRender(); },
    drawOverlay(ctx, d, z) {
      ctx.save();
      if (ai.tab === 'doc' && ai.quad) {
        ctx.strokeStyle = '#2f7df6'; ctx.lineWidth = 2 / z; ctx.fillStyle = 'rgba(47,125,246,0.15)';
        ctx.beginPath(); ai.quad.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill(); ctx.stroke();
        ai.quad.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 8 / z, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke(); });
      }
      if (ai.tab === 'fix' && ai.cmp.on && ai.cmp.before && ai.cmp.doc === d) {
        const x = ai.cmp.pos * d.w;
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, x, d.h); ctx.clip(); ctx.drawImage(ai.cmp.before, 0, 0, d.w, d.h); ctx.restore();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1 / z, 0, 2 / z, d.h);
        ctx.beginPath(); ctx.arc(x, d.h / 2, 14 / z, 0, Math.PI * 2); ctx.fillStyle = '#2f7df6'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / z; ctx.stroke();
      }
      if (ai.tab === 'fix' && ai.fix && ai.fix.doc === d) {
        ctx.globalAlpha = 0.5; ctx.drawImage(ai.fix.c, 0, 0);
        if (ai.rs && ai.rs.faceC) { ctx.globalAlpha = 0.35; ctx.drawImage(ai.rs.faceC, 0, 0); }
        if (ai.rs && ai.rs.faceDrag) { const f = ai.rs.faceDrag; ctx.globalAlpha = 1; ctx.strokeStyle = '#288cff'; ctx.lineWidth = 2 / z; ctx.setLineDash([6 / z, 4 / z]); ctx.strokeRect(Math.min(f.a.x, f.b.x), Math.min(f.a.y, f.b.y), Math.abs(f.b.x - f.a.x), Math.abs(f.b.y - f.a.y)); ctx.setLineDash([]); }
        ctx.globalAlpha = 1;
        if (ai.hover) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 / z; ctx.beginPath(); ctx.arc(ai.hover.x, ai.hover.y, ai.fixSize / 2, 0, Math.PI * 2); ctx.stroke(); }
      }
      if (ai.tab === 'bg' && ai.brush !== 'none' && ai.hover) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 / z; ctx.beginPath(); ctx.arc(ai.hover.x, ai.hover.y, ai.bsize / 2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    },
  });

  function brushDab(d, a, b) {
    d.flatten();
    const g = d.base.getContext('2d');
    g.save();
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, ai.bsize / 5)));
    for (let i = 0; i <= steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps, y = a.y + ((b.y - a.y) * i) / steps;
      g.save();
      g.beginPath(); g.arc(x, y, ai.bsize / 2, 0, Math.PI * 2);
      if (ai.brush === 'erase') { g.globalCompositeOperation = 'destination-out'; g.fill(); }
      else if (ai.restore) { g.clip(); g.drawImage(ai.restore, 0, 0); }
      g.restore();
    }
    g.restore();
    PV.viewer.requestRender();
  }
})();
