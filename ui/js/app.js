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

  async function loadFolder(path) {
    const dir = U.dirname(path);
    try {
      const list = (await PV.api.listDir(dir)).filter((e) => !e.is_dir && U.isImageExt(e.ext)).sort((a, b) => U.naturalCompare(a.name, b.name));
      state.folder = { dir, files: list.map((e) => e.path) };
      state.folder.index = state.folder.files.findIndex((p) => p.toLowerCase() === path.toLowerCase());
    } catch (e) { state.folder = { dir, files: [path], index: 0 }; }
    if (state.folder.index < 0) { state.folder.files.push(path); state.folder.index = state.folder.files.length - 1; }
  }

  A.openPath = async (path, opts = {}) => {
    const ex = A.docByPath(path);
    if (ex && !opts.replace) { A.switchDoc(ex); A.setMode('view'); return ex; }
    try {
      const { canvas, size } = await PV.api.loadCanvas(path);
      const d = new PV.Doc({ canvas, name: U.basename(path), path, fileSize: size });
      if (opts.replace && state.cur) {
        const i = state.docs.indexOf(state.cur);
        state.docs[i] = d;
      } else state.docs.push(d);
      await loadFolder(path);
      A.switchDoc(d);
      A.setMode('view');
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
    PV.tools.select(d ? state.tool : 'props');
    if (d) PV.viewer.fitToWindow(d);
    renderTabs(); renderStrip(); renderBar(); updateTitle(); updateEmpty();
    PV.viewer.requestRender();
  };

  A.closeDoc = async (d) => {
    if (d.dirty && !(await A.confirmLeave(d))) return;
    const i = state.docs.indexOf(d);
    state.docs.splice(i, 1);
    if (state.cur === d) {
      const next = state.docs[Math.min(i, state.docs.length - 1)] || null;
      state.cur = null;
      if (next) A.switchDoc(next); else { PV.tools.select('props'); state.folder = null; renderTabs(); renderStrip(); renderBar(); updateTitle(); updateEmpty(); PV.viewer.requestRender(); A.setMode('browse'); }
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
    if (!E_OK(ext)) { path += '.png'; ext = 'png'; }
    try {
      const canvas = d.composite();
      const o = PV.enc.defaults(); o.quality = 95; o.webpQuality = 95;
      const bytes = await PV.enc.encode(canvas, ext === 'jpe' || ext === 'jfif' ? 'jpg' : ext === 'avif' ? 'png' : ext, o);
      await PV.api.writeBytes(path, bytes);
      d.path = path; d.name = U.basename(path); d.fileSize = bytes.length; d.dirty = false; d.exif = null;
      renderTabs(); updateTitle(); renderBar();
      if (!state.folder || state.folder.dir !== U.dirname(path)) await loadFolder(path); else if (!state.folder.files.includes(path)) { state.folder.files.push(path); state.folder.files.sort(U.naturalCompare); }
      renderStrip();
      PV.ui.toast(t('saved_as', d.name));
      if (PV.state.tool === 'props') PV.tools.renderPanel();
      return true;
    } catch (e) { PV.ui.message(t('save_failed') + '\n' + String(e.message || e)); return false; }
  };
  const E_OK = (ext) => ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'bmp', 'gif', 'webp', 'ico', 'pdf'].includes(ext);

  // ======================= navigation (view mode) =======================
  A.navigate = async (delta) => {
    const f = state.folder;
    if (!f || f.files.length < 2) return;
    const i = (f.index + delta + f.files.length) % f.files.length;
    await A.openInCurrent(f.files[i]);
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
    if (mode === 'view' && state.cur) PV.viewer.fitToWindow(state.cur);
  };

  async function startBrowse() {
    const B = PV.browser;
    const loc = S.data.startLocation;
    let p = '';
    if (loc === 'documents') p = B.dirs.documents || '';
    else if (loc === 'pictures') p = B.dirs.pictures || '';
    else if (loc === 'last') p = S.data.lastPath || '';
    await B.go(p);
  }

  A.toggleBrowse = () => { if (state.mode === 'view') A.setMode('browse'); else if (state.cur) A.setMode('view'); };

  A.showPanel = (titleKey, el, menuId) => {
    if (state.mode === 'view' && state.cur && state.tool !== 'props') { /* keep tool state */ }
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
    if (state.cur && state.tool === 'image' && state.mode === 'view') await PV.insertImageCanvas(canvas);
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
  A.toggleFavoriteImage = () => {
    const d = state.cur;
    if (!d || !d.path) { PV.ui.toast(t('save_first')); return; }
    if (S.favImages.has(d.path)) S.favImages.delete(d.path); else S.favImages.add(d.path);
    S.saveFavs(); renderBar();
    PV.ui.toast(t(S.favImages.has(d.path) ? 'added_to_favorites' : 'removed_from_favorites'));
  };

  A.openBatchFromBrowser = () => A.showPanel('batch_export', PV.exporter.batchPanel(PV.browser.selectedImages()), 'export_batch');
  A.openMergeFromBrowser = () => A.showPanel('merge_images', PV.exporter.mergePanel(PV.browser.selectedImages()), 'export_merge');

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
  function renderStrip() {
    const el = $('thumbs');
    el.innerHTML = '';
    const f = state.folder;
    const show = state.mode === 'view' && f && f.files.length > 0;
    el.hidden = !show;
    if (!show) return;
    const prev = ui().btn({ icon: 'chevl', cls: 'icononly stripnav', title: t('prev_image'), onClick: () => A.navigate(-1) });
    const next = ui().btn({ icon: 'chevr', cls: 'icononly stripnav', title: t('next_image'), onClick: () => A.navigate(1) });
    const track = h('div', { class: 'strip', id: 'striptrack' });
    f.files.forEach((p, i) => track.appendChild(h('button', {
      type: 'button', class: 'sthumb' + (i === f.index ? ' on' : ''), title: U.basename(p),
      onclick: () => { if (i !== f.index) A.openInCurrent(p); },
    }, h('img', { src: PV.api.fileUrl(p), loading: 'lazy', decoding: 'async', draggable: 'false' }))));
    el.appendChild(prev); el.appendChild(track); el.appendChild(next);
    const cur = track.querySelector('.on');
    if (cur) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  A.renderStrip = renderStrip;

  // ======================= bottom bar =======================
  function bb(icon, key, onClick, extra = {}) {
    return h('button', { type: 'button', class: 'bbtn' + (extra.on ? ' on' : '') + (extra.cls ? ' ' + extra.cls : ''), id: extra.id, title: t(key), disabled: extra.disabled, onclick: onClick },
      ui().icon(icon, 22), h('span', { class: 'lbl' }, t(key)));
  }

  function renderBar() {
    const bar = $('bottombar');
    bar.innerHTML = '';
    const d = state.cur;
    if (state.mode === 'panel') { bar.hidden = true; return; }
    bar.hidden = false;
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
        bb('fliph', 'flip_h', () => d && PV.edit.flip(d, true)), bb('flipv', 'flip_v', () => d && PV.edit.flip(d, false)), h('div', { class: 'barsep' }),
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
        bb('plus', 'new_folder', () => B.newFolder()), bb('copy', 'copy', () => B.copy(false)), bb('cut', 'cut', () => B.copy(true)), bb('paste', 'paste', () => B.paste()), bb('trash', 'delete', () => B.remove()),
        h('div', { class: 'barsep' }),
        bb('filter', 'filter', () => { B.toggleFilter(); renderBar(); }, { on: B.filterOpen }),
        bb('refresh', 'refresh', () => B.refresh())));
      if (mode === 'thumbs') bar.appendChild(h('div', { class: 'thumbslider' }, ui().slider({ label: '', min: 80, max: 260, value: S.data.thumbSize, onInput: (v) => { S.data.thumbSize = v; document.getElementById('items') && document.getElementById('items').style.setProperty('--thumb', v + 'px'); }, onChange: () => S.save() }).el));
    }
  }
  A.renderBar = renderBar;
  PV.bus.on('browsechanged', () => { if (PV.state.mode === 'browse') renderBar(); });

  // ======================= right menu =======================
  const MENU = [
    { id: 'explore', icon: 'folder', key: 'menu_explore', items: [['explore_pc', 'pc', 'explore_pc'], ['explore_docs', 'document', 'documents'], ['explore_pics', 'image', 'pictures'], ['explore_favs', 'star', 'favorites']] },
    { id: 'import', icon: 'camera', key: 'menu_import', items: [['import_scanner', 'scanner', 'import_scanner'], ['import_camera', 'camera', 'import_camera'], ['import_capture', 'screen', 'screen_capture']] },
    { id: 'export', icon: 'export', key: 'menu_export', items: [['export_image', 'upload', 'export_image'], ['export_batch', 'layers', 'batch_export'], ['export_merge', 'merge', 'merge_images']] },
    { id: 'print', icon: 'print', key: 'menu_print', single: true },
    { id: 'settings', icon: 'settings', key: 'menu_settings', single: true },
    { id: 'help', icon: 'help', key: 'menu_help', single: true },
  ];

  async function menuAction(id) {
    const B = PV.browser;
    activeMenu = id;
    switch (id) {
      case 'explore_pc': A.setMode('browse'); await B.go(''); break;
      case 'explore_docs': A.setMode('browse'); await B.go(B.dirs.documents || ''); break;
      case 'explore_pics': A.setMode('browse'); await B.go(B.dirs.pictures || ''); break;
      case 'explore_favs': A.showPanel('favorites', PV.panels.favoritesPanel(), id); break;
      case 'import_scanner': PV.capture.importFrom('scanner'); break;
      case 'import_camera': PV.capture.importFrom('camera'); break;
      case 'import_capture': A.showPanel('screen_capture', PV.capture.panel(), id); break;
      case 'export_image': A.showPanel('export_image', PV.exporter.exportPanel(), id); break;
      case 'export_batch': A.showPanel('batch_export', PV.exporter.batchPanel(B.selectedImages()), id); break;
      case 'export_merge': A.showPanel('merge_images', PV.exporter.mergePanel(B.selectedImages()), id); break;
      case 'print': A.showPanel('menu_print', PV.panels.printPanel(), id); break;
      case 'settings': A.showPanel('menu_settings', PV.panels.settingsPanel(), id); break;
      case 'help': A.showPanel('menu_help', PV.panels.helpPanel(), id); break;
      default: break;
    }
    renderMenu();
  }

  function renderMenu() {
    const m = $('menu');
    m.innerHTML = '';
    MENU.forEach((sec) => {
      const open = sec.single ? false : menuOpen[sec.id];
      const childActive = !sec.single && sec.items.some((it) => it[0] === activeMenu);
      const head = h('button', {
        type: 'button', class: 'mhead' + (childActive ? ' childactive' : '') + (sec.single && activeMenu === sec.id ? ' active' : ''), title: t(sec.key),
        onclick: () => { if (sec.single) menuAction(sec.id); else { menuOpen[sec.id] = !menuOpen[sec.id]; renderMenu(); } },
      }, ui().icon(sec.icon, 22), h('span', { class: 'lbl' }, t(sec.key)), sec.single ? null : h('span', { class: 'chev' }, ui().icon(open ? 'chevu' : 'chevd', 16)));
      m.appendChild(head);
      if (open) {
        const box = h('div', { class: 'msub' });
        sec.items.forEach(([id, icon, key]) => box.appendChild(h('button', { type: 'button', class: 'mitem' + (activeMenu === id ? ' active' : ''), title: t(key), onclick: () => menuAction(id) }, ui().icon(icon, 20), h('span', { class: 'lbl' }, t(key)))));
        if (sec.id === 'explore') S.data.favFolders.forEach((p) => box.appendChild(h('button', { type: 'button', class: 'mitem fav', title: p, onclick: () => { A.setMode('browse'); PV.browser.go(p); activeMenu = 'explore_favs'; renderMenu(); } }, ui().icon('folder', 16), h('span', { class: 'lbl' }, U.basename(p) || p))));
        m.appendChild(box);
      }
    });
  }
  A.renderMenu = renderMenu;

  // ======================= language / theme / labels =======================
  A.applyTheme = () => { document.documentElement.dataset.theme = S.data.theme; };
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
    $('btnundo').title = t('undo'); $('btnredo').title = t('redo'); $('btnsave').title = t('save'); $('btnadd').title = t('open_image');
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
    del: () => { if (state.cur && PV.oe.selected().length) PV.oe.remove(); else A.deleteCurrentFile(); },
    selectAll: () => state.cur && state.cur.selectAll(), deselect: () => state.cur && state.cur.clearMask(), invertSelection: () => state.cur && state.cur.invertMask(),
    copyImage: () => A.copyImage(), closeTab: () => state.cur && A.closeDoc(state.cur),
  };
  const VIEW_ONLY = ['zoomIn', 'zoomOut', 'fit', 'actual', 'rotateLeft', 'rotateRight', 'flipH', 'flipV', 'favorite', 'next', 'prev', 'toggleBrowse', 'del', 'selectAll', 'deselect', 'invertSelection', 'copyImage', 'undo', 'redo', 'slideshow'];

  function onKey(e) {
    if (document.querySelector('.overlay, .regionov')) { if (e.key === 'Escape') { const ov = document.querySelector('.overlay'); } return; }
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
      if (e.key === 'Enter' && state.tool === 'crop') { PV.tools.cropApply(); e.preventDefault(); return; }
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
    PV.i18n.setLang(S.data.lang);
    A.applyTheme();
    A.applyLabels();
    PV.tools.initGrips();
    PV.viewer.init($('cv'));
    state.mode = 'browse';
    $('emptytext').textContent = t('empty_view');
    $('emptybtn').addEventListener('click', actions.open);
    $('btnadd').addEventListener('click', actions.open);
    $('btnundo').addEventListener('click', actions.undo);
    $('btnredo').addEventListener('click', actions.redo);
    $('btnsave').addEventListener('click', () => A.save());
    initToolbarTitles();
    $('fsprev').addEventListener('click', () => A.navigate(-1));
    $('fsnext').addEventListener('click', () => A.navigate(1));
    $('fsplay').addEventListener('click', () => (state.slideshow ? A.stopSlideshow() : A.startSlideshow()));
    $('fsexit').addEventListener('click', () => A.toggleFullscreen(false));
    $('viewarea').addEventListener('mousemove', () => { if ($('app').classList.contains('fs')) showFsBar(); });

    PV.bus.on('history', (d) => { if (d === state.cur) { updateHistoryButtons(); renderTabs(); updateTitle(); } });
    PV.bus.on('docchanged', (d) => {
      if (d !== state.cur) return;
      if (d.fit) PV.viewer.fitToWindow(d); else PV.viewer.constrain(d);
      PV.tools.select(state.tool);
    });
    PV.bus.on('selchanged', () => { PV.tools.refreshPanel(); });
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
  };

  window.addEventListener('DOMContentLoaded', () => { A.init().catch((e) => { console.error(e); document.body.appendChild(h('pre', { class: 'fatal' }, String(e.stack || e))); }); });
})();
