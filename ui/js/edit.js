// Whole-image operations: rotate, flip, resize, canvas size, crop, trim
(function () {
  const U = PV.util;
  const E = {};

  const prep = (d) => { d.flatten(); return d.base; };
  const fillBg = (ctx, w, h, bg) => {
    if (!bg || bg === 'transparent') return;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  };

  E.rotate90 = (d, clockwise) => {
    const s = prep(d);
    const c = U.makeCanvas(s.height, s.width);
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
    ctx.drawImage(s, -s.width / 2, -s.height / 2);
    d.setBase(c, clockwise ? 'rotate right' : 'rotate left');
  };

  E.flip = (d, horizontal) => {
    const s = prep(d);
    const c = U.makeCanvas(s.width, s.height);
    const ctx = c.getContext('2d');
    if (horizontal) { ctx.translate(s.width, 0); ctx.scale(-1, 1); } else { ctx.translate(0, s.height); ctx.scale(1, -1); }
    ctx.drawImage(s, 0, 0);
    d.setBase(c, horizontal ? 'flip horizontal' : 'flip vertical');
  };

  // Rotate by any angle (degrees, clockwise). Canvas grows to fit.
  E.rotateAngle = (d, deg, bg) => {
    const s = prep(d);
    const a = U.rad(deg);
    const cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    const nw = Math.round(s.width * cs + s.height * sn), nh = Math.round(s.width * sn + s.height * cs);
    const c = U.makeCanvas(nw, nh);
    const ctx = c.getContext('2d');
    fillBg(ctx, nw, nh, bg);
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(nw / 2, nh / 2);
    ctx.rotate(a);
    ctx.drawImage(s, -s.width / 2, -s.height / 2);
    d.setBase(c, 'rotate');
  };

  // mode: 'smooth' | 'pixel' | 'enhance'
  E.resize = (d, w, h, mode = 'smooth') => {
    const s = prep(d);
    w = U.clamp(Math.round(w), 1, 20000); h = U.clamp(Math.round(h), 1, 20000);
    const c = U.resizeCanvas(s, w, h, mode !== 'pixel');
    if (mode === 'enhance' && (w > s.width || h > s.height)) {
      const ctx = c.getContext('2d');
      const img = ctx.getImageData(0, 0, w, h);
      PV.px.sharpen(img, 35, 1);
      ctx.putImageData(img, 0, 0);
    }
    d.setBase(c, 'resize');
  };

  // enlarge with the local AI model (2x or 4x), then fit to the exact requested size
  E.resizeAI = async (d, w, h) => {
    w = U.clamp(Math.round(w), 1, 20000); h = U.clamp(Math.round(h), 1, 20000);
    const s = prep(d), k = Math.max(w / s.width, h / s.height);
    if (k <= 1.02) { E.resize(d, w, h, 'smooth'); return true; }
    const scale = k > 2 ? 4 : 2;
    if (s.width * s.height * scale * scale > 120e6) { PV.ui.message(PV.t('ai_too_big')); return false; }
    const big = await PV.models.work(PV.t('q_ai'), (prog, ctl) => PV.models.upscale(s, scale, prog, ctl));
    if (!big) return false;
    d.setBase(big.width === w && big.height === h ? big : U.resizeCanvas(big, w, h, true), 'resize (AI)');
    return true;
  };

  // anchor: [ax, ay] each 0, .5 or 1
  E.canvasSize = (d, w, h, anchor, bg) => {
    const s = prep(d);
    w = U.clamp(Math.round(w), 1, 20000); h = U.clamp(Math.round(h), 1, 20000);
    const c = U.makeCanvas(w, h);
    const ctx = c.getContext('2d');
    fillBg(ctx, w, h, bg);
    ctx.drawImage(s, Math.round((w - s.width) * anchor[0]), Math.round((h - s.height) * anchor[1]));
    d.setBase(c, 'canvas size');
  };

  // grow (or shrink, with negative values) each side separately
  E.canvasPad = (d, p, bg) => {
    const s = prep(d);
    const w = U.clamp(Math.round(s.width + p.l + p.r), 1, 20000), h = U.clamp(Math.round(s.height + p.t + p.b), 1, 20000);
    const c = U.makeCanvas(w, h);
    const ctx = c.getContext('2d');
    fillBg(ctx, w, h, bg);
    ctx.drawImage(s, Math.round(p.l), Math.round(p.t));
    d.setBase(c, 'canvas size');
  };

  // flips / quarter turns (matrix m = [a, b, c, d]) followed by a free rotation, in one step
  E.orient = (d, o) => {
    const s = prep(d);
    const m = o.m || [1, 0, 0, 1];
    let w = s.width, h = s.height;
    if (m[0] === 0) [w, h] = [h, w];
    const a = U.rad(o.angle || 0), cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    const nw = Math.round(w * cs + h * sn), nh = Math.round(w * sn + h * cs);
    const c = U.makeCanvas(nw, nh);
    const ctx = c.getContext('2d');
    if (o.angle) fillBg(ctx, nw, nh, o.fill);
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(nw / 2, nh / 2);
    ctx.rotate(a);
    ctx.transform(m[0], m[1], m[2], m[3], 0, 0);
    ctx.drawImage(s, -s.width / 2, -s.height / 2);
    d.setBase(c, 'rotate / flip');
  };

  // rect may extend outside the image (the canvas grows and is filled with bg)
  E.crop = (d, r, bg) => {
    const s = prep(d);
    const x = Math.round(r.x), y = Math.round(r.y);
    const w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h));
    const c = U.makeCanvas(w, h);
    const ctx = c.getContext('2d');
    fillBg(ctx, w, h, bg);
    ctx.drawImage(s, -x, -y);
    d.setBase(c, 'crop');
  };

  E.trimRect = (d, mode, tol) => {
    const s = prep(d);
    const img = s.getContext('2d').getImageData(0, 0, s.width, s.height);
    return PV.px.trimBounds(img, mode, tol);
  };

  E.maskBounds = (d) => {
    if (!d.mask) return null;
    const m = d.maskArray();
    const w = d.w, h = d.h;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (m[y * w + x] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };

  PV.edit = E;
})();
