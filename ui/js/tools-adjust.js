// Tools: Adjustments (light, colour, levels, curves, sharpen/blur) and Effects
(function () {
  const U = PV.util;
  const px = PV.px;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const T = PV.tools;
  const ui = () => PV.ui;
  const doc = () => PV.state.cur;

  // ======================= Adjust =======================
  const adj = { p: px.defaultAdjust(), preview: null, hist: null, histCanvas: null, curveCanvas: null, curveSel: -1, compare: false, sliders: {} };

  const scaled = (p, k) => Object.assign({}, p, { blur: p.blur * k, curve: p.curve });

  function refreshPreview() {
    if (!adj.preview) return;
    adj.preview.update((img, k) => px.applyAdjust(img, scaled(adj.p, k)));
    drawHistogram();
  }
  const schedule = U.raf(refreshPreview);

  function drawHistogram() {
    const c = adj.histCanvas;
    if (!c || !adj.preview) return;
    const g = c.getContext('2d');
    const w = c.width, hh = c.height;
    g.clearRect(0, 0, w, hh);
    const img = adj.preview.canvas.getContext('2d').getImageData(0, 0, adj.preview.canvas.width, adj.preview.canvas.height);
    const H = px.histogram(img);
    let mx = 1;
    for (let i = 1; i < 255; i++) mx = Math.max(mx, H.l[i], H.r[i], H.g[i], H.b[i]);
    const plot = (arr, col) => {
      g.beginPath(); g.moveTo(0, hh);
      for (let i = 0; i < 256; i++) g.lineTo((i / 255) * w, hh - Math.min(1, arr[i] / mx) * (hh - 2));
      g.lineTo(w, hh); g.closePath(); g.fillStyle = col; g.fill();
    };
    g.globalCompositeOperation = 'lighter';
    plot(H.r, 'rgba(255,60,60,0.55)'); plot(H.g, 'rgba(60,220,90,0.55)'); plot(H.b, 'rgba(70,120,255,0.55)');
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i < 256; i++) { const x = (i / 255) * w, y = hh - Math.min(1, H.l[i] / mx) * (hh - 2); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    // markers for levels
    g.fillStyle = '#fff';
    [[adj.p.inBlack, 0], [adj.p.inWhite, 1]].forEach(([v]) => { const x = (v / 255) * w; g.fillRect(x - 1, hh - 6, 2, 6); });
  }

  function drawCurve() {
    const c = adj.curveCanvas;
    if (!c) return;
    const g = c.getContext('2d');
    const s = c.width;
    g.clearRect(0, 0, s, s);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo((s * i) / 4, 0); g.lineTo((s * i) / 4, s); g.moveTo(0, (s * i) / 4); g.lineTo(s, (s * i) / 4); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(0, s); g.lineTo(s, 0); g.stroke();
    const lut = px.curveLUT(adj.p.curve);
    g.strokeStyle = '#2f7df6'; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i < 256; i++) { const x = (i / 255) * s, y = s - (lut[i] / 255) * s; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    adj.p.curve.forEach((p, i) => {
      g.beginPath(); g.arc((p[0] / 255) * s, s - (p[1] / 255) * s, 5, 0, Math.PI * 2);
      g.fillStyle = i === adj.curveSel ? '#2f7df6' : '#fff'; g.fill(); g.strokeStyle = '#2f7df6'; g.lineWidth = 1.5; g.stroke();
    });
  }

  function curveEditor() {
    const s = 220;
    const c = h('canvas', { class: 'curvecv', width: s, height: s });
    adj.curveCanvas = c;
    const pos = (e) => { const r = c.getBoundingClientRect(); return [U.clamp(((e.clientX - r.left) / r.width) * 255, 0, 255), U.clamp(255 - ((e.clientY - r.top) / r.height) * 255, 0, 255)]; };
    const near = (x, y) => adj.p.curve.findIndex((p) => Math.hypot(((p[0] - x) / 255) * s, ((p[1] - y) / 255) * s) < 9);
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      let i = near(x, y);
      if (e.button === 2) { if (i > 0 && i < adj.p.curve.length - 1) { adj.p.curve.splice(i, 1); adj.curveSel = -1; drawCurve(); schedule(); } e.preventDefault(); return; }
      if (i < 0) { adj.p.curve.push([x, y]); adj.p.curve.sort((a, b) => a[0] - b[0]); i = adj.p.curve.findIndex((p) => p[0] === x && p[1] === y); }
      adj.curveSel = i; drawCurve(); schedule();
    });
    c.addEventListener('pointermove', (e) => {
      if (adj.curveSel < 0 || !(e.buttons & 1)) return;
      const [x, y] = pos(e);
      const cv = adj.p.curve; const i = adj.curveSel;
      const lo = i > 0 ? cv[i - 1][0] + 1 : 0, hi = i < cv.length - 1 ? cv[i + 1][0] - 1 : 255;
      cv[i] = [i === 0 ? 0 : i === cv.length - 1 ? 255 : U.clamp(x, lo, hi), y];
      drawCurve(); schedule();
    });
    c.addEventListener('pointerup', () => { adj.curveSel = -1; drawCurve(); });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('dblclick', () => { adj.p.curve = [[0, 0], [255, 255]]; drawCurve(); schedule(); });
    drawCurve();
    return c;
  }

  function applyAdjust(d) {
    if (px.isDefaultAdjust(adj.p)) { PV.ui.toast(t('nothing_to_apply')); return; }
    d.flatten();
    const p = Object.assign({}, adj.p);
    d.applyPixels((img) => px.applyAdjust(img, p));
    d.commit('adjust');
    adj.p = px.defaultAdjust();
    T.select('adjust');
  }

  T.register({
    id: 'adjust', icon: 'sun', title: 'tool_adjust', cursor: 'default',
    activate() { const d = doc(); adj.p = px.defaultAdjust(); adj.preview = d ? T.makePreview(d) : null; adj.compare = false; },
    deactivate() { if (adj.preview) adj.preview.end(); adj.preview = null; adj.histCanvas = null; adj.curveCanvas = null; },
    panel(body) {
      const d = doc();
      const S = (key, label, min, max, step = 1, unit = '') => ui().slider({ label, min, max, step, value: adj.p[key], unit, onInput: (v) => { adj.p[key] = v; schedule(); } });
      const hist = h('canvas', { class: 'histcv', width: 260, height: 90 });
      adj.histCanvas = hist;
      body.appendChild(ui().section(t('histogram'), hist));
      const cmp = ui().check({ label: t('before_after'), value: adj.compare, onChange: (v) => { adj.compare = v; T.toggleCompare(v); } });
      body.appendChild(h('div', { class: 'psec' }, cmp.el));
      const sl = {};
      const add = (key, label, min, max, step, unit) => { sl[key] = S(key, label, min, max, step, unit); return sl[key].el; };
      body.appendChild(ui().section(t('light'),
        add('brightness', t('brightness'), -100, 100), add('contrast', t('contrast'), -100, 100),
        add('highlights', t('highlights'), -100, 100), add('shadows', t('shadows'), -100, 100)));
      body.appendChild(ui().section(t('color'),
        add('hue', t('hue'), -180, 180, 1), add('saturation', t('saturation'), -100, 100)));
      body.appendChild(ui().section(t('levels'),
        add('inBlack', t('in_black'), 0, 254), add('inWhite', t('in_white'), 1, 255),
        ui().slider({ label: t('gamma'), min: 10, max: 300, value: Math.round(adj.p.gamma * 100), onInput: (v) => { adj.p.gamma = v / 100; schedule(); } }).el,
        add('outBlack', t('out_black'), 0, 254), add('outWhite', t('out_white'), 1, 255)));
      body.appendChild(ui().section(t('curves'), curveEditor(), h('div', { class: 'hint' }, t('curve_hint'))));
      body.appendChild(ui().section(t('sharpen_blur'), add('sharpen', t('sharpen'), 0, 100), add('blur', t('blur'), 0, 20)));
      body.appendChild(T.applyRow(() => applyAdjust(d), () => { adj.p = px.defaultAdjust(); T.renderPanel(); refreshPreview(); }));
      refreshPreview();
    },
  });

  // ======================= Effects =======================
  const fx = { name: null, strength: 100, param: 50, preview: null, compare: false };
  const NEEDS_PARAM = { bitmap: 'threshold', posterize: 'levels', pixelate: 'block_size', vignette: 'amount' };

  function fxPreview() {
    if (!fx.preview) return;
    fx.preview.update((img) => { if (fx.name) px.applyEffect(img, fx.name, fx.strength, fx.param); });
  }
  const fxSchedule = U.raf(fxPreview);

  T.register({
    id: 'effects', icon: 'effects', title: 'tool_effects', cursor: 'default',
    activate(isNew) { const d = doc(); fx.name = null; fx.strength = 100; fx.param = 50; fx.preview = d ? T.makePreview(d) : null; fx.compare = false; if (fx.preview) fxPreview(); },
    deactivate() { if (fx.preview) fx.preview.end(); fx.preview = null; },
    panel(body) {
      const d = doc();
      const small = U.resizeCanvas(d.base, 88 * (d.w >= d.h ? 1 : d.w / d.h), 66 * (d.h >= d.w ? 1 : d.h / d.w));
      const grid = h('div', { class: 'fxgrid' });
      px.EFFECTS.forEach((name) => {
        const c = U.copyCanvas(small);
        const g = c.getContext('2d');
        const img = g.getImageData(0, 0, c.width, c.height);
        px.applyEffect(img, name, 100, 50);
        g.putImageData(img, 0, 0);
        c.className = 'fxthumb';
        const b = h('button', { type: 'button', class: 'fxbtn' + (fx.name === name ? ' on' : ''), onclick: () => { fx.name = fx.name === name ? null : name; fx.param = 50; T.renderPanel(); } }, c, h('span', null, t('fx_' + name)));
        grid.appendChild(b);
      });
      body.appendChild(ui().section(t('effects_list'), grid));
      const opts = h('div');
      if (fx.name) opts.appendChild(ui().slider({ label: t('strength'), min: 0, max: 100, value: fx.strength, unit: '%', onInput: (v) => { fx.strength = v; fxSchedule(); } }).el);
      if (fx.name && NEEDS_PARAM[fx.name]) opts.appendChild(ui().slider({ label: t(NEEDS_PARAM[fx.name]), min: 0, max: 100, value: fx.param, onInput: (v) => { fx.param = v; fxSchedule(); } }).el);
      opts.appendChild(ui().check({ label: t('before_after'), value: fx.compare, onChange: (v) => { fx.compare = v; T.toggleCompare(v); } }).el);
      body.appendChild(ui().section(t('options'), opts));
      body.appendChild(T.applyRow(() => {
        if (!fx.name) { PV.ui.toast(t('nothing_to_apply')); return; }
        d.flatten();
        const s = { name: fx.name, strength: fx.strength, param: fx.param };
        d.applyPixels((img) => px.applyEffect(img, s.name, s.strength, s.param));
        d.commit('effect ' + s.name);
        T.select('effects');
      }));
      fxPreview();
    },
  });
})();
