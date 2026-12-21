// A document = one open image with its edits, objects, selection and undo history
(function () {
  const U = PV.util;
  const O = PV.objs;
  const MAX_HISTORY_PIXELS = 160e6;

  class Doc {
    constructor({ path = null, name = 'Untitled', canvas, fileSize = 0 }) {
      this.id = U.uid();
      this.path = path;
      this.name = name;
      this.base = canvas;
      this.objects = [];
      this.sel = [];          // selected object ids
      this.mask = null;       // selection: canvas (alpha = selected) or null
      this.fileSize = fileSize;
      this.dirty = false;
      this.zoom = 1;
      this.fit = true;
      this.px = 0;
      this.py = 0;
      this.history = [];
      this.hi = -1;
      this.commit('open', true);
      const fix = () => setTimeout(() => this._lazyOpen(), 40);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fix); else fix();
    }

    // The first history step shares the freshly opened pixels; its private copy is made a moment later,
    // after the picture is on screen (opening a big photo no longer waits for a full-size copy).
    _lazyOpen() {
      const first = this.history[0];
      if (!first || first.canvas !== this.base || this._lazyDone) return;
      this._lazyDone = true;
      first.canvas = U.copyCanvas(this.base);
    }

    get w() { return this.base.width; }
    get h() { return this.base.height; }

    snapshot() { return { canvas: U.copyCanvas(this.base), objects: O.cloneAll(this.objects), mask: this.mask || null }; }

    commit(label, initial, shareWithPrevious) {
      if (!initial) this._lazyOpen();
      if (!initial && !shareWithPrevious) this.dirty = true;
      this.history.length = this.hi + 1;
      const prev = this.history[this.hi];
      // selection-only steps reuse the pixels/objects of the previous step (history entries are never modified)
      const snap = shareWithPrevious && prev ? { canvas: prev.canvas, objects: prev.objects, mask: this.mask || null }
        : initial ? { canvas: this.base, objects: O.cloneAll(this.objects), mask: this.mask || null, lazy: true } : this.snapshot();
      this.history.push(Object.assign({ label }, snap));
      this.hi = this.history.length - 1;
      const total = () => { const seen = new Set(); let n = 0; this.history.forEach((s) => { if (!seen.has(s.canvas)) { seen.add(s.canvas); n += s.canvas.width * s.canvas.height; } }); return n; };
      while (this.history.length > 2 && (total() > MAX_HISTORY_PIXELS || this.history.length > (PV.settings.data.undoLimit || 50))) {
        this.history.shift();
        this.hi--;
      }
      PV.bus.emit('history', this);
    }

    // record a selection change as an undoable step
    commitMask(label) {
      const last = this.history[this.hi];
      if (last && (last.mask || null) === (this.mask || null)) return;
      this.commit(label || 'selection', false, true);
    }

    canUndo() { return this.hi > 0; }
    canRedo() { return this.hi < this.history.length - 1; }

    restore(i) {
      this._lazyOpen();
      const s = this.history[i];
      const old = this.history[this.hi];
      this.hi = i;
      this.base = U.copyCanvas(s.canvas);
      this.objects = O.cloneAll(s.objects);
      this.mask = s.mask || null;
      this.sel = this.sel.filter((id) => this.objects.some((o) => o.id === id));
      if (!old || old.canvas !== s.canvas || old.objects !== s.objects) this.dirty = true;
      PV.bus.emit('history', this);
      PV.bus.emit('maskchanged', this);
      PV.bus.emit('docchanged', this);
    }
    undo() { if (this.canUndo()) this.restore(this.hi - 1); }
    redo() { if (this.canRedo()) this.restore(this.hi + 1); }

    // Burn all objects into the pixels (used before geometry edits and when saving)
    flatten() {
      if (!this.objects.length) return;
      const ctx = this.base.getContext('2d');
      O.renderAll(ctx, this.objects, 1);
      this.objects = [];
      this.sel = [];
    }

    // New canvas with pixels + objects
    composite() {
      const c = U.copyCanvas(this.base);
      O.renderAll(c.getContext('2d'), this.objects, 1);
      return c;
    }

    // Replace the pixels (e.g. after resize/crop). Objects must be flattened first.
    setBase(canvas, label) {
      this.flatten();
      this.base = canvas;
      this.mask = null;
      this.commit(label || 'edit');
      PV.bus.emit('docchanged', this);
    }

    // ---- selection mask ----
    hasMask() { return !!this.mask; }
    maskArray() { return this.mask ? PV.px.maskFromCanvas(this.mask) : null; }
    clearMask(record = true) { this.mask = null; PV.bus.emit('maskchanged', this); if (record) this.commitMask('deselect'); }
    // op: 'new' | 'add' | 'sub'; drawFn paints shape in white on the given 2d ctx
    editMask(op, drawFn) {
      const c = U.makeCanvas(this.w, this.h);
      const ctx = c.getContext('2d');
      if (op !== 'new' && this.mask) ctx.drawImage(this.mask, 0, 0);
      ctx.globalCompositeOperation = op === 'sub' ? 'destination-out' : 'source-over';
      ctx.fillStyle = '#fff';
      drawFn(ctx);
      this.mask = c;
      PV.bus.emit('maskchanged', this);
    }
    setMaskFromArray(arr, op) {
      const c = U.makeCanvas(this.w, this.h);
      const ctx = c.getContext('2d');
      if (op !== 'new' && this.mask) ctx.drawImage(this.mask, 0, 0);
      const t = U.makeCanvas(this.w, this.h);
      const id = t.getContext('2d').createImageData(this.w, this.h);
      for (let i = 0; i < arr.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = arr[i]; }
      t.getContext('2d').putImageData(id, 0, 0);
      ctx.globalCompositeOperation = op === 'sub' ? 'destination-out' : 'source-over';
      ctx.drawImage(t, 0, 0);
      this.mask = c;
      PV.bus.emit('maskchanged', this);
    }
    selectAll() { this.editMask('new', (ctx) => ctx.fillRect(0, 0, this.w, this.h)); this.commitMask('select all'); }
    invertMask() {
      if (!this.mask) { this.selectAll(); return; }
      const c = U.makeCanvas(this.w, this.h);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(this.mask, 0, 0);
      this.mask = c;
      PV.bus.emit('maskchanged', this);
      this.commitMask('invert selection');
    }

    // Apply a pixel function respecting the selection.
    // fn(imageData) mutates in place. Works on a region for speed when selection exists.
    applyPixels(fn) {
      const ctx = this.base.getContext('2d');
      const img = ctx.getImageData(0, 0, this.w, this.h);
      if (!this.mask) { fn(img); ctx.putImageData(img, 0, 0); return; }
      const proc = new ImageData(new Uint8ClampedArray(img.data), this.w, this.h);
      fn(proc);
      PV.px.blendMask(img, proc, this.maskArray());
      ctx.putImageData(img, 0, 0);
    }
  }

  PV.Doc = Doc;
})();
