// The main image canvas: drawing, zoom, pan and forwarding pointer events to the active tool
(function () {
  const U = PV.util;
  const O = PV.objs;
  const V = { canvas: null, ctx: null, dpr: 1, spaceDown: false, compare: null, preview: null };
  let panning = null;
  let toolDrag = false;
  const checker = (() => {
    const c = U.makeCanvas(16, 16);
    const g = c.getContext('2d');
    g.fillStyle = '#2a303d'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#343b4a'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8);
    return c;
  })();
  let maskCache = { mask: null, tint: null, edge: null };

  const doc = () => PV.state.cur;

  V.init = function (canvas) {
    V.canvas = canvas;
    V.ctx = canvas.getContext('2d');
    V.requestRender = U.raf(V.render);
    new ResizeObserver(() => { V.resize(); }).observe(canvas.parentElement);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', () => { if (PV.state.pick) PV.ui.mag.hide(); });
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDbl);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { V.spaceDown = true; } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') V.spaceDown = false; });
    PV.bus.on('maskchanged', () => V.requestRender());
    PV.bus.on('docchanged', () => V.requestRender());
  };

  // colour of the picture (pixels + objects) at an image position
  V.sample = (x, y) => {
    const d = doc();
    const c = U.makeCanvas(1, 1);
    const g = c.getContext('2d');
    g.translate(-Math.floor(x), -Math.floor(y));
    g.drawImage(d.base, 0, 0);
    O.renderAll(g, d.objects, 1);
    const p = g.getImageData(0, 0, 1, 1).data;
    return U.rgbToHex(p[0], p[1], p[2]);
  };

  V.size = () => ({ w: V.canvas.clientWidth, h: V.canvas.clientHeight });

  V.resize = function () {
    const c = V.canvas;
    if (!c || !c.parentElement) return;
    V.dpr = window.devicePixelRatio || 1;
    const w = c.parentElement.clientWidth, h = c.parentElement.clientHeight;
    if (w < 2 || h < 2) return;
    c.style.width = w + 'px'; c.style.height = h + 'px';
    c.width = Math.round(w * V.dpr); c.height = Math.round(h * V.dpr);
    const d = doc();
    if (d && d.fit) V.fitToWindow(d, false);
    V.render();
  };

  V.toImage = (e) => {
    const d = doc();
    const r = V.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { x: (sx - d.px) / d.zoom, y: (sy - d.py) / d.zoom, sx, sy };
  };

  V.fitToWindow = function (d, render = true) {
    d = d || doc();
    if (!d) return;
    const { w, h } = V.size();
    if (!w || !h) return;
    const pad = 8;
    d.zoom = Math.min((w - pad) / d.w, (h - pad) / d.h, 1);
    d.px = (w - d.w * d.zoom) / 2;
    d.py = (h - d.h * d.zoom) / 2;
    d.fit = true;
    PV.bus.emit('zoomchanged', d);
    if (render) V.requestRender();
  };

  V.actualSize = function () { const d = doc(); if (d) V.setZoom(1); };

  V.setZoom = function (z, cx, cy) {
    const d = doc();
    if (!d) return;
    const { w, h } = V.size();
    if (cx === undefined) { cx = w / 2; cy = h / 2; }
    z = U.clamp(z, 0.02, 32);
    const k = z / d.zoom;
    d.px = cx - (cx - d.px) * k;
    d.py = cy - (cy - d.py) * k;
    d.zoom = z;
    d.fit = false;
    V.constrain(d);
    PV.bus.emit('zoomchanged', d);
    V.requestRender();
  };

  V.zoomBy = (f) => { const d = doc(); if (d) V.setZoom(d.zoom * f); };

  V.constrain = function (d) {
    const { w, h } = V.size();
    const iw = d.w * d.zoom, ih = d.h * d.zoom;
    if (iw <= w) d.px = (w - iw) / 2; else d.px = U.clamp(d.px, w - iw - 60, 60);
    if (ih <= h) d.py = (h - ih) / 2; else d.py = U.clamp(d.py, h - ih - 60, 60);
  };

  // ---------- mask overlay (tint + marching ants) ----------
  let antsCache = null;
  const antsPattern = (() => {
    const c = U.makeCanvas(16, 16);
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#000000';
    // diagonal stripes, 4px wide
    for (let i = -16; i < 32; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 4, 0); g.lineTo(i + 4 - 16, 16); g.lineTo(i - 16, 16); g.closePath(); g.fill(); }
    return c;
  })();

  function maskOverlay(d) {
    if (!d.mask) return null;
    if (maskCache.mask === d.mask) return maskCache;
    const w = d.w, h = d.h;
    const tint = U.makeCanvas(w, h);
    const tc = tint.getContext('2d');
    tc.fillStyle = 'rgba(47,125,246,0.18)';
    tc.fillRect(0, 0, w, h);
    tc.globalCompositeOperation = 'destination-in';
    tc.drawImage(d.mask, 0, 0);
    maskCache = { mask: d.mask, tint };
    antsCache = null;
    return maskCache;
  }

  // The outline of the selection is rebuilt at screen resolution (1 px wide) whenever the view changes,
  // and filled with moving black/white stripes ("marching ants").
  function drawAnts(ctx, d, mo) {
    const c = V.canvas;
    const W = c.width, H = c.height;
    const k = d.zoom * V.dpr, ox = d.px * V.dpr, oy = d.py * V.dpr;
    const key = [mo.mask, W, H, k, ox, oy].join('|');
    if (!antsCache || antsCache.key !== key) {
      const tmp = U.makeCanvas(W, H);
      const tg = tmp.getContext('2d');
      tg.imageSmoothingEnabled = k < 1;
      tg.drawImage(d.mask, ox, oy, d.w * k, d.h * k);
      const src = tg.getImageData(0, 0, W, H).data;
      const out = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4 + 3;
          const on = src[i] > 127;
          if (on !== (x + 1 < W && src[i + 4] > 127) || on !== (y + 1 < H && src[i + W * 4] > 127)) out[i] = 255;
        }
      }
      const edge = U.makeCanvas(W, H);
      edge.getContext('2d').putImageData(new ImageData(out, W, H), 0, 0);
      antsCache = { key, edge, work: U.makeCanvas(W, H) };
    }
    const wg = antsCache.work.getContext('2d');
    wg.setTransform(1, 0, 0, 1, 0, 0);
    wg.globalCompositeOperation = 'copy';
    wg.drawImage(antsCache.edge, 0, 0);
    wg.globalCompositeOperation = 'source-in';
    const off = Math.floor(Date.now() / 90) % 16;
    wg.fillStyle = wg.createPattern(antsPattern, 'repeat');
    wg.translate(off, 0);
    wg.fillRect(-off, 0, W, H);
    wg.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(antsCache.work, 0, 0);
    ctx.restore();
  }

  // keep the ants moving while a selection exists
  setInterval(() => {
    const d = doc();
    if (d && d.mask && !document.hidden && PV.state.mode === 'view') V.requestRender();
  }, 110);

  // ---------- render ----------
  V.render = function () {
    if (PV.inlineEdit) PV.inlineEdit.place();
    const c = V.canvas;
    if (!c) return;
    const ctx = V.ctx;
    const dpr = V.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    // fast preview shown while the next picture is still loading (arrow keys held down)
    if (V.pending) {
      const pc = V.pending.canvas, cw = c.width / dpr, ch = c.height / dpr;
      const z = Math.min(cw / pc.width, ch / pc.height, 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(pc, (cw - pc.width * z) / 2, (ch - pc.height * z) / 2, pc.width * z, pc.height * z);
      return;
    }
    const d = doc();
    if (!d) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const z = d.zoom;
    ctx.save();
    ctx.translate(d.px, d.py);
    // checkerboard behind transparent pixels
    ctx.fillStyle = ctx.createPattern(checker, 'repeat');
    ctx.fillRect(0, 0, d.w * z, d.h * z);
    ctx.scale(z, z);
    ctx.imageSmoothingEnabled = z < 2.5;
    ctx.imageSmoothingQuality = 'high';
    const curTool = PV.tools && PV.tools.current();
    const ownPreview = !!(curTool && curTool.previewActive && curTool.previewActive(d));
    const after = V.preview && V.preview.doc === d ? V.preview.canvas : d.base;
    if (ownPreview) { /* the tool draws its own preview in drawOverlay */ }
    else if (V.compare && V.preview && V.preview.doc === d) {
      const split = V.compare.pos * d.w;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, split, d.h); ctx.clip();
      ctx.drawImage(d.base, 0, 0, d.w, d.h);
      ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.rect(split, 0, d.w - split, d.h); ctx.clip();
      ctx.drawImage(after, 0, 0, d.w, d.h);
      ctx.restore();
    } else {
      ctx.drawImage(after, 0, 0, d.w, d.h);
    }
    if (!ownPreview) O.renderAll(ctx, d.objects, z * dpr);
    const mo = ownPreview ? null : maskOverlay(d);
    if (mo) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(mo.tint, 0, 0);
    }
    if (V.compare && V.preview && V.preview.doc === d) {
      const x = V.compare.pos * d.w;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1 / z, 0, 2 / z, d.h);
      ctx.beginPath();
      ctx.arc(x, d.h / 2, 14 / z, 0, Math.PI * 2);
      ctx.fillStyle = '#2f7df6'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / z; ctx.stroke();
    }
    const tool = PV.tools && PV.tools.current();
    if (tool && tool.drawOverlay) tool.drawOverlay(ctx, d, z);
    ctx.restore();
    if (mo) drawAnts(ctx, d, mo);
  };

  // ---------- pointer handling ----------
  // eyedropper-shaped mouse cursor (tip of the dropper is the hotspot)
  V.eyeCursor = () => {
    const d = '<path d="M20 4a2.8 2.8 0 0 0-4 0l-3 3-1-1-2 2 8 8 2-2-1-1 3-3a2.8 2.8 0 0 0 0-4zM12 9L4 17v3h3l8-8"/>';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="3.6">${d}</g><g stroke="#111" stroke-width="1.8">${d}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 17, crosshair`;
  };

  function onDown(e) {
    const d = doc();
    if (!d || V.pending) return;
    V.canvas.setPointerCapture(e.pointerId);
    const pt = V.toImage(e);
    if (PV.state.pick) {
      // the eyedropper stays active; right button (or pressing its icon again / Esc) turns it off
      const pk = PV.state.pick;
      if (e.button === 2) { if (pk.end) pk.end(); else PV.state.pick = null; return; }
      if (e.button === 0) { pk.cb(V.sample(pt.x, pt.y)); return; }
    }
    if (e.button === 1 || (e.button === 0 && V.spaceDown)) {
      panning = { x: e.clientX, y: e.clientY, px: d.px, py: d.py };
      return;
    }
    if (V.compare && V.preview && V.preview.doc === d && e.button === 0 && Math.abs(pt.x - V.compare.pos * d.w) < 18 / d.zoom) {
      toolDrag = 'compare';
      return;
    }
    const tool = PV.tools.current();
    if (tool && tool.pointerDown && tool.pointerDown(pt, e) !== false) { toolDrag = true; return; }
    if (e.button === 0 || e.button === 2) panning = { x: e.clientX, y: e.clientY, px: d.px, py: d.py };
  }

  function onMove(e) {
    const d = doc();
    if (!d) return;
    if (panning) {
      d.px = panning.px + (e.clientX - panning.x);
      d.py = panning.py + (e.clientY - panning.y);
      d.fit = false;
      V.constrain(d);
      V.requestRender();
      return;
    }
    const pt = V.toImage(e);
    if (toolDrag === 'compare') {
      V.compare.pos = U.clamp(pt.x / d.w, 0, 1);
      V.requestRender();
      return;
    }
    const tool = PV.tools.current();
    if (PV.state.pick) { V.canvas.style.cursor = V.eyeCursor(); const r = V.canvas.getBoundingClientRect(); PV.ui.mag.show(V.canvas, (e.clientX - r.left) * V.canvas.width / r.width, (e.clientY - r.top) * V.canvas.height / r.height, e.clientX, e.clientY); }
    else if (toolDrag && tool && tool.pointerMove) tool.pointerMove(pt, e);
    else if (tool && tool.hover) tool.hover(pt, e);
    else V.canvas.style.cursor = panning ? 'grabbing' : (tool && tool.cursor ? tool.cursor : 'grab');
    PV.bus.emit('pointer', pt);
  }

  function onUp(e) {
    const d = doc();
    if (!d) return;
    const pt = V.toImage(e);
    if (panning) { panning = null; return; }
    if (toolDrag === 'compare') { toolDrag = false; return; }
    if (toolDrag) {
      toolDrag = false;
      const tool = PV.tools.current();
      if (tool && tool.pointerUp) tool.pointerUp(pt, e);
    }
  }

  function onWheel(e) {
    const d = doc();
    if (!d) return;
    e.preventDefault();
    const tl = PV.tools.current();
    if (PV.oe && PV.oe.imgWheel && PV.oe.imgWheel(e, V.toImage(e))) return;
    if (tl && tl.wheel && tl.wheel(e)) return;
    const r = V.canvas.getBoundingClientRect();
    const f = Math.exp(-e.deltaY * 0.0015);
    V.setZoom(d.zoom * f, e.clientX - r.left, e.clientY - r.top);
  }

  function onDbl(e) {
    const tool = PV.tools.current();
    if (tool && tool.dblClick) { tool.dblClick(V.toImage(e), e); return; }
    if (PV.oe && doc() && doc().objects.length && PV.oe.dblClick(V.toImage(e), e)) return;
    if (!tool) PV.app.setMode('browse');
  }

  PV.viewer = V;
})();
