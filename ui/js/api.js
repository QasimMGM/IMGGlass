// Bridge to the Rust side (Tauri). Every function here is async.
(function () {
  const T = window.__TAURI__;
  const inTauri = !!(T && T.core && T.core.invoke);
  const U = PV.util;
  const invoke = (cmd, args, opts) => {
    if (!inTauri) return Promise.reject(new Error('Tauri not available'));
    return T.core.invoke(cmd, args, opts);
  };

  const A = {
    inTauri,
    fileUrl: (p) => (inTauri ? T.core.convertFileSrc(p) : p),

    launchArgs: () => invoke('get_launch_args').catch(() => []),
    listDir: (path) => invoke('list_dir', { path }),
    listDrives: () => invoke('list_drives').catch(() => []),
    fileInfo: (path) => invoke('file_info', { path }),
    readThumb: async (path) => { try { const b = await invoke('read_thumb', { path }); return b ? new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer || b) : null; } catch (e) { return null; } },
    // reduced-size decode done in Rust (JPEG only); resolves to an upright canvas, or null when not possible
    readPreview: async (path, w, h) => {
      try {
        const buf = await invoke('read_preview', { path, maxW: Math.round(w), maxH: Math.round(h) });
        if (!buf) return null;
        const ab = buf instanceof ArrayBuffer ? buf : (buf.buffer || new Uint8Array(buf).buffer);
        const dv = new DataView(ab);
        const pw = dv.getUint32(0, true), ph = dv.getUint32(4, true), o = dv.getUint32(8, true);
        if (!pw || !ph || ab.byteLength < 12 + pw * ph * 4) return null;
        const src = U.makeCanvas(pw, ph);
        src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(ab, 12, pw * ph * 4), pw, ph), 0, 0);
        if (!(o >= 2 && o <= 8)) return src;
        const sw = o >= 5;
        const dst = U.makeCanvas(sw ? ph : pw, sw ? pw : ph);
        const x = dst.getContext('2d');
        const M = { 2: [-1, 0, 0, 1, pw, 0], 3: [-1, 0, 0, -1, pw, ph], 4: [1, 0, 0, -1, 0, ph], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, ph, 0], 7: [0, -1, -1, 0, ph, pw], 8: [0, -1, 1, 0, 0, pw] }[o];
        x.setTransform(...M);
        x.drawImage(src, 0, 0);
        return dst;
      } catch (e) { return null; }
    },
    readExif: (path) => invoke('read_exif', { path }).catch(() => []),
    createDir: (path) => invoke('create_dir', { path }),
    renamePath: (from, to) => invoke('rename_path', { from, to }),
    copyPaths: (paths, dest, moveFiles) => invoke('copy_paths', { paths, dest, moveFiles: !!moveFiles }),
    copyContents: (src, dest) => invoke('copy_contents', { src, dest }),
    deletePaths: (paths) => invoke('delete_paths', { paths }),
    openSystem: (target) => invoke('open_system', { target }),
    openFolder: (path) => invoke('open_folder', { path }),

    async readBytes(path) {
      const buf = await invoke('read_file', { path });
      return new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer || buf);
    },
    async writeBytes(path, bytes) {
      const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      return invoke('write_file', data, { headers: { 'x-path': encodeURIComponent(path) } });
    },

    async tempDir() {
      try { return await T.path.tempDir(); } catch (e) { return ''; }
    },
    // Runs one of the built-in Windows PowerShell helper scripts (ocr, capture, wia). Returns its text output.
    runPs: (script, args) => invoke('run_ps', { script, args: (args || []).map(String) }),
    async writeText(path, text) { return A.writeBytes(path, new TextEncoder().encode(text)); },

    // Load an image file into a canvas
    async loadCanvas(path) {
      const t0 = performance.now();
      const bytes = await A.readBytes(path);
      const t1 = performance.now();
      const ext = U.extname(path);
      const special = await PV.codecs.decodeBytes(bytes, ext);
      let canvas = special;
      if (!canvas) canvas = await U.decodeToCanvas(bytes, U.MIME[ext] || 'image/png');
      const t2 = performance.now();
      const tm = { read: Math.round(t1 - t0), decode: Math.round(t2 - t1), mb: +(bytes.length / 1048576).toFixed(1), px: canvas.width + 'x' + canvas.height };
      PV.lastTiming = tm;
      return { canvas, size: bytes.length, timing: tm };
    },

    // ---- standard folders ----
    async dirs() {
      const out = {};
      try {
        const P = T.path;
        const get = async (k, f) => { try { out[k] = await P[f](); } catch (e) { /* ignore */ } };
        await Promise.all([
          get('home', 'homeDir'), get('documents', 'documentDir'), get('pictures', 'pictureDir'),
          get('desktop', 'desktopDir'), get('downloads', 'downloadDir'),
        ]);
      } catch (e) { /* not in Tauri */ }
      return out;
    },

    // ---- dialogs ----
    async pickFiles({ multiple = true, images = true } = {}) {
      if (inTauri && T.dialog) {
        const r = await T.dialog.open({
          multiple,
          filters: images ? [{ name: 'Images', extensions: U.IMAGE_EXTS }] : undefined,
        });
        if (!r) return [];
        return Array.isArray(r) ? r : [r];
      }
      return [];
    },
    async pickFolder(defaultPath) {
      if (inTauri && T.dialog) {
        const r = await T.dialog.open({ directory: true, multiple: false, defaultPath: defaultPath || undefined });
        return r || null;
      }
      return null;
    },
    async saveDialog({ defaultPath, ext }) {
      if (inTauri && T.dialog) {
        return (await T.dialog.save({
          defaultPath,
          filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
        })) || null;
      }
      return null;
    },

    // ---- window ----
    async setFullscreen(on) {
      try {
        if (inTauri && T.window) await T.window.getCurrentWindow().setFullscreen(!!on);
        else if (on) await document.documentElement.requestFullscreen();
        else if (document.fullscreenElement) await document.exitFullscreen();
      } catch (e) { console.warn(e); }
    },
    // remembers the window size (never the position): the window always opens centred
    async restoreWindowSize(w, h) {
      try {
        if (!inTauri || !T.window || !w || !h) return;
        const win = T.window.getCurrentWindow();
        w = Math.min(w, screen.availWidth); h = Math.min(h, screen.availHeight);
        await win.setSize(new T.window.LogicalSize(Math.max(900, w), Math.max(600, h)));
        await win.center();
      } catch (e) { console.warn(e); }
    },
    // the window starts hidden and is shown once its size is restored and the screen is ready (no jump)
    async showWindow() { try { if (inTauri && T.window) await T.window.getCurrentWindow().show(); } catch (e) { /* ignore */ } },
    tauriWindow() { return inTauri && T.window ? T.window.getCurrentWindow() : null; },
    async toggleMaximize() { try { if (inTauri && T.window) await T.window.getCurrentWindow().toggleMaximize(); } catch (e) { /* ignore */ } },
    async isMaximized() { try { if (inTauri && T.window) return await T.window.getCurrentWindow().isMaximized(); } catch (e) { /* ignore */ } return false; },
    async closeWindow() { try { if (inTauri && T.window) await T.window.getCurrentWindow().close(); else window.close(); } catch (e) { window.close(); } },
    onResized(cb) { try { if (inTauri && T.window) T.window.getCurrentWindow().onResized(cb); } catch (e) { /* ignore */ } },
    async minimize() { try { if (inTauri && T.window) await T.window.getCurrentWindow().minimize(); } catch (e) { /* ignore */ } },
    async restoreWindow() {
      try {
        if (inTauri && T.window) { const w = T.window.getCurrentWindow(); await w.unminimize(); await w.show(); await w.setFocus(); }
      } catch (e) { /* ignore */ }
    },
    onCloseRequested(cb) {
      try { if (inTauri && T.window) T.window.getCurrentWindow().onCloseRequested(cb); } catch (e) { /* ignore */ }
    },
    async destroyWindow() { try { await T.window.getCurrentWindow().destroy(); } catch (e) { window.close(); } },
    async setTitle(title) {
      document.title = title;
      try { if (inTauri && T.window) await T.window.getCurrentWindow().setTitle(title); } catch (e) { /* ignore */ }
    },
    onFileDrop(cb) {
      if (!inTauri || !T.event) return;
      T.event.listen('tauri://drag-drop', (e) => {
        const paths = (e.payload && e.payload.paths) || [];
        if (paths.length) cb(paths);
      });
    },
  };

  PV.api = A;
})();
