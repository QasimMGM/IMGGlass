// Main application: layout, tabs, modes (view / browse / panel), menus, shortcuts, saving
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const S = PV.settings;
  const ui = () => PV.ui;
  const A = (PV.app = {});
  const $ = (id) => document.getElementById(id);
  const state = PV.state;
  let menuOpen = { explore: true, import: true, export: true };
  let activeMenu = 'explore_pc';
  let slideTimer = null;
  let panelId = '';

  // ======================= documents & tabs =======================
  A.docByPath = (p) => state.docs.find((d) => d.path && d.path.toLowerCase() === p.toLowerCase());

  A.openCanvas = (canvas, name, path = null, fileSize = 0) => {
    const d = new PV.Doc({ canvas, name: name || t('untitled'), path, fileSize });
    if (!path) d.dirty = true;
    state.docs.push(d);
    A.switchDoc(d);
    A.setMode('view');
    return d;
  };

  // new blank canvas: size presets + custom size + background (white / black / transparent / colour)
  A.newCanvas = async () => {
    const ui2 = PV.ui, h2 = PV.ui.h;
    const presets = [['1920×1080 (Full HD)', 1920, 1080], ['1280×720 (HD)', 1280, 720], ['1080×1080', 1080, 1080], ['1080×1920', 1080, 1920], ['3840×2160 (4K)', 3840, 2160], ['A4 (2480×3508)', 2480, 3508], ['A4 ' + t('landscape').toLowerCase() + ' (3508×2480)', 3508, 2480], ['800×600', 800, 600]];
    const last = S.data.newCanvas || { w: 1920, h: 1080, bg: 'white', col: '#ffffff' };
    const wN = ui2.num({ label: t('width'), value: last.w, min: 1, max: 16000 });
    const hN = ui2.num({ label: t('height'), value: last.h, min: 1, max: 16000 });
    const pre = ui2.select({ label: t('canvas_preset'), value: '', options: [{ v: '', l: t('canvas_custom') }].concat(presets.map((p, i) => ({ v: String(i), l: p[0] }))), onChange: (v) => { if (v === '') return; const p = presets[+v]; wN.set(p[1]); hN.set(p[2]); } });
    const bg = ui2.select({ label: t('canvas_bg'), value: last.bg, options: [{ v: 'white', l: t('bg_white') }, { v: 'black', l: t('bg_black') }, { v: 'transparent', l: t('bg_transparent') }, { v: 'color', l: t('bg_color') }], onChange: (v) => { col.el.style.display = v === 'color' ? '' : 'none'; } });
    const col = ui2.color({ label: t('bg_color'), value: last.col, noPick: true });
    col.el.style.display = last.bg === 'color' ? '' : 'none';
    const body = h2('div', { class: 'newcanvas' }, pre.el, wN.el, hN.el, bg.el, col.el);
    const ok = await ui2.modal({ title: t('new_canvas'), body, buttons: [{ v: true, l: t('create'), primary: true }, { v: false, l: t('cancel') }] });
    if (!ok) return;
    const w = Math.max(1, Math.min(16000, Math.round(wN.get() || 1))), hh = Math.max(1, Math.min(16000, Math.round(hN.get() || 1)));
    const bgv = bg.get(), colv = col.get();
    S.data.newCanvas = { w, h: hh, bg: bgv, col: colv }; S.save();
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const x = c.getContext('2d');
    if (bgv !== 'transparent') { x.fillStyle = bgv === 'white' ? '#ffffff' : bgv === 'black' ? '#000000' : colv; x.fillRect(0, 0, w, hh); }
    const d = A.openCanvas(c, t('new_canvas_name'));
    try { PV.tools.select('draw'); } catch (e) { /* ignore */ }
    return d;
  };

  async function loadFolder(path) {
    const dir = U.dirname(path);
    try {
      const list = (await PV.api.listDir(dir)).filter((e) => !e.is_dir && U.isImageExt(e.ext)).sort((a, b) => U.naturalCompare(a.name, b.name));
      state.folder = { dir, files: list.map((e) => e.path) };
      state.folder.index = state.folder.files.findIndex((p) => p.toLowerCase() === path.toLowerCase());
    } catch (e) { state.folder = { dir, files: [path], index: 0 }; }
    if (state.folder.index < 0) { state.folder.files.push(path); state.folder.index = state.folder.files.length - 1; }
  }

  // ---- look-ahead: the next and previous pictures of the folder are decoded in the background ----
  const pre = new Map(); // path -> Promise<{ canvas, size }>
  const preDone = new Set(); // paths whose look-ahead has finished
  const takePreloaded = (path) => {
    const key = path.toLowerCase();
    const p = pre.get(key);
    preDone.delete(key);
    if (p) { pre.delete(key); return p.catch(() => PV.api.loadCanvas(path)); }
    return PV.api.loadCanvas(path);
  };
  let preTimer = null;
  const preloadNeighbours = (dir) => {
    clearTimeout(preTimer);
    preTimer = setTimeout(() => {
      const f = state.folder;
      if (!f || state.mode !== 'view' || f.files.length < 2 || f.index < 0) return;
      const n = f.files.length;
      const dd = dir || 1;
      const at = (k) => f.files[(((f.index + k) % n) + n) % n];
      // two pictures ahead in the direction of travel, one behind
      const want = [at(dd), at(2 * dd), at(-dd)].filter((p, i, a) => p && p !== f.files[f.index] && a.indexOf(p) === i);
      const keep = new Set(want.map((p) => p.toLowerCase()));
      for (const k of [...pre.keys()]) if (!keep.has(k)) { pre.delete(k); preDone.delete(k); }
      // one after another (nearest first) so a fast key press is not delayed by decoding far-away pictures
      let chain = Promise.resolve();
      want.forEach((p) => {
        const k = p.toLowerCase();
        if (pre.has(k) || A.docByPath(p) || PV.codecs.isSpecial(U.extname(p))) return;
        const job = chain.then(() => (pre.get(k) === job ? PV.api.loadCanvas(p) : Promise.reject(new Error('cancelled'))));
        pre.set(k, job);
        job.then(() => { if (pre.get(k) === job) preDone.add(k); }, () => { pre.delete(k); preDone.delete(k); });
        chain = job.catch(() => null);
      });
    }, 250);
  };
  A.preloadNeighbours = preloadNeighbours;

  A.openPath = async (path, opts = {}) => {
    const ex = A.docByPath(path);
    if (ex && !opts.replace) { A.switchDoc(ex); A.setMode('view'); return ex; }
    try {
      const tOpen = performance.now();
      const { canvas, size, timing } = await takePreloaded(path);
      const tWait = Math.round(performance.now() - tOpen);
      const d = new PV.Doc({ canvas, name: U.basename(path), path, fileSize: size });
      if (opts.replace && state.cur) {
        const i = state.docs.indexOf(state.cur);
        state.docs[i] = d;
      } else state.docs.push(d);
      await loadFolder(path);
      A.switchDoc(d);
      A.setMode('view');
      if (false && timing) {
        const msg = t('timing_msg', timing.read, timing.decode, tWait, Math.round(performance.now() - tOpen), timing.mb, timing.px);
        console.log('[IMGGlass timing]', msg);
        PV.ui.toast(msg);
      }
      return d;
    } catch (e) {
      PV.ui.message(t('cannot_open_image', U.basename(path)) + '\n' + String(e.message || e));
      return null;
    }
  };

  A.openFromBrowser = (path) => A.openPath(path);

  A.openInCurrent = async (path) => {
    const cur = state.cur;
    if (!cur) return A.openPath(path);
    if (cur.dirty && !(await A.confirmLeave(cur))) return null;
    const ex = A.docByPath(path);
    if (ex && ex !== cur) { state.docs = state.docs.filter((x) => x !== cur); A.switchDoc(ex); return ex; }
    return A.openPath(path, { replace: true });
  };

  A.switchDoc = (d) => {
    state.cur = d;
    PV.viewer.compare = null; PV.viewer.preview = null;
    if (d && d.path && (!state.folder || state.folder.dir.toLowerCase() !== U.dirname(d.path).toLowerCase() || !state.folder.files.some((p) => p.toLowerCase() === d.path.toLowerCase()))) {
      loadFolder(d.path).then(renderStrip);
    } else if (d && d.path && state.folder) state.folder.index = state.folder.files.findIndex((p) => p.toLowerCase() === d.path.toLowerCase());
    if (d && !d.path) state.folder = null;
    PV.tools.select(d ? state.tool : '');
    if (d) PV.viewer.fitToWindow(d);
    renderTabs(); renderStrip(); renderBar(); updateTitle(); updateEmpty(); renderMenu();   // the properties panel follows the picture that was switched to
    PV.viewer.requestRender();
    if (d && d.path) preloadNeighbours(navDir);
  };

  A.closeDoc = async (d) => {
    if (d.dirty && !(await A.confirmLeave(d))) return;
    const i = state.docs.indexOf(d);
    state.docs.splice(i, 1);
    if (state.cur === d) {
      const next = state.docs[Math.min(i, state.docs.length - 1)] || null;
      state.cur = null;
      if (next) A.switchDoc(next); else { PV.tools.select(''); state.folder = null; renderTabs(); renderStrip(); renderBar(); updateTitle(); updateEmpty(); PV.viewer.requestRender(); A.setMode('browse'); }
    } else renderTabs();
  };

  // returns true when it is OK to discard / leave the document
  A.confirmLeave = async (d) => {
    const r = await ui().askSave(d.name);
    if (r === 'cancel') return false;
    if (r === 'save') return A.save(d);
    return true;
  };

  A.anyDirty = () => state.docs.some((d) => d.dirty);

  // ======================= saving =======================
  A.save = async (d, forceAs) => {
    d = d || state.cur;
    if (!d) return false;
    let path = d.path;
    if (!path || forceAs) {
      const dir = S.data.exportDirs.capture || (d.path ? U.dirname(d.path) : '') || (PV.browser.dirs && PV.browser.dirs.pictures) || '';
      const base = d.path ? d.name : (d.name.replace(/[\\/:*?"<>|]/g, '_') + '.png');
      path = await PV.api.saveDialog({ defaultPath: dir ? U.join(dir, base) : base });
      if (!path) return false;
    } else if (!forceAs && !d.confirmedOverwrite) {
      const r = await ui().modal({ body: t('overwrite_original', d.name), buttons: [{ v: 'yes', l: t('overwrite'), primary: true }, { v: 'as', l: t('save_as') }, { v: 'no', l: t('cancel') }] });
      if (r === 'no') return false;
      if (r === 'as') return A.save(d, true);
      d.confirmedOverwrite = true;
    }
    let ext = U.extname(path);
    if (!E_OK(ext)) { path = path.replace(/\.[^.\\/]+$/, '') + '.png'; ext = 'png'; }
    try {
      const canvas = d.composite();
      const o = PV.enc.defaults(); o.quality = 95; o.webpQuality = 95;
      const bytes = await PV.enc.encode(canvas, ext === 'jpe' || ext === 'jfif' ? 'jpg' : ext, o);
      await PV.api.writeBytes(path, bytes);
      d.path = path; d.name = U.basename(path); d.fileSize = bytes.length; d.dirty = false; d.exif = null;
      renderTabs(); updateTitle(); renderBar();
      if (!state.folder || state.folder.dir !== U.dirname(path)) await loadFolder(path); else if (!state.folder.files.includes(path)) { state.folder.files.push(path); state.folder.files.sort(U.naturalCompare); }
      renderStrip();
      PV.ui.toast(t('saved_as', d.name));
      renderMenu();
      return true;
    } catch (e) { PV.ui.message(t('save_failed') + '\n' + String(e.message || e)); return false; }
  };
  const E_OK = (ext) => ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'bmp', 'gif', 'webp', 'ico', 'pdf', 'tif', 'tiff'].includes(ext);

  // ======================= navigation (view mode) =======================
  let navDir = 1;
  // Every key press moves the target at once. When the next picture is not ready yet, a reduced preview
  // (decoded in Rust) is shown immediately and the full picture is opened once the key presses pause.
  let navTarget = null, navTimer = null, navSeq = 0;
  A.navigate = async (delta) => {
    const f = state.folder;
    if (!f || f.files.length < 2) return;
    const n = f.files.length;
    const from = navTarget === null ? f.index : navTarget;
    const i = (((from + delta) % n) + n) % n;
    navTarget = i;
    navDir = delta < 0 ? -1 : 1;
    const path = f.files[i];
    const key = path.toLowerCase();
    const seq = ++navSeq;
    clearTimeout(navTimer);
    const ready = preDone.has(key) || !!A.docByPath(path);
    const jpeg = ['jpg', 'jpeg', 'jpe', 'jfif'].includes(U.extname(path));
    if (!ready && jpeg && state.mode === 'view') {
      const cv = PV.viewer.canvas;
      const dpr = window.devicePixelRatio || 1;
      const t0 = performance.now();
      PV.api.readPreview(path, Math.min(3840, (cv ? cv.clientWidth : window.innerWidth) * dpr), Math.min(2160, (cv ? cv.clientHeight : window.innerHeight) * dpr)).then((pc) => {
        if (!pc || seq !== navSeq) return;
        PV.viewer.pending = { canvas: pc };
        PV.viewer.requestRender();
        if (false) console.log('[IMGGlass timing] preview', Math.round(performance.now() - t0), 'ms', pc.width + 'x' + pc.height);
      });
    }
    const go = async () => {
      try { await A.openInCurrent(path); }
      finally {
        if (seq === navSeq) { navTarget = null; PV.viewer.pending = null; PV.viewer.requestRender(); }
      }
    };
    if (ready || !jpeg) await go();
    else navTimer = setTimeout(go, 110);
  };

  // ======================= modes =======================
  A.setMode = (mode) => {
    if (mode === 'view' && !state.cur) mode = 'browse';
    const prev = state.mode;
    state.mode = mode;
    const app = $('app');
    app.classList.remove('mode-view', 'mode-browse', 'mode-panel');
    app.classList.add('mode-' + mode);
    $('viewarea').hidden = mode !== 'view';
    $('browsearea').hidden = mode !== 'browse';
    $('panelarea').hidden = mode !== 'panel';
    if (mode === 'browse') {
      const B = PV.browser;
      const d = state.cur;
      if (d && d.path && prev === 'view') {
        const dir = U.dirname(d.path);
        const done = () => { B.sel.clear(); B.sel.add(d.path); B.anchor = d.path; B.updateSelectionUI(); const el = document.querySelector(`#items [data-path="${CSS.escape(d.path)}"]`); if (el) el.scrollIntoView({ block: 'center' }); };
        if (B.path !== dir) B.go(dir).then(done); else { B.render(); done(); }
      } else if (B.path === '' && B.entries.length === 0 && !B.started) { B.started = true; startBrowse(); } else B.render();
      activeMenu = B.path === '' ? 'explore_pc' : activeMenu;
    }
    if (mode === 'view') { activeMenu = null; PV.viewer.resize(); PV.viewer.requestRender(); }
    renderBar(); renderStrip(); renderMenu(); updateTitle();
    if (mode === 'view' && state.cur) { PV.viewer.fitToWindow(state.cur); if (state.cur.path) preloadNeighbours(navDir); }
  };

  async function startBrowse() {
    await PV.browser.go('');
  }

  // background colour behind the picture in the view area (to make white or black picture backgrounds stand out)
  A.applyViewBg = () => {
    const v = PV.settings.data.viewBg;
    const grey = S.data.uiStyle === 'studio' ? '#2b2b2b' : '#7b7e84';   // the Photoshop-like style uses its own dark workspace grey
    const col = { white: '#ffffff', black: '#000000', gray: grey }[v] || grey;
    if (col) document.documentElement.style.setProperty('--viewbg', col); else document.documentElement.style.removeProperty('--viewbg');
  };

  // ---- update check against the GitHub releases of the program ----
  const verNum = (s) => String(s || '').replace(/^[^0-9]*/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const isNewer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  // silent: only speak when a newer version exists. When the user agrees the installer of the new version is
  // downloaded and started (Windows asks for permission, then replaces the installed program).
  A.checkUpdates = async (silent) => {
    const C = PV_CONFIG;
    let rel = null;
    try {
      // the list is fetched by the Windows helper script (the web view may block direct network access)
      const r = String(await PV.api.runPs('download', [C.apiReleases || ('https://api.github.com/repos/' + C.repo + '/releases?per_page=10'), '']));
      if (r.startsWith('ERROR:')) { if (/404/.test(r)) { if (!silent) PV.ui.message(t('releases_404')); return; } throw new Error(r.replace(/^ERROR:\s*/, '')); }
      const list = JSON.parse(r);
      rel = (Array.isArray(list) ? list : []).find((r) => !r.draft && r.tag_name);
      if (!rel) { if (!silent) PV.ui.message(t('no_releases')); return; }
    } catch (e) {
      if (!silent) { if (await PV.ui.confirm(t('update_failed') + '\n(' + String((e && e.message) || e) + ')', t('update_open'), t('later'))) PV.api.openSystem(C.releasesUrl).catch(() => {}); }
      return;
    }
    const tag = rel.tag_name;
    if (!isNewer(tag, C.version)) { if (!silent) PV.ui.toast(t('up_to_date'), 3500); return; }
    const ver = tag.replace(/^v/i, '');
    const assets = rel.assets || [];
    const setup = assets.find((x) => /setup.*\.exe$/i.test(x.name)) || assets.find((x) => /\.exe$/i.test(x.name) && !/portable/i.test(x.name));
    if (!setup) { if (await PV.ui.confirm(t('update_available', ver), t('update_open'), t('later'))) PV.api.openSystem(C.releasesUrl).catch(() => {}); return; }
    if (!(await PV.ui.confirm(t('update_available_install', ver), t('update_install'), t('later')))) return;
    try {
      let tdir = String(await PV.api.runPs('download', ['TEMPDIR', ''])).trim();
      if (!tdir || tdir.startsWith('ERROR')) tdir = (await PV.api.tempDir()) || '';
      const dest = PV.util.join(tdir, setup.name);
      PV.ui.toast(t('update_downloading'), 60000);
      const r = await PV.api.runPs('download', [setup.browser_download_url, dest]);
      if (String(r).startsWith('ERROR:')) throw new Error(String(r).replace(/^ERROR:\s*/, ''));
      await PV.api.openSystem(dest);
    } catch (e) {
      if (await PV.ui.confirm(t('update_failed') + '\n(' + String((e && e.message) || e) + ')', t('update_open'), t('later'))) PV.api.openSystem(C.releasesUrl).catch(() => {});
    }
  };

  A.toggleBrowse = () => { if (state.mode === 'view') A.setMode('browse'); else if (state.cur) A.setMode('view'); };

  A.showPanel = (titleKey, el, menuId) => {
        panelId = titleKey;
    const area = $('panelarea');
    area.innerHTML = '';
    area.appendChild(h('div', { class: 'paneltitle' }, t(titleKey)));
    const body = h('div', { class: 'panelbody' }, el);
    area.appendChild(body);
    if (menuId) activeMenu = menuId;
    A.setMode('panel');
  };

  // ======================= fullscreen / slideshow =======================
  A.toggleFullscreen = async (on) => {
    const app = $('app');
    on = on === undefined ? !app.classList.contains('fs') : on;
    if (on && !state.cur) return;
    if (on) A.setMode('view');
    app.classList.toggle('fs', on);
    document.body.classList.toggle('fs', on);
    await PV.api.setFullscreen(on);
    if (!on) A.stopSlideshow();
    setTimeout(() => { PV.viewer.resize(); if (state.cur) PV.viewer.fitToWindow(state.cur); }, 120);
    if (on) showFsBar();
  };
  A.startSlideshow = async () => {
    if (!state.cur) return;
    if (!$('app').classList.contains('fs')) await A.toggleFullscreen(true);
    A.stopSlideshow();
    slideTimer = setInterval(() => A.navigate(1), Math.max(1, S.data.slideSeconds) * 1000);
    state.slideshow = true; updateFsBar();
  };
  A.stopSlideshow = () => { if (slideTimer) clearInterval(slideTimer); slideTimer = null; state.slideshow = false; updateFsBar(); };

  let fsTimer = null;
  function showFsBar() {
    const bar = $('fsbar');
    bar.classList.add('show');
    clearTimeout(fsTimer);
    fsTimer = setTimeout(() => bar.classList.remove('show'), 2200);
  }
  function updateFsBar() {
    const b = $('fsplay');
    if (b) { b.innerHTML = ''; b.appendChild(ui().icon(state.slideshow ? 'pause' : 'play', 22)); }
  }

  // ======================= clipboard =======================
  A.copyImage = async () => {
    const d = state.cur;
    if (!d) return;
    try {
      const blob = await U.canvasToBlob(d.composite(), 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      PV.ui.toast(t('image_copied'));
    } catch (e) { PV.ui.toast(t('copy_failed')); }
  };
  async function handleBlob(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const canvas = await U.decodeToCanvas(bytes, blob.type || 'image/png');
    if (state.cur && PV.tools.sectionIs('image') && state.mode === 'view') await PV.insertImageCanvas(canvas);
    else A.openCanvas(canvas, t('pasted_name'));
  }
  A.pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) { const type = it.types.find((x) => x.startsWith('image/')); if (type) { await handleBlob(await it.getType(type)); return; } }
      PV.ui.toast(t('no_image_clipboard'));
    } catch (e) { PV.ui.toast(t('paste_hint')); }
  };

  // ======================= favourites =======================
  A.addFavoriteFolder = (p, silent) => {
    if (!p) return;
    if (!S.data.favFolders.includes(p)) { S.data.favFolders.push(p); S.save(); }
    if (!silent) PV.ui.toast(t('added_to_favorites'));
    renderMenu();
  };
  A.isFavorite = (p, isDir) => !!p && (isDir ? S.data.favFolders.includes(p) : S.favImages.has(p));
  // star button of the Import page: adds the folder / picture to the favourites, or takes it out again
  A.toggleFavorite = (p, isDir) => {
    if (!p) return;
    const was = A.isFavorite(p, isDir);
    if (isDir) { S.data.favFolders = S.data.favFolders.filter((x) => x !== p); if (!was) S.data.favFolders.push(p); S.save(); }
    else { if (was) S.favImages.delete(p); else S.favImages.add(p); S.saveFavs(); }
    PV.ui.toast(t(was ? 'removed_from_favorites' : 'added_to_favorites'));
    renderMenu(); PV.bus.emit('favchanged');
  };
  A.toggleFavoriteImage = () => {
    const d = state.cur;
    if (!d || !d.path) { PV.ui.toast(t('save_first')); return; }
    if (S.favImages.has(d.path)) S.favImages.delete(d.path); else S.favImages.add(d.path);
    S.saveFavs(); renderBar();
    PV.ui.toast(t(S.favImages.has(d.path) ? 'added_to_favorites' : 'removed_from_favorites'));
  };

  A.openBatchFromBrowser = () => A.showPanel('menu_export', PV.exporter.exportWindow({ paths: PV.browser.selectedImages() }), 'export');
  A.openMergeFromBrowser = () => A.showPanel('menu_export', PV.exporter.exportWindow({ paths: PV.browser.selectedImages(), merge: true }), 'export');

  A.deleteCurrentFile = async () => {
    const d = state.cur;
    if (!d) return;
    if (!d.path) { A.closeDoc(d); return; }
    if (!(await ui().confirm(t('delete_file_confirm', d.name), t('delete')))) return;
    const f = state.folder;
    try {
      await PV.api.deletePaths([d.path]);
      d.dirty = false;
      if (f) { f.files = f.files.filter((p) => p !== d.path); }
      if (f && f.files.length) { const i = Math.min(f.index, f.files.length - 1); state.docs = state.docs.filter((x) => x !== d); state.cur = null; await A.openPath(f.files[i]); }
      else A.closeDoc(d);
    } catch (e) { PV.ui.message(String(e)); }
  };

  // ======================= rendering: tabs, title, empty =======================
  function renderTabs() {
    const bar = $('tabs');
    bar.innerHTML = '';
    state.docs.forEach((d) => {
      bar.appendChild(h('div', { class: 'tab' + (d === state.cur ? ' on' : ''), title: d.path || d.name, onclick: () => { A.switchDoc(d); if (state.mode !== 'view') A.setMode('view'); } },
        ui().icon('image', 18), h('span', { class: 'tname' }, d.name), d.dirty ? h('span', { class: 'dirty' }, '●') : null,
        h('button', { type: 'button', class: 'tclose', title: t('close'), onclick: (e) => { e.stopPropagation(); A.closeDoc(d); } }, ui().icon('close', 14))));
    });
    updateHistoryButtons();
  }
  A.renderTabs = renderTabs;

  function updateHistoryButtons() {
    const d = state.cur;
    const set = (id, en) => { const b = $(id); if (b) b.disabled = !en; };
    set('btnundo', !!d && d.canUndo()); set('btnredo', !!d && d.canRedo()); set('btnsave', !!d);
  }

  function updateTitle() {
    const d = state.cur;
    const name = d && state.mode === 'view' ? (d.dirty ? '* ' : '') + d.name + ' — ' : '';
    PV.api.setTitle(name + 'IMGGlass ' + ((window.PV_CONFIG || {}).version || ''));
  }

  function updateEmpty() {
    const e = $('emptyview');
    if (e) e.hidden = !!state.cur;
  }

  // ======================= thumbnail strip =======================
  // the thumbnail strip is built once per folder (and language); later calls only move the highlight
  let stripBuilt = null;
  function renderStrip() {
    const el = $('thumbs');
    const f = state.folder;
    const show = state.mode === 'view' && f && f.files.length > 0;
    el.hidden = !show;
    if (!show) return;
    const key = f.dir + '|' + f.files.length + '|' + f.files[0] + '|' + f.files[f.files.length - 1] + '|' + PV.i18n.lang;
    let track = el.querySelector('#striptrack');
    if (!track || stripBuilt !== key) {
      stripBuilt = key;
      el.innerHTML = '';
      const prev = ui().btn({ icon: 'chevl', cls: 'icononly stripnav', title: t('prev_image'), onClick: () => A.navigate(-1) });
      const next = ui().btn({ icon: 'chevr', cls: 'icononly stripnav', title: t('next_image'), onClick: () => A.navigate(1) });
      track = h('div', { class: 'strip', id: 'striptrack' });
      f.files.forEach((p, i) => track.appendChild(h('button', {
        type: 'button', class: 'sthumb', title: U.basename(p), dataset: { i },
        onclick: () => { if (+track.querySelector('.on')?.dataset.i !== i) A.openInCurrent(p); },
      }, U.pathImg(p, { decoding: 'async', draggable: 'false' }))));
      el.appendChild(prev); el.appendChild(track); el.appendChild(next);
    }
    const old = track.querySelector('.on');
    const cur = track.children[f.index];
    if (old && old !== cur) old.classList.remove('on');
    if (cur) { cur.classList.add('on'); cur.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  }
  A.renderStrip = renderStrip;

  // ======================= bottom bar =======================
  function bb(icon, key, onClick, extra = {}) {
    return h('button', { type: 'button', class: 'bbtn' + (extra.on ? ' on' : '') + (extra.cls ? ' ' + extra.cls : ''), id: extra.id, title: t(key), disabled: extra.disabled, onclick: onClick },
      ui().icon(icon, 22));
  }

  function renderBar() {
    const bar = $('barctl');
    bar.innerHTML = '';
    const d = state.cur;
    if (state.mode === 'panel') { $('bottombar').hidden = true; return; }
    $('bottombar').hidden = false;
    if (state.mode === 'view') {
      const V = PV.viewer;
      const zsel = h('select', { class: 'sel zoomsel', id: 'zoomsel', title: t('zoom'), onchange: (e) => { const v = e.target.value; if (v === 'fit') V.fitToWindow(); else V.setZoom(Number(v) / 100); } });
      const fill = () => {
        const z = d ? Math.round(d.zoom * 100) : 100;
        const opts = [10, 25, 50, 75, 100, 150, 200, 300, 400, 800];
        zsel.innerHTML = '';
        zsel.appendChild(h('option', { value: 'fit' }, t('fit_window')));
        if (!opts.includes(z)) zsel.appendChild(h('option', { value: z, selected: true }, z + '%'));
        opts.forEach((o) => zsel.appendChild(h('option', { value: o, selected: o === z }, o + '%')));
        if (d && d.fit) zsel.value = 'fit'; else zsel.value = String(z);
      };
      fill();
      bar.appendChild(h('div', { class: 'barzoom' }, zsel, ui().btn({ icon: 'zoomout', cls: 'icononly', title: t('zoom_out'), onClick: () => V.zoomBy(0.8) }), ui().btn({ icon: 'zoomin', cls: 'icononly', title: t('zoom_in'), onClick: () => V.zoomBy(1.25) })));
      bar.appendChild(h('div', { class: 'barsep' }));
      const g = h('div', { class: 'bargroup' },
        bb('fit', 'fit_window', () => d && V.fitToWindow()), bb('actual', 'actual_size', () => d && V.actualSize()),
        bb('fullscreen', 'fullscreen', () => A.toggleFullscreen(true)), bb('play', 'slideshow', () => A.startSlideshow()), h('div', { class: 'barsep' }),
        bb('rotr', 'rotate_right', () => d && PV.edit.rotate90(d, true)), bb('rotl', 'rotate_left', () => d && PV.edit.rotate90(d, false)),
        bb('fliph', 'flip_h', () => d && PV.edit.flip(d, true)), bb('flipv', 'flip_v', () => d && PV.edit.flip(d, false)),
        bb('brush', 'edit_panel', () => PV.tools.togglePanel('railOff'), { on: PV.tools.panelOpen('railOff') }), h('div', { class: 'barsep' }),
        bb('heart', 'favorite', () => A.toggleFavoriteImage(), { on: !!(d && d.path && S.favImages.has(d.path)), id: 'favbtn' }));
      bar.appendChild(g);
    } else {
      const B = PV.browser;
      const mode = S.data.viewMode;
      bar.appendChild(h('div', { class: 'bargroup' },
        bb('back', 'back', () => B.back(), { disabled: !B.canBack() }), bb('forward', 'forward', () => B.forward(), { disabled: !B.canForward() }), bb('up', 'up', () => B.up(), { disabled: !B.path }),
        h('div', { class: 'barsep' }),
        bb('grid', 'view_thumbs', () => { S.set('viewMode', 'thumbs'); renderBar(); B.render(); }, { on: mode === 'thumbs' }),
        bb('list', 'view_list', () => { S.set('viewMode', 'list'); renderBar(); B.render(); }, { on: mode === 'list' }),
        bb('details', 'view_details', () => { S.set('viewMode', 'details'); renderBar(); B.render(); }, { on: mode === 'details' }),
        h('div', { class: 'barsep' }),
        bb('plus', 'new_folder', () => B.newFolder()), bb('copy', 'copy', () => B.copy(false)), bb('cut', 'cut', () => B.copy(true)), bb('paste', 'paste', () => B.paste()), bb('pencil', 'rename', () => B.rename()), bb('trash', 'delete', () => B.remove()), bb('info', 'tool_props', () => PV.tools.togglePanel('propsOff'), { on: PV.tools.panelOpen('propsOff') }),
        h('div', { class: 'barsep' }),
        bb('filter', 'filter', () => { B.toggleFilter(); renderBar(); }, { on: B.filterOpen }),
        bb('refresh', 'refresh', () => B.refresh())));
      if (mode === 'thumbs') bar.appendChild(h('div', { class: 'thumbslider' }, ui().slider({ label: '', min: 80, max: 260, value: S.data.thumbSize, onInput: (v) => { S.data.thumbSize = v; document.getElementById('items') && document.getElementById('items').style.setProperty('--thumb', v + 'px'); }, onChange: () => S.save() }).el));
    }
  }
  A.renderBar = renderBar;
  PV.bus.on('browsechanged', () => { if (PV.state.mode === 'browse') renderBar(); });
  PV.bus.on('panelchanged', () => { if (PV.state.mode !== 'panel') renderBar(); });

  // right-click menu of the view mode: the same tools as the bottom bar (only while no editing tool is open, tools use the right button themselves)
  function viewMenu(ev) {
    const d = state.cur, V = PV.viewer;
    if (state.mode !== 'view' || !d || state.tool) return;
    const fav = !!(d.path && S.favImages.has(d.path));
    PV.ui.popupMenu(ev, [
      [t('zoom_in'), () => V.zoomBy(1.25), 'zoomin'], [t('zoom_out'), () => V.zoomBy(0.8), 'zoomout'], [t('fit_window'), () => V.fitToWindow(), 'fit'], [t('actual_size'), () => V.actualSize(), 'actual'], '-',
      [t('fullscreen'), () => A.toggleFullscreen(true), 'fullscreen'], [t('slideshow'), () => A.startSlideshow(), 'play'], '-',
      [t('rotate_right'), () => PV.edit.rotate90(d, true), 'rotr'], [t('rotate_left'), () => PV.edit.rotate90(d, false), 'rotl'], [t('flip_h'), () => PV.edit.flip(d, true), 'fliph'], [t('flip_v'), () => PV.edit.flip(d, false), 'flipv'], '-',
      [t('edit_panel'), () => PV.tools.togglePanel('railOff'), 'brush', { on: PV.tools.panelOpen('railOff') }], [t('tool_props'), () => PV.tools.togglePanel('propsOff'), 'info', { on: PV.tools.panelOpen('propsOff') }],
      [t('favorite'), () => A.toggleFavoriteImage(), 'heart', { on: fav }],
    ]);
  }
  document.addEventListener('contextmenu', (e) => { if (e.target && e.target.id === 'cv') viewMenu(e); });

  // ======================= top-bar actions (import / export / print / settings / help) =======================
  async function menuAction(id) {
    const B = PV.browser;
    activeMenu = id;
    switch (id) {
      case 'explore_pc': A.setMode('browse'); await B.go(''); break;
      case 'export': A.showPanel('menu_export', PV.exporter.exportWindow(), id); break;
      case 'settings': A.showPanel('menu_settings', PV.panels.settingsPanel(), id); break;
      case 'help': A.showPanel('menu_help', PV.panels.helpPanel(), id); break;
      default: break;
    }
    updateTopButtons();
  }
  function updateTopButtons() {
    const on = { btnimport: state.mode === 'browse' && !PV.browser.path, btnexport: state.mode === 'panel' && /^export/.test(activeMenu || ''),
      btnsettings: state.mode === 'panel' && activeMenu === 'settings', btnhelp: state.mode === 'panel' && activeMenu === 'help' };
    Object.keys(on).forEach((k) => { const b = $(k); if (b) b.classList.toggle('on', !!on[k]); });
  }

  // ======================= right panel: properties =======================
  const fmtDate = (secs) => (secs ? U.fmtDate(secs) : '');
  function kvRow(k, v) { return h('div', { class: 'kv' }, h('div', { class: 'k' }, t(k) + ':'), h('div', { class: 'v' }, v == null || v === '' ? '—' : String(v))); }
  let propsSeq = 0;
  function renderMenu() {
    const m = $('menu');
    if (!m) return;
    const seq = ++propsSeq;
    m.innerHTML = '';
    m.appendChild(h('div', { class: 'tphead' }, t('tool_props')));
    const body = h('div', { class: 'tpbody' });
    m.appendChild(body);
    updateTopButtons();
    if (state.mode === 'browse') {
      const B = PV.browser;
      const sel = B.path ? B.entries.filter((e) => B.sel.has(e.path)) : (B.rootSel ? [B.rootSel] : []);
      if (!sel.length) { body.appendChild(h('div', { class: 'hint' }, t('props_empty'))); return; }
      if (sel.length > 1) {
        const tot = sel.reduce((a, e) => a + (e.size || 0), 0);
        body.appendChild(h('div', { class: 'psec' }, kvRow('n_selected', sel.length), kvRow('file_size', tot ? U.fmtSize(tot) : '')));
        return;
      }
      const e = sel[0];
      if (e.drive) {
        const used = e.total - e.free;
        const pct = e.total ? Math.round(used / e.total * 100) : 0;
        body.appendChild(h('div', { class: 'propdrive' }, ui().icon('drive', 64)));
        const box = h('div', { class: 'psec' }, kvRow('file_name', e.name), kvRow('total_space', e.total ? U.fmtSize(e.total) : ''), kvRow('free_space', e.total ? U.fmtSize(e.free) : ''), kvRow('used_space', e.total ? U.fmtSize(used) + ' (' + pct + '%)' : ''));
        body.appendChild(box);
        if (e.total) body.appendChild(h('div', { class: 'drivebar' }, h('div', { class: 'drivefill', style: 'width:' + pct + '%' })));
        return;
      }
      const box = h('div', { class: 'psec' });
      if (e.is_dir) {
        body.appendChild(h('div', { class: 'propdrive' }, ui().icon('folder', 64)));
        box.appendChild(kvRow('file_name', e.name)); box.appendChild(kvRow('file_type', t('folder'))); box.appendChild(kvRow('file_date', fmtDate(e.modified)));
        body.appendChild(box);
        return;
      }
      const ext = (e.ext || U.extname(e.path) || '').toLowerCase();
      const img = U.pathImg(e.path, { class: 'propthumb', draggable: 'false' });
      body.appendChild(img);
      const dims = h('div', { class: 'v big' }, '—');
      box.appendChild(kvRow('file_name', e.name)); box.appendChild(kvRow('file_size', e.size ? U.fmtSize(e.size) : '')); box.appendChild(kvRow('file_date', fmtDate(e.modified))); box.appendChild(kvRow('file_type', ext.toUpperCase()));
      body.appendChild(box);
      body.appendChild(ui().section(t('image_dims'), h('div', { class: 'kv' }, dims)));
      const setDims = () => { if (seq !== propsSeq) return; if (img._dims) dims.textContent = img._dims[0] + ' × ' + img._dims[1]; else if (img.naturalWidth) dims.textContent = img.naturalWidth + ' × ' + img.naturalHeight; };
      if (img.complete && img.src) setDims(); else img.addEventListener('load', setDims);
      img.addEventListener('thumbready', setDims);
      PV.tools.exifBlock(body, e.path, null);   // the same full data as in the view mode
      return;
    }
    PV.tools.propsBody(body, state.cur);
  }
  A.renderMenu = renderMenu;

  // ======================= language / theme / labels =======================
  A.applyTheme = () => { document.documentElement.dataset.theme = S.data.theme; };
  // interface style: 'tabs' (folder tabs joined to the panel) or 'flat' (plain buttons); switches live
  A.applyUiStyle = () => {
    const a = document.getElementById('app'), u = S.data.uiStyle;
    if (a) a.classList.toggle('tabstyle', u !== 'flat' && u !== 'studio');
    document.body.classList.toggle('studio', u === 'studio');
    if (A.applyViewBg) A.applyViewBg();
  };
  A.applyLabels = () => {
    const c = $('app').classList;
    c.toggle('nolbl-menu', !S.data.labelsMenu); c.toggle('nolbl-rail', !S.data.labelsRail);
    c.toggle('nolbl-view', !S.data.labelsViewBar); c.toggle('nolbl-browse', !S.data.labelsBrowseBar);
    PV.tools.renderRail();
  };
  A.applyLanguage = () => {
    PV.i18n.setLang(S.data.lang);
    document.title = 'IMGGlass ' + ((window.PV_CONFIG || {}).version || '');
    PV.tools.renderRail(); PV.tools.renderPanel(); renderMenu(); renderTabs(); renderStrip(); renderBar(); updateEmpty();
    $('emptytext').textContent = t('empty_view');
    $('emptybtn').lastChild.textContent = t('open_image');
    if (state.mode === 'browse') PV.browser.render();
    if (state.mode === 'panel' && panelId) menuAction(activeMenu);
    initToolbarTitles();
    PV.tools.initGrips();
  };

  function initToolbarTitles() {
    if (A.initTopButtons) A.initTopButtons();
    $('btnadd').title = t('open_image');
  }

  // ======================= keyboard =======================
  const actions = {
    open: async () => { const f = await PV.api.pickFiles({ multiple: true }); for (const p of f) await A.openPath(p); },
    save: () => A.save(), saveAs: () => A.save(null, true),
    undo: () => { const d = state.cur; if (d) d.undo(); }, redo: () => { const d = state.cur; if (d) d.redo(); },
    zoomIn: () => PV.viewer.zoomBy(1.25), zoomOut: () => PV.viewer.zoomBy(0.8), fit: () => state.cur && PV.viewer.fitToWindow(), actual: () => PV.viewer.actualSize(),
    fullscreen: () => A.toggleFullscreen(), slideshow: () => (state.slideshow ? A.stopSlideshow() : A.startSlideshow()),
    rotateLeft: () => state.cur && PV.edit.rotate90(state.cur, false), rotateRight: () => state.cur && PV.edit.rotate90(state.cur, true),
    flipH: () => state.cur && PV.edit.flip(state.cur, true), flipV: () => state.cur && PV.edit.flip(state.cur, false), favorite: () => A.toggleFavoriteImage(),
    next: () => A.navigate(1), prev: () => A.navigate(-1), toggleBrowse: () => A.toggleBrowse(),
    // in the Draw tool the keys work on the shapes only (never on the picture); elsewhere on the picture selection / file
    del: () => { if (state.cur && PV.oe.penDelete && PV.oe.penDelete()) return; if (state.cur && PV.oe.selected().length) PV.oe.remove(); else if (state.tool !== 'draw') A.deleteCurrentFile(); },
    selectAll: () => { if (!state.cur) return; if (state.tool === 'draw') PV.oe.setSel(state.cur.objects.map((o) => o.id)); else state.cur.selectAll(); },
    deselect: () => { if (!state.cur) return; if (state.tool === 'draw') PV.oe.setSel([]); else state.cur.clearMask(); }, invertSelection: () => state.cur && state.cur.invertMask(),
    copyImage: () => A.copyImage(), closeTab: () => state.cur && A.closeDoc(state.cur), newCanvas: () => A.newCanvas(),
  };
  const VIEW_ONLY = ['zoomIn', 'zoomOut', 'fit', 'actual', 'rotateLeft', 'rotateRight', 'flipH', 'flipV', 'favorite', 'next', 'prev', 'toggleBrowse', 'del', 'selectAll', 'deselect', 'invertSelection', 'copyImage', 'undo', 'redo', 'slideshow'];

  function onKey(e) {
    if (document.querySelector('.overlay, .regionov')) { if (e.key === 'Escape') { const ov = document.querySelector('.overlay'); } return; }
    if (e.key === 'Escape' && state.mode === 'view' && state.tool === 'size' && PV.tools.cropActive && PV.tools.cropActive()) {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      PV.tools.cropOff(); e.preventDefault(); return;
    }
    const tag = e.target && e.target.tagName;
    const typing = /INPUT|TEXTAREA|SELECT/.test(tag) && !(tag === 'INPUT' && ['range', 'checkbox', 'color', 'button'].includes(e.target.type));
    if (typing) return;
    if (e.key === 'Escape') {
      if ($('app').classList.contains('fs')) { A.toggleFullscreen(false); e.preventDefault(); return; }
    }
    if (state.mode === 'browse' && PV.browser.key(e)) { e.preventDefault(); return; }
    if (state.mode === 'view') {
      const tool = PV.tools.current();
      if (tool && tool.key && tool.key(e)) { e.preventDefault(); return; }
      if (e.key === 'Enter' && state.tool === 'size' && PV.tools.cropActive && PV.tools.cropActive()) { PV.tools.cropApply(); e.preventDefault(); return; }
    }
    const combo = S.combo(e);
    const action = S.actionFor(combo);
    if (!action) return;
    if (VIEW_ONLY.includes(action) && state.mode !== 'view' && !['next', 'prev'].includes(action)) { if (!(action === 'toggleBrowse')) return; }
    if ((action === 'next' || action === 'prev') && state.mode !== 'view') return;
    if (action === 'toggleBrowse' && state.mode === 'browse' && !state.cur) return;
    e.preventDefault();
    actions[action] && actions[action]();
  }

  // ======================= startup =======================
  A.init = async function () {
    S.load(); S.loadFavs();
    S.data.railOff = false; S.data.propsOff = true; S.data.labelsRail = true;   // every start opens with the tools panel (with titles) and the properties panel folded
    PV.i18n.setLang(S.data.lang);
    A.applyTheme();
    A.applyUiStyle();
    A.applyLabels();
    PV.tools.initGrips();
    PV.viewer.init($('cv'));
    setTimeout(() => PV.codecs.probeAvif().then((ok) => { if (ok) PV.enc.addAvif(); }), 4000);
    // window size: restore the last size, centred; save when the user resizes (not while maximised / full screen)
    const winReady = PV.api.restoreWindowSize(S.data.winW, S.data.winH);
    let winTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(winTimer);
      winTimer = setTimeout(async () => {
        if ($('app').classList.contains('fs') || document.fullscreenElement) return;
        try { const w = PV.api.tauriWindow && PV.api.tauriWindow(); if (w && await w.isMaximized()) return; } catch (e) { return; }
        const W = Math.round(window.innerWidth), H = Math.round(window.innerHeight);
        if (W >= 900 && H >= 600 && (W !== S.data.winW || H !== S.data.winH)) { S.data.winW = W; S.data.winH = H; S.save(); }
      }, 600);
    });
    state.mode = 'browse';
    $('emptytext').textContent = t('empty_view');
    $('emptybtn').addEventListener('click', actions.open);
    $('btnadd').addEventListener('click', actions.open);
    const topIcon = (id, ic, key, label) => { const b = $(id); b.innerHTML = ''; b.appendChild(ui().icon(ic, 20)); if (label) b.appendChild(h('span', null, t(key))); b.title = t(key); };
    A.initTopButtons = () => {
      topIcon('btnimport', 'download', 'menu_import', true); topIcon('btnexport', 'upload', 'menu_export', true);
      topIcon('btnsave', 'save', 'save'); topIcon('btnredo', 'redo', 'redo'); topIcon('btnundo', 'undo', 'undo');
      topIcon('btnprint', 'print', 'menu_print'); topIcon('btnsettings', 'settings', 'menu_settings'); topIcon('btnhelp', 'help', 'menu_help');
      A.initWinButtons();
    };
    // window buttons of the custom title bar (the Windows one is hidden)
    const WIC = {
      min: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 7h8"/></svg>',
      max: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="3" width="8" height="8" rx="1"/></svg>',
      rest: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2.5" y="4.5" width="7" height="7" rx="1"/><path d="M4.5 4.5v-1a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-1"/></svg>',
      close: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 3l8 8M11 3l-8 8"/></svg>',
    };
    let winMax = false;
    A.initWinButtons = () => {
      $('wmin').innerHTML = WIC.min; $('wmin').title = t('win_min');
      $('wmax').innerHTML = winMax ? WIC.rest : WIC.max; $('wmax').title = winMax ? t('win_restore') : t('win_max');
      $('wclose').innerHTML = WIC.close; $('wclose').title = t('win_close');
    };
    const syncMax = async () => { const m = await PV.api.isMaximized(); if (m !== winMax) { winMax = m; A.initWinButtons(); } };
    $('wmin').addEventListener('click', () => PV.api.minimize());
    $('wmax').addEventListener('click', async () => { await PV.api.toggleMaximize(); setTimeout(syncMax, 120); });
    $('wclose').addEventListener('click', () => PV.api.closeWindow());
    PV.api.onResized(() => syncMax());
    A.initTopButtons();
    $('btnimport').addEventListener('click', () => menuAction('explore_pc'));
    $('btnexport').addEventListener('click', () => menuAction('export'));
    $('btnprint').addEventListener('click', () => PV.panels.printNow());
    $('btnsettings').addEventListener('click', () => menuAction('settings'));
    $('btnhelp').addEventListener('click', () => menuAction('help'));
    PV.bus.on('browsesel', () => { if (state.mode === 'browse') renderMenu(); });
    PV.bus.on('browsechanged', () => { if (state.mode === 'browse') renderMenu(); });
    $('btnundo').addEventListener('click', actions.undo);
    $('btnredo').addEventListener('click', actions.redo);
    $('btnsave').addEventListener('click', () => A.save());
    initToolbarTitles();
    $('fsprev').addEventListener('click', () => A.navigate(-1));
    $('fsnext').addEventListener('click', () => A.navigate(1));
    $('fsplay').addEventListener('click', () => (state.slideshow ? A.stopSlideshow() : A.startSlideshow()));
    $('fsexit').addEventListener('click', () => A.toggleFullscreen(false));
    $('viewarea').addEventListener('mousemove', () => { if ($('app').classList.contains('fs')) showFsBar(); });

    PV.bus.on('history', (d) => { if (d === state.cur) { updateHistoryButtons(); renderTabs(); updateTitle(); if (state.mode !== 'browse') renderMenu(); } });
    PV.bus.on('docchanged', (d) => {
      if (d !== state.cur) return;
      if (d.fit) PV.viewer.fitToWindow(d); else PV.viewer.constrain(d);
      PV.tools.select(state.tool);
      if (state.mode !== 'browse') renderMenu();
    });
    PV.bus.on('selchanged', () => { PV.tools._noSpacer = true; PV.tools.refreshPanel(); });
    PV.bus.on('objupdated', () => { PV.tools.refreshPanel(); });
    PV.bus.on('zoomchanged', () => { if ($('zoomsel')) { const dd = state.cur; const zz = dd ? Math.round(dd.zoom * 100) : 100; const sel = $('zoomsel'); let o = [...sel.options].find((x) => x.value === String(zz)); if (!o) { o = h('option', { value: zz }, zz + '%'); sel.appendChild(o); } sel.value = dd && dd.fit ? 'fit' : String(zz); } });

    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', async (e) => {
      if (/INPUT|TEXTAREA/.test((e.target || {}).tagName)) return;
      const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); await handleBlob(f); }
    });
    window.addEventListener('contextmenu', (e) => { if (!e.target.closest('#items, .ctxmenu, input, textarea')) e.preventDefault(); });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      for (const f of [...e.dataTransfer.files]) if (f.type.startsWith('image/')) await handleBlob(f);
    });
    PV.api.onFileDrop(async (paths) => { for (const p of paths) if (U.isImageExt(U.extname(p))) await A.openPath(p); });
    PV.api.onCloseRequested(async (ev) => {
      if (!A.anyDirty()) return;
      ev.preventDefault();
      for (const d of state.docs.slice()) { if (d.dirty && !(await A.confirmLeave(d))) return; d.dirty = false; }
      PV.api.destroyWindow();
    });

    await PV.browser.init();
    PV.tools.renderRail(); PV.tools.renderPanel(); renderMenu(); renderTabs(); renderBar(); updateEmpty();
    $('app').classList.remove('loading');
    A.setMode('browse');

    const args = (await PV.api.launchArgs()).filter((p) => U.isImageExt(U.extname(p)));
    if (args.length) { for (const p of args) await A.openPath(p); }
    else if (PV.api.inTauri) { PV.browser.started = true; await startBrowse(); }
    A.applyViewBg();
    await winReady;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await PV.api.showWindow();
    if (PV.api.inTauri && S.data.autoUpdate !== false) setTimeout(() => A.checkUpdates(true), 4000);
  };

  window.addEventListener('DOMContentLoaded', () => { A.init().catch((e) => { console.error(e); PV.api.showWindow(); document.body.appendChild(h('pre', { class: 'fatal' }, String(e.stack || e))); }); });
})();
