// Screen capture (full, region, window, part of window, scrolling) and scanner / camera import.
// Uses small Windows PowerShell helper scripts started by the Rust side.
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const ui = () => PV.ui;
  const C = {};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = { mode: 'full', delay: 0, hide: true };

  const needWindows = () => { if (!PV.api.inTauri) { PV.ui.message(t('windows_only')); return false; } return true; };

  async function tmpFile(ext) { return U.join(await PV.api.tempDir(), 'pv_cap_' + Date.now() + '_' + Math.floor(Math.random() * 1e4) + '.' + ext); }
  const ps = async (args) => {
    const r = await PV.api.runPs('capture', args);
    if (r.startsWith('ERROR:')) throw new Error(r.replace(/^ERROR:\s*/, ''));
    return r;
  };

  async function grabScreen() {
    const p = await tmpFile('png');
    await ps(['screen', p]);
    return (await PV.api.loadCanvas(p)).canvas;
  }
  async function grabDesktop(delay) {
    const p = await tmpFile('png');
    await ps(['desktop', p, String(delay || 0)]);
    return (await PV.api.loadCanvas(p)).canvas;
  }
  async function grabWindow(hwnd) {
    const p = await tmpFile('png');
    const r = await ps(['window', hwnd, p]);
    const [x, y, w, hh] = r.trim().split('|').map(Number);
    return { canvas: (await PV.api.loadCanvas(p)).canvas, rect: { x, y, w, h: hh } };
  }
  async function listWindows() {
    const r = await ps(['windows']);
    return r.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const p = l.split('|');
      return { hwnd: p[0], title: p[1] === '@@DESKTOP@@' ? t('windows_desktop') : p[1], w: +p[4], h: +p[5], proc: p[6] || '', desktop: p[0] === 'desktop' };
    }).filter((w) => w.title && !w.desktop && !/IMGGlass/i.test(w.title)); // the bare desktop has its own capture option
  }

  function pickWindow(list) {
    return new Promise((resolve) => {
      const row = (w) => h('button', { type: 'button', class: 'winrow' + (w.desktop ? ' desk' : ''), onclick: () => { ov.remove(); resolve(w); } },
        h('span', { class: 'wi' }, ui().icon(w.desktop ? 'screen' : 'pc', 20)),
        h('span', { class: 'wt' }, w.title, w.proc ? h('small', null, w.proc) : null), h('span', { class: 'ws' }, `${w.w}×${w.h}`));
      const body = h('div', { class: 'mbody winlist' },
        list.length ? list.map(row) : h('div', { class: 'hint' }, t('no_windows')));
      const ov = h('div', { class: 'overlay' }, h('div', { class: 'modal wide' }, h('div', { class: 'mtitle' }, t('choose_window')), body,
        h('div', { class: 'mbtns' }, h('button', { class: 'btn', onclick: () => { ov.remove(); resolve(null); } }, t('cancel')))));
      document.body.appendChild(ov);
    });
  }

  // let the user drag a rectangle on top of a captured picture; resolves to a cropped canvas or null
  function selectRegion(canvas) {
    return new Promise((resolve) => {
      const cv = h('canvas', { class: 'regioncv' });
      const hint = h('div', { class: 'regionhint' }, t('region_hint'));
      const ov = h('div', { class: 'regionov' }, cv, hint);
      document.body.appendChild(ov);
      const W = window.innerWidth, H = window.innerHeight;
      const k = Math.min(W / canvas.width, H / canvas.height);
      cv.width = Math.round(canvas.width * k); cv.height = Math.round(canvas.height * k);
      cv.style.width = cv.width + 'px'; cv.style.height = cv.height + 'px';
      let a = null, b = null, drag = false;
      const g = cv.getContext('2d');
      const paint = () => {
        g.clearRect(0, 0, cv.width, cv.height);
        g.drawImage(canvas, 0, 0, cv.width, cv.height);
        g.fillStyle = 'rgba(0,0,0,0.5)';
        if (a && b) {
          const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
          g.beginPath(); g.rect(0, 0, cv.width, cv.height); g.rect(x, y, w, hh); g.fill('evenodd');
          g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.strokeRect(x, y, w, hh);
          g.setLineDash([]); g.fillStyle = '#000'; g.fillRect(x, y - 20, 90, 18); g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText(`${Math.round(w / k)} × ${Math.round(hh / k)}`, x + 4, y - 7);
        } else g.fillRect(0, 0, cv.width, cv.height);
      };
      paint();
      const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: U.clamp(e.clientX - r.left, 0, cv.width), y: U.clamp(e.clientY - r.top, 0, cv.height) }; };
      const finish = (ok) => {
        window.removeEventListener('keydown', onKey, true); ov.remove();
        if (!ok || !a || !b) { resolve(null); return; }
        const x = Math.min(a.x, b.x) / k, y = Math.min(a.y, b.y) / k, w = Math.abs(b.x - a.x) / k, hh = Math.abs(b.y - a.y) / k;
        if (w < 3 || hh < 3) { resolve(null); return; }
        const out = U.makeCanvas(w, hh); out.getContext('2d').drawImage(canvas, -x, -y); resolve(out);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); } };
      window.addEventListener('keydown', onKey, true);
      cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); a = pos(e); b = a; drag = true; paint(); });
      cv.addEventListener('pointermove', (e) => { if (drag) { b = pos(e); paint(); } });
      cv.addEventListener('pointerup', () => { drag = false; });
      cv.addEventListener('dblclick', () => finish(true));
    });
  }

  // hover over the UI parts of a captured window (toolbar, menu bar, status bar ...) and click one
  function selectElement(canvas, rect, elements) {
    return new Promise((resolve) => {
      const cv = h('canvas', { class: 'regioncv' });
      const hint = h('div', { class: 'regionhint' }, t('element_hint'));
      const ov = h('div', { class: 'regionov' }, cv, hint);
      document.body.appendChild(ov);
      const W = window.innerWidth, H = window.innerHeight;
      const k = Math.min(W / canvas.width, H / canvas.height);
      cv.width = Math.round(canvas.width * k); cv.height = Math.round(canvas.height * k);
      cv.style.width = cv.width + 'px'; cv.style.height = cv.height + 'px';
      const g = cv.getContext('2d');
      // rectangles in picture pixels, window itself first
      const items = [{ x: 0, y: 0, w: canvas.width, h: canvas.height, type: 'Window', name: '' }].concat(elements
        .map((e) => ({ x: e.x - rect.x, y: e.y - rect.y, w: e.w, h: e.h, type: e.type, name: e.name }))
        .map((e) => { const x0 = Math.max(0, e.x), y0 = Math.max(0, e.y), x1 = Math.min(canvas.width, e.x + e.w), y1 = Math.min(canvas.height, e.y + e.h); return { ...e, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; })
        .filter((e) => e.w >= 10 && e.h >= 10));
      let hot = null;
      const paint = () => {
        g.clearRect(0, 0, cv.width, cv.height);
        g.drawImage(canvas, 0, 0, cv.width, cv.height);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, cv.width, cv.height);
        if (hot) {
          const x = hot.x * k, y = hot.y * k, w = hot.w * k, hh = hot.h * k;
          g.drawImage(canvas, hot.x, hot.y, hot.w, hot.h, x, y, w, hh);
          g.strokeStyle = '#2f7df6'; g.lineWidth = 3; g.strokeRect(x, y, w, hh);
        }
      };
      const at = (e) => {
        const r = cv.getBoundingClientRect();
        const px = (e.clientX - r.left) / k, py = (e.clientY - r.top) / k;
        let best = null, ba = Infinity;
        items.forEach((it) => { if (px >= it.x && py >= it.y && px <= it.x + it.w && py <= it.y + it.h && it.w * it.h <= ba) { ba = it.w * it.h; best = it; } });
        return best;
      };
      paint();
      const finish = (it) => {
        window.removeEventListener('keydown', onKey, true); ov.remove();
        if (!it) { resolve(null); return; }
        const out = U.makeCanvas(it.w, it.h); out.getContext('2d').drawImage(canvas, -it.x, -it.y); resolve(out);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); } };
      window.addEventListener('keydown', onKey, true);
      cv.addEventListener('pointermove', (e) => { hot = at(e); paint(); });
      cv.addEventListener('click', (e) => finish(at(e)));
    });
  }

  // ---------- scrolling capture ----------
  function gray(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const g = new Float32Array(c.width * c.height);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    return g;
  }

  // how far did the content move up between two frames?  A band from the middle of the previous frame
  // (away from sticky headers / footers) is searched for in the next frame.
  function findShift(prev, cur) {
    const W = prev.width, H = prev.height;
    const gp = gray(prev), gc = gray(cur);
    const bandH = Math.max(24, Math.round(H * 0.2));
    const colStep = Math.max(1, Math.floor(W / 220));
    const XE = W > 300 ? W - Math.round(24 * (window.devicePixelRatio || 1)) : W; // scroll bar columns move between frames
    let best = null;
    for (const f of [0.6, 0.42, 0.74]) {
      const top = Math.round(H * f);
      if (top + bandH > H) continue;
      // texture check: a flat band cannot be matched
      let mean = 0, n = 0;
      for (let y = top; y < top + bandH; y += 2) for (let x = 0; x < XE; x += colStep) { mean += gp[y * W + x]; n++; }
      mean /= n;
      let v = 0;
      for (let y = top; y < top + bandH; y += 2) for (let x = 0; x < XE; x += colStep) { const d = gp[y * W + x] - mean; v += d * d; }
      if (Math.sqrt(v / n) < 6) continue;
      let bc = Infinity, bs = -1;
      for (let y = 0; y <= top - 3; y++) {
        let cost = 0, m = 0;
        for (let yy = 0; yy < bandH; yy += 2) {
          const pi = (top + yy) * W, ci = (y + yy) * W;
          for (let x = 0; x < XE; x += colStep) { cost += Math.abs(gp[pi + x] - gc[ci + x]); m++; }
          if (cost / m > bc * 1.5 && yy > 8) break;
        }
        cost /= m;
        if (cost < bc) { bc = cost; bs = y; }
      }
      const shift = top - bs;
      if (bs >= 0 && shift >= 1 && bc < 14 && (!best || bc < best.cost)) best = { s: shift, cost: bc };
      if (best && best.cost < 3) break;
    }
    return best || { s: -1, cost: 999 };
  }

  // Frames overlap. Each frame contributes only the middle part of its overlap with its neighbours, so
  // sticky headers / footers and window edges (which sit at the top / bottom of every frame) never end up
  // inside the result and no seam lines appear.
  function stitch(frames) {
    if (frames.length === 1) return frames[0];
    const H = frames[0].height, W = frames[0].width;
    const offs = [0], found = [];
    const shifts = [];
    for (let i = 1; i < frames.length; i++) { const r = findShift(frames[i - 1], frames[i]); shifts.push(r); if (r.s > 0 && r.cost < 8) found.push(r.s); }
    found.sort((a, b) => a - b);
    const typical = found.length ? found[found.length >> 1] : Math.round(H * 0.7); // when a pair cannot be matched, assume the usual step
    for (let i = 1; i < frames.length; i++) offs.push(offs[i - 1] + (shifts[i - 1].s > 0 ? shifts[i - 1].s : typical));
    const total = offs[offs.length - 1] + frames[frames.length - 1].height;
    // a scroll bar changes from frame to frame while the page matches: cut it away so the result is one clean picture
    let sbw = 0;
    if (W > 300) {
      const strip = Math.round(18 * (window.devicePixelRatio || 1));
      const gp = gray(frames[0]), gc = gray(frames[1]), s = offs[1];
      if (s > 0 && s < H - 40) {
        let dm = 0, nm = 0, ds = 0, ns = 0;
        for (let y = s; y < H; y += 3) for (let x = 0; x < W; x += 2) {
          const d = Math.abs(gp[y * W + x] - gc[(y - s) * W + x]);
          if (x >= W - strip) { ds += d; ns++; } else if (x < W - strip - 4) { dm += d; nm++; }
        }
        if (nm && ns && dm / nm < 6 && ds / ns > 9) sbw = strip;
      }
    }
    const OW = W - sbw;
    const out = U.makeCanvas(OW, total);
    const g = out.getContext('2d');
    // boundary between frame i-1 and frame i: middle of their overlap; sticky headers / footers and window edges never end up in the result
    const B = [0];
    for (let i = 1; i < frames.length; i++) {
      const endPrev = offs[i - 1] + frames[i - 1].height;
      B.push(Math.round((offs[i] + endPrev) / 2));
    }
    B.push(total);
    frames.forEach((f, i) => {
      const y0 = B[i], y1 = B[i + 1];
      if (y1 <= y0) return;
      g.drawImage(f, 0, y0 - offs[i], OW, y1 - y0, 0, y0, OW, y1 - y0);
    });
    return out;
  }

  // ---------- main entry ----------
  async function run() {
    if (!needWindows()) return;
    try {
      let win = null;
      if (st.mode === 'window' || st.mode === 'windowpart' || st.mode === 'scroll') {
        const list = await listWindows();
        win = await pickWindow(list);
        if (!win) return;
      }
      // the capture helper brings the chosen window to the front, so the app only needs to get out of the way for
      // full screen / region / desktop shots; other windows are never minimised or moved
      const needHide = st.mode === 'full' || st.mode === 'region';
      if (st.hide && needHide) { await PV.api.minimize(); await sleep(550); }
      if (st.delay > 0 && st.mode !== 'desktop') await sleep(st.delay * 1000);
      let result = null, partRect = null, elements = [], cancelled = false;
      try {
        if (st.mode === 'full' || st.mode === 'region') result = await grabScreen();
        else if (st.mode === 'desktop') result = await grabDesktop(st.delay);
        else if (st.mode === 'window') result = (await grabWindow(win.hwnd)).canvas;
        else if (st.mode === 'windowpart') {
          const gw = await grabWindow(win.hwnd);
          result = gw.canvas; partRect = gw.rect;
          if (!win.desktop) {
            try {
              const txt = await ps(['elements', win.hwnd]);
              elements = txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split('|'); return { x: +p[0], y: +p[1], w: +p[2], h: +p[3], type: p[4], name: p[5] || '' }; });
            } catch (e) { elements = []; }
          }
        } else if (st.mode === 'scroll') {
          const prefix = U.join(await PV.api.tempDir(), 'pv_scr_' + Date.now());
          const r = (await ps(['scrollcap', win.hwnd, prefix, t('scroll_notice')])).trim().split('|');
          const n = +r[1] || 0;
          if (r[0] === 'ESC' || !n) { cancelled = true; }
          else {
            const frames = [];
            for (let i = 0; i < n; i++) frames.push((await PV.api.loadCanvas(prefix + '_' + String(i).padStart(3, '0') + '.png')).canvas);
            result = stitch(frames);
          }
        }
      } finally { await PV.api.restoreWindow(); }
      if (cancelled || !result) return;
      if (st.mode === 'windowpart' && elements.length) {
        await sleep(200);
        result = await selectElement(result, partRect, elements);
        if (!result) return;
      } else if (st.mode === 'region' || st.mode === 'windowpart') {
        await sleep(200);
        result = await selectRegion(result);
        if (!result) return;
      }
      PV.app.openCanvas(result, t('capture_name'));
    } catch (e) {
      await PV.api.restoreWindow();
      PV.ui.message(t('capture_failed') + '\n' + String(e.message || e));
    }
  }

  C.panel = () => {
    const root = h('div', { class: 'panelcol' });
    const modes = [['full', 'screen', 'cap_full'], ['desktop', 'image', 'cap_desktop'], ['region', 'select', 'cap_region'], ['window', 'pc', 'cap_window'], ['windowpart', 'crop', 'cap_windowpart'], ['scroll', 'movedown', 'cap_scroll']];
    const box = h('div', { class: 'capmodes' }, modes.map(([id, icon, key]) => h('button', {
      type: 'button', class: 'capmode' + (st.mode === id ? ' on' : ''), onclick: (e) => { st.mode = id; box.querySelectorAll('.capmode').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); hint.textContent = t(key + '_hint'); },
    }, ui().icon(icon, 28), h('span', null, t(key)))));
    const hint = h('div', { class: 'hint' }, t('cap_' + (st.mode === 'windowpart' ? 'windowpart' : st.mode) + '_hint'));
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('capture_type')), box, hint));
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('options')),
      ui().slider({ label: t('delay_seconds'), min: 0, max: 10, value: st.delay, unit: 's', onInput: (v) => { st.delay = v; } }).el,
      ui().check({ label: t('hide_app_capture'), value: st.hide, onChange: (v) => { st.hide = v; } }).el));
    root.appendChild(h('div', { class: 'applyrow' }, ui().btn({ label: t('take_capture'), icon: 'camera', cls: 'primary', onClick: run })));
    if (!PV.api.inTauri) root.appendChild(h('div', { class: 'hint' }, t('windows_only')));
    return root;
  };

  // ---------- scanner / camera ----------
  C.importFrom = async (kind) => {
    if (!needWindows()) return;
    try {
      const dest = U.join(await PV.api.tempDir(), 'pv_scan_' + Date.now());
      const r = await PV.api.runPs('wia', [kind, dest]);
      if (r === 'CANCEL') return;
      if (r.startsWith('ERROR:')) { PV.ui.message(t(kind === 'camera' ? 'camera_failed' : 'scanner_failed') + '\n' + r.replace(/^ERROR:\s*/, '')); return; }
      const path = r.split('|')[1];
      const { canvas } = await PV.api.loadCanvas(path);
      PV.app.openCanvas(canvas, t(kind === 'camera' ? 'camera_name' : 'scan_name'));
    } catch (e) { PV.ui.message(String(e.message || e)); }
  };

  C._stitch = stitch;
  PV.capture = C;
})();
