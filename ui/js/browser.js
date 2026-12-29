// File browser mode (like Windows Explorer / FastStone): drives, folders, thumbnails/list/details
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const ui = () => PV.ui;
  const B = {
    path: '', hist: [], hi: -1, entries: [], sel: new Set(), anchor: null, filter: '', filterOpen: false,
    clip: null, sort: { by: 'name', dir: 1 }, root: null, loadId: 0, drives: [], dirs: {},
  };

  const isImage = (e) => !e.is_dir && U.isImageExt(e.ext);
  B.images = () => B.entries.filter(isImage);

  B.init = async () => {
    B.dirs = await PV.api.dirs(); B.drives = await PV.api.listDrives();
    // watch for drives being plugged in / removed
    if (PV.api.inTauri) setInterval(B.watchDrives, 2000);
  };

  B.watchDrives = async () => {
    if (document.hidden || B.busyDrives) return;
    B.busyDrives = true;
    try {
      const now = await PV.api.listDrives();
      const sig = (l) => l.map((d) => d.path).join('|');
      if (sig(now) === sig(B.drives)) return;
      B.drives = now;
      if (PV.state.mode === 'browse') {
        if (B.path === '') B.render();
        else if (!now.some((d) => B.path.toLowerCase().startsWith(d.path.toLowerCase().replace(/[\\/]+$/, '')))) await B.go('');
      }
    } finally { B.busyDrives = false; }
  };

  // ---------- navigation ----------
  B.go = async (path, push = true) => {
    const id = ++B.loadId;
    B.sel.clear(); B.anchor = null; B.rootSel = null;
    if (path === '') {
      B.drives = await PV.api.listDrives();
      if (id !== B.loadId) return;
      B.path = ''; B.entries = [];
    } else {
      try {
        const list = await PV.api.listDir(path);
        if (id !== B.loadId) return;
        B.entries = list.filter((e) => e.is_dir || U.isImageExt(e.ext));
        B.path = path;
      } catch (e) {
        PV.ui.message(t('cannot_open_folder') + '\n' + String(e));
        return;
      }
    }
    if (push) { B.hist = B.hist.slice(0, B.hi + 1); B.hist.push(B.path); B.hi = B.hist.length - 1; }
    if (B.path) PV.settings.set('lastPath', B.path);
    B.sortEntries();
    B.render();
    PV.bus.emit('browsechanged');
  };
  B.back = () => { if (B.hi > 0) { B.hi--; B.go(B.hist[B.hi], false); } };
  B.forward = () => { if (B.hi < B.hist.length - 1) { B.hi++; B.go(B.hist[B.hi], false); } };
  B.up = () => { if (!B.path) return; B.go(U.isRoot(B.path) ? '' : U.dirname(B.path)); };
  B.refresh = () => B.go(B.path, false);
  B.canBack = () => B.hi > 0;
  B.canForward = () => B.hi < B.hist.length - 1;

  B.sortEntries = () => {
    const { by, dir } = B.sort;
    const key = { name: (e) => e.name, date: (e) => e.modified, size: (e) => e.size, type: (e) => e.ext };
    B.entries.sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
      const ka = key[by](a), kb = key[by](b);
      const r = typeof ka === 'string' ? U.naturalCompare(ka, kb) : ka - kb;
      return (r || U.naturalCompare(a.name, b.name)) * dir;
    });
  };

  B.visible = () => {
    const f = B.filter.trim().toLowerCase();
    return f ? B.entries.filter((e) => e.name.toLowerCase().includes(f)) : B.entries;
  };

  // root items: quick folders + drives
  function rootItems() {
    const q = [];
    const add = (k, p, icon) => { if (p) q.push({ name: t(k), path: p, icon }); };
    add('desktop', B.dirs.desktop, 'pc'); add('documents', B.dirs.documents, 'document'); add('pictures', B.dirs.pictures, 'image'); add('downloads', B.dirs.downloads, 'folder');
    return { quick: q, drives: B.drives };
  }

  // ---------- selection ----------
  B.selectedPaths = () => B.entries.filter((e) => B.sel.has(e.path)).map((e) => e.path);
  B.selectedImages = () => B.entries.filter((e) => B.sel.has(e.path) && isImage(e)).map((e) => e.path);

  function clickItem(e, ev) {
    const vis = B.visible();
    if (ev.shiftKey && B.anchor) {
      const a = vis.findIndex((x) => x.path === B.anchor), b = vis.findIndex((x) => x.path === e.path);
      if (!ev.ctrlKey) B.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) B.sel.add(vis[i].path);
    } else if (ev.ctrlKey || ev.metaKey) {
      if (B.sel.has(e.path)) B.sel.delete(e.path); else B.sel.add(e.path);
      B.anchor = e.path;
    } else { B.sel.clear(); B.sel.add(e.path); B.anchor = e.path; }
    B.updateSelectionUI();
  }

  // what the star button acts on: the selected folder / picture, otherwise the folder being viewed
  B.favTarget = () => {
    if (B.sel.size === 1) {
      const p = [...B.sel][0];
      const e = B.entries.find((x) => x.path === p);
      const S = PV.settings;
      const isDir = e ? !!e.is_dir : (S.data.favFolders.includes(p) ? true : (S.favImages.has(p) || /\.(jpe?g|png|webp|gif|bmp|tiff?|avif|heic|svg|ico)$/i.test(p) ? false : true));
      return { path: p, isDir };
    }
    return B.path ? { path: B.path, isDir: true } : null;
  };
  B.updateStar = () => {
    const el = document.getElementById('favstar'); if (!el) return;
    const f = B.favTarget(), on = !!f && PV.app.isFavorite(f.path, f.isDir);
    el.classList.toggle('on', on); el.disabled = !f;
    el.title = t(on ? 'remove_from_favorites' : 'add_to_favorites');
  };
  PV.bus.on('favchanged', () => B.updateStar());
  B.updateSelectionUI = () => {
    document.querySelectorAll('#browsearea .item').forEach((el) => el.classList.toggle('sel', B.sel.has(el.dataset.path)));
    const c = document.getElementById('selcount');
    if (c) c.textContent = B.sel.size ? t('n_selected', B.sel.size) : t('n_items', B.visible().length);
    B.updateStar();
    PV.bus.emit('browsesel');
  };

  B.openPathItem = (it) => PV.app.openFromBrowser(it.path);

  B.open = (e) => {
    if (e.is_dir) B.go(e.path);
    else if (isImage(e)) PV.app.openFromBrowser(e.path);
  };

  // open several images at once (each in its own tab); the first one stays in front
  B.openMany = async (list) => {
    const paths = list.map((e) => e.path);
    for (const p of paths) await PV.app.openFromBrowser(p);
    const first = PV.app.docByPath(paths[0]);
    if (first) { PV.app.switchDoc(first); PV.app.setMode('view'); }
  };

  // ---------- file operations ----------
  B.copy = (cut) => { const p = B.selectedPaths(); if (p.length) { B.clip = { paths: p, cut: !!cut }; PV.ui.toast(t(cut ? 'cut_n' : 'copied_n', p.length)); } };
  B.paste = async () => {
    if (!B.clip || !B.path) return;
    try {
      const res = await PV.api.copyPaths(B.clip.paths, B.path, B.clip.cut);
      if (B.clip.cut) B.clip = null;
      await B.refresh();
      res.forEach((p) => B.sel.add(p));
      B.updateSelectionUI();
    } catch (e) { PV.ui.message(String(e)); }
  };
  B.remove = async () => {
    const p = B.selectedPaths();
    if (!p.length) return;
    const ok = await ui().confirm(t('delete_confirm', p.length), t('delete'));
    if (!ok) return;
    try { await PV.api.deletePaths(p); await B.refresh(); } catch (e) { PV.ui.message(String(e)); }
  };
  // next free "New folder", "New folder (2)", "New folder (3)" ... name in the current folder
  const freeName = (base) => {
    const names = new Set(B.entries.map((e) => e.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let i = 2; i < 10000; i++) { const n = base + ' (' + i + ')'; if (!names.has(n.toLowerCase())) return n; }
    return base;
  };
  B.newFolder = async () => {
    if (!B.path) return;
    const name = await ui().prompt(t('new_folder_name'), freeName(t('new_folder_name')));
    if (!name) return;
    try { await PV.api.createDir(U.join(B.path, name)); await B.refresh(); } catch (e) { PV.ui.message(String(e)); }
  };
  // like Windows: the name (without the extension) is pre-selected; several files get the new name with a running number
  B.rename = async () => {
    const p = B.selectedPaths();
    if (!p.length) return;
    const splitExt = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, '']; };
    const first = U.basename(p[0]);
    if (p.length === 1) {
      const isDir = B.entries.some((e) => e.path === p[0] && e.is_dir);
      const name = await ui().prompt(t('rename'), first, isDir ? 0 : splitExt(first)[0].length);
      if (!name || name === first) return;
      try { await PV.api.renamePath(p[0], U.join(U.dirname(p[0]), name)); await B.refresh(); } catch (e) { PV.ui.message(String(e)); }
      return;
    }
    const base = await ui().prompt(t('rename') + ' (' + p.length + ')', splitExt(first)[0], splitExt(first)[0].length);
    if (!base) return;
    try {
      // two passes through temporary names, so numbers that collide with the old names of other selected files still work
      const tmp = [];
      for (let i = 0; i < p.length; i++) {
        const tp = U.join(U.dirname(p[i]), '.__imgglass_tmp_' + i + '_' + Date.now());
        await PV.api.renamePath(p[i], tp); tmp.push(tp);
      }
      for (let i = 0; i < p.length; i++) {
        const ext = splitExt(U.basename(p[i]))[1];
        await PV.api.renamePath(tmp[i], U.join(U.dirname(p[i]), base + ' (' + (i + 1) + ')' + ext));
      }
    } catch (e) { PV.ui.message(String(e)); }
    await B.refresh();
  };

  // ---------- context menu ----------
  function contextMenu(ev, e) {
    if (e && !B.sel.has(e.path)) { B.sel.clear(); B.sel.add(e.path); B.anchor = e.path; B.updateSelectionUI(); }
    const mode = PV.settings.data.viewMode;
    const setMode = (m) => () => { PV.settings.set('viewMode', m); PV.app.renderBar(); B.render(); };
    const items = [];
    if (e) items.push([t('open'), () => B.open(e), 'folder']);
    if (B.selectedImages().length) items.push([t('batch_export'), () => PV.app.openBatchFromBrowser(), 'layers']);
    if (B.selectedImages().length > 1) items.push([t('merge_images'), () => PV.app.openMergeFromBrowser(), 'merge']);
    if (items.length) items.push('-');
    items.push([t('back'), () => B.back(), 'back', { disabled: !B.canBack() }], [t('forward'), () => B.forward(), 'forward', { disabled: !B.canForward() }], [t('up'), () => B.up(), 'up', { disabled: !B.path }], '-',
      [t('view_thumbs'), setMode('thumbs'), 'grid', { on: mode === 'thumbs' }], [t('view_list'), setMode('list'), 'list', { on: mode === 'list' }], [t('view_details'), setMode('details'), 'details', { on: mode === 'details' }], '-',
      [t('new_folder'), () => B.newFolder(), 'plus', { disabled: !B.path }], [t('copy'), () => B.copy(false), 'copy'], [t('cut'), () => B.copy(true), 'cut'], [t('paste'), () => B.paste(), 'paste'],
      [t('rename'), () => B.rename(), 'pencil', { disabled: !B.selectedPaths().length }], [t('delete'), () => B.remove(), 'trash', { disabled: !B.selectedPaths().length }],
      [t('tool_props'), () => PV.tools.togglePanel('propsOff'), 'info', { on: PV.tools.panelOpen('propsOff') }], '-',
      [t('filter'), () => { B.toggleFilter(); PV.app.renderBar(); }, 'filter', { on: B.filterOpen }], [t('refresh'), () => B.refresh(), 'refresh']);
    const ft = e ? { path: e.path, isDir: !!e.is_dir } : (B.path ? { path: B.path, isDir: true } : null);
    if (ft) { const on = PV.app.isFavorite(ft.path, ft.isDir); items.push([t(on ? 'remove_from_favorites' : 'add_to_favorites'), () => PV.app.toggleFavorite(ft.path, ft.isDir), 'star', { on }]); }
    ui().popupMenu(ev, items);
  }

  // ---------- rendering ----------
  B.render = () => {
    const area = document.getElementById('browsearea');
    if (!area) return;
    area.innerHTML = '';
    // path bar
    const pathIn = h('input', { type: 'text', class: 'pathin', value: B.path || t('this_pc'), dir: 'ltr', spellcheck: 'false' });
    pathIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') B.go(pathIn.value.trim() === t('this_pc') ? '' : pathIn.value.trim()); ev.stopPropagation(); });
    const crumbs = h('div', { class: 'crumbs', dir: 'ltr' });
    if (B.path) {
      const parts = B.path.split(/[\\/]/).filter(Boolean);
      let acc = B.path.startsWith('/') ? '' : '';
      crumbs.appendChild(h('button', { type: 'button', class: 'crumb', onclick: () => B.go('') }, t('this_pc')));
      parts.forEach((p, i) => {
        acc = i === 0 ? (/^[A-Za-z]:$/.test(p) ? p + '\\' : (B.path.startsWith('/') ? '/' + p : p)) : U.join(acc, p);
        const target = acc;
        crumbs.appendChild(h('span', { class: 'crumbsep' }, '›'));
        crumbs.appendChild(h('button', { type: 'button', class: 'crumb', onclick: () => B.go(target) }, p));
      });
    } else crumbs.appendChild(h('span', { class: 'crumb static' }, t('this_pc')));
    const bar = h('div', { class: 'pathbar' }, ui().icon(B.path ? 'folder' : 'pc', 18), crumbs,
      ui().btn({ icon: 'star', title: t('add_to_favorites'), cls: 'icononly favstar', id: 'favstar', onClick: () => { const f = B.favTarget(); if (f) PV.app.toggleFavorite(f.path, f.isDir); } }),
      B.filterOpen ? h('input', { type: 'text', class: 'filterin', placeholder: t('filter_hint'), value: B.filter, oninput: (ev) => { B.filter = ev.target.value; renderItems(); }, id: 'filterin' }) : null);
    area.appendChild(bar);
    const box = h('div', { class: 'items', id: 'items', tabindex: '0' });
    area.appendChild(box);
    area.appendChild(h('div', { class: 'statusbar' }, h('span', { id: 'selcount' }, '')));
    box.addEventListener('contextmenu', (ev) => { if (ev.target === box || ev.target.classList.contains('emptyfolder')) contextMenu(ev, null); });
    // drag on an empty spot to select the files inside the rectangle (like Windows Explorer)
    box.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.target.closest('.item, th, button, input')) return;
      if (B.path === '') return;   // the import (home) page: single selection only, no drag rectangle
      const base = ev.ctrlKey || ev.shiftKey ? new Set(B.sel) : new Set();
      if (!base.size) { B.sel.clear(); B.rootSel = null; box.querySelectorAll('.rootitem.sel').forEach((x) => x.classList.remove('sel')); B.updateSelectionUI(); }
      const br = () => box.getBoundingClientRect();
      const ox = ev.clientX - br().left + box.scrollLeft, oy = ev.clientY - br().top + box.scrollTop;
      let rect = null, moved = false;
      box.setPointerCapture(ev.pointerId);
      const mv = (e) => {
        const b = br();
        const x = e.clientX - b.left + box.scrollLeft, y = e.clientY - b.top + box.scrollTop;
        if (!moved && Math.hypot(x - ox, y - oy) < 4) return;
        moved = true;
        if (!rect) { rect = h('div', { class: 'marquee' }); box.appendChild(rect); }
        const L = Math.min(ox, x), T2 = Math.min(oy, y), W = Math.abs(x - ox), H = Math.abs(y - oy);
        Object.assign(rect.style, { left: L + 'px', top: T2 + 'px', width: W + 'px', height: H + 'px' });
        const sel = new Set(base);
        box.querySelectorAll('.item:not(.rootitem)').forEach((el) => {
          const r = el.getBoundingClientRect();
          const l = r.left - b.left + box.scrollLeft, tp = r.top - b.top + box.scrollTop;
          if (l < L + W && l + r.width > L && tp < T2 + H && tp + r.height > T2) sel.add(el.dataset.path);
        });
        B.sel = sel;
        B.updateSelectionUI();
        // scroll while dragging near the edges
        if (e.clientY > b.bottom - 24) box.scrollTop += 14; else if (e.clientY < b.top + 24) box.scrollTop -= 14;
      };
      const up = () => { box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); if (rect) rect.remove(); };
      box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up);
    });
    renderItems();
    if (B.filterOpen) { const f = document.getElementById('filterin'); if (f && document.activeElement !== f) f.focus(); }
  };

  function icon(e) { return e.is_dir ? 'folder' : 'image'; }

  function renderItems() {
    const box = document.getElementById('items');
    if (!box) return;
    box.innerHTML = '';
    const mode = PV.settings.data.viewMode;
    box.className = 'items ' + mode;
    box.style.setProperty('--thumb', PV.settings.data.thumbSize + 'px');
    if (!B.path) {
      const r = rootItems();
      box.className = 'items thumbs root';
      const pick = (it, ev) => { box.querySelectorAll('.rootitem.sel').forEach((x) => x.classList.remove('sel')); ev.currentTarget.classList.add('sel'); B.rootSel = it; PV.bus.emit('browsesel'); };
      const mk = (title, list, iconFn, extra) => {
        if (!list.length) return;
        box.appendChild(h('div', { class: 'groupt' }, title));
        const grid = h('div', { class: 'groupgrid' });
        list.forEach((it) => grid.appendChild(h('button', { type: 'button', class: 'item rootitem', title: it.path || it.name, onclick: (ev) => pick(it, ev), ondblclick: () => (it.file ? B.openPathItem(it) : B.go(it.path)) },
          iconFn(it), h('div', { class: 'nm' }, it.name))));
        box.appendChild(grid);
      };
      const big = (name) => () => h('div', { class: 'ico big' }, ui().icon(name, 44));
      const favs = PV.settings.data.favFolders.map((p) => ({ name: U.basename(p) || p, path: p, is_dir: true, fav: true }))
        .concat(Array.from(PV.settings.favImages || []).map((p) => ({ name: U.basename(p), path: p, file: true, ext: U.extname(p), fav: true })));
      // favourites follow the quick-access folders in the same section
      mk(t('quick_access'), r.quick.concat(favs), (it) => (it.file ? U.pathImg(it.path, { class: 'thumbimg favthumb', loading: 'lazy', draggable: 'false' }) : h('div', { class: 'ico big' }, ui().icon(it.icon || 'folder', 44))));
      mk(t('drives'), r.drives.map((d) => ({ name: d.name, path: d.path, drive: true, total: d.total, free: d.free })), big('drive'));
      // screen capture: each button takes the picture right away
      box.appendChild(h('div', { class: 'groupt' }, t('screen_capture')));
      const cg = h('div', { class: 'groupgrid' });
      PV.capture.modes.forEach(([id, ic, key]) => cg.appendChild(h('button', { type: 'button', class: 'item rootitem capitem', title: t(key + '_hint'), onclick: () => PV.capture.run(id) },
        h('div', { class: 'ico big' }, ui().icon(ic, 40)), h('div', { class: 'nm' }, t(key)))));
      box.appendChild(cg);
      box.appendChild(h('div', { class: 'groupt' }, t('new_canvas')));
      const ng = h('div', { class: 'groupgrid' });
      ng.appendChild(h('button', { type: 'button', class: 'item rootitem capitem', title: t('new_canvas_hint'), onclick: () => PV.app.newCanvas() },
        h('div', { class: 'ico big' }, ui().icon('plus', 40)), h('div', { class: 'nm' }, t('new_canvas'))));
      box.appendChild(ng);
      B.updateSelectionUI();
      return;
    }
    const list = B.visible();
    if (!list.length) { box.appendChild(h('div', { class: 'emptyfolder' }, t('empty_folder'))); B.updateSelectionUI(); return; }
    if (mode === 'details') {
      const th = (key, label) => h('th', { class: 'sortable', onclick: () => { B.sort = { by: key, dir: B.sort.by === key ? -B.sort.dir : 1 }; B.sortEntries(); renderItems(); } },
        label, B.sort.by === key ? h('span', { class: 'sortarrow' }, B.sort.dir > 0 ? ' ▲' : ' ▼') : '');
      const tbl = h('table', { class: 'dtable' }, h('thead', null, h('tr', null, th('name', t('name')), th('date', t('file_date')), th('type', t('file_type')), th('size', t('file_size')))));
      const tb = h('tbody');
      list.forEach((e) => tb.appendChild(itemEl(e, 'row')));
      tbl.appendChild(tb);
      box.appendChild(tbl);
    } else list.forEach((e) => box.appendChild(itemEl(e, mode)));
    B.updateSelectionUI();
  }

  function itemEl(e, mode) {
    const handlers = {
      onclick: (ev) => clickItem(e, ev), ondblclick: () => B.open(e), oncontextmenu: (ev) => contextMenu(ev, e),
    };
    const typeName = e.is_dir ? t('folder') : (e.ext || '').toUpperCase();
    if (mode === 'row') {
      const tr = h('tr', Object.assign({ class: 'item row', dataset: { path: e.path } }, handlers),
        h('td', { class: 'nmcell' }, ui().icon(icon(e), 18), h('span', null, e.name)), h('td', null, U.fmtDate(e.modified)), h('td', null, typeName), h('td', null, e.is_dir ? '' : U.fmtSize(e.size)));
      return tr;
    }
    let pic;
    if (e.is_dir) pic = h('div', { class: 'ico big' }, ui().icon('folder', mode === 'list' ? 22 : 56));
    else if (mode === 'thumbs') pic = U.pathImg(e.path, { class: 'thumbimg', loading: 'lazy', decoding: 'async', draggable: 'false' });
    else pic = h('div', { class: 'ico' }, ui().icon('image', 20));
    return h('div', Object.assign({ class: 'item ' + mode, dataset: { path: e.path }, title: e.name }, handlers), pic, h('div', { class: 'nm' }, e.name));
  }

  B.toggleFilter = () => { B.filterOpen = !B.filterOpen; if (!B.filterOpen) B.filter = ''; B.render(); };

  // keyboard handling while browsing
  B.key = (ev) => {
    const vis = B.visible();
    if (ev.key === 'Enter') {
      const sel = B.selectedPaths().map((p) => B.entries.find((x) => x.path === p)).filter(Boolean);
      if (sel.length === 1) { B.open(sel[0]); return true; }
      const imgs = sel.filter(isImage);
      if (imgs.length) { B.openMany(imgs); return true; }
      return false;
    }
    if (ev.key === 'Delete') { B.remove(); return true; }
    if (ev.key === 'Backspace') { B.up(); return true; }
    if (ev.key === 'F2') { B.rename(); return true; }
    if (ev.key === 'F5') { B.refresh(); return true; }
    if ((ev.ctrlKey || ev.metaKey) && PV.settings.keyName(ev) === 'C') { B.copy(false); return true; }
    if ((ev.ctrlKey || ev.metaKey) && PV.settings.keyName(ev) === 'X') { B.copy(true); return true; }
    if ((ev.ctrlKey || ev.metaKey) && PV.settings.keyName(ev) === 'V') { B.paste(); return true; }
    if ((ev.ctrlKey || ev.metaKey) && PV.settings.keyName(ev) === 'A') { vis.forEach((e) => B.sel.add(e.path)); B.updateSelectionUI(); return true; }
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(ev.key) && vis.length) {
      const cur = vis.findIndex((e) => e.path === B.anchor);
      const first = document.querySelector('#items .item:not(.rootitem)');
      let cols = 1;
      if (first && PV.settings.data.viewMode === 'thumbs') { const box = document.getElementById('items'); cols = Math.max(1, Math.floor(box.clientWidth / (first.offsetWidth + 10))); }
      const rtl = PV.i18n.isRtl();
      let step = ev.key === 'ArrowRight' ? (rtl ? -1 : 1) : ev.key === 'ArrowLeft' ? (rtl ? 1 : -1) : ev.key === 'ArrowDown' ? cols : -cols;
      if (PV.settings.data.viewMode !== 'thumbs' && Math.abs(step) > 1) step = Math.sign(step);
      let n = cur < 0 ? 0 : U.clamp(cur + step, 0, vis.length - 1);
      if (!ev.shiftKey) B.sel.clear();
      B.sel.add(vis[n].path); B.anchor = vis[n].path; B.updateSelectionUI();
      const el = document.querySelector(`#items [data-path="${CSS.escape(vis[n].path)}"]`);
      if (el) el.scrollIntoView({ block: 'nearest' });
      return true;
    }
    return false;
  };

  PV.browser = B;
})();
