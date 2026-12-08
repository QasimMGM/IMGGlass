// Panels shown in the main area: Print, Settings, Help, Favorites
(function () {
  const U = PV.util;
  const h = PV.h;
  const t = (...a) => PV.t(...a);
  const ui = () => PV.ui;
  const S = () => PV.settings;
  const P = {};

  const CFG = window.PV_CONFIG || {};

  // ======================= Print =======================
  const PAPERS = { a4: [210, 297], a5: [148, 210], a3: [297, 420], letter: [215.9, 279.4], legal: [215.9, 355.6], '10x15': [100, 150], '13x18': [130, 180], '4x6': [101.6, 152.4], '5x7': [127, 177.8] };

  function pageCells(pw, ph, o, count) {
    const m = o.margin;
    let cols = 1, rows = 1;
    const portrait = ph >= pw;
    if (o.perPage === 2) { cols = portrait ? 1 : 2; rows = portrait ? 2 : 1; }
    else if (o.perPage === 4) { cols = 2; rows = 2; }
    else if (o.perPage === 6) { cols = portrait ? 2 : 3; rows = portrait ? 3 : 2; }
    else if (o.perPage === 9) { cols = 3; rows = 3; }
    const gap = o.perPage > 1 ? 4 : 0;
    const cw = (pw - 2 * m - gap * (cols - 1)) / cols, ch = (ph - 2 * m - gap * (rows - 1)) / rows;
    const cells = [];
    for (let i = 0; i < Math.min(count, cols * rows); i++) cells.push({ x: m + (i % cols) * (cw + gap), y: m + Math.floor(i / cols) * (ch + gap), w: cw, h: ch });
    return cells;
  }

  P.printPanel = () => {
    const root = h('div', { class: 'panelcol wide' });
    const d = PV.state.cur;
    const o = { paper: 'a4', orient: 'auto', fit: 'fit', margin: 10, copies: 1, perPage: 1 };
    const list = PV.exporter.imageList(d ? [{ id: d.id, name: d.name, canvas: d.composite() }] : [], () => draw());
    const preview = h('div', { class: 'paperprev' });
    const pageDims = (first) => {
      let [w, hh] = PAPERS[o.paper];
      const land = o.orient === 'landscape' || (o.orient === 'auto' && first && first.canvas && first.canvas.width > first.canvas.height);
      if (o.orient === 'portrait') return [w, hh];
      return land ? [hh, w] : [w, hh];
    };
    const imgSrc = new Map();
    function draw() {
      preview.innerHTML = '';
      if (!list.items.length) return;
      const per = o.perPage;
      const [pw, ph] = pageDims(list.items[0]);
      const k = Math.min(300 / pw, 380 / ph);
      const pages = Math.ceil(list.items.length / per);
      for (let pg = 0; pg < Math.min(pages, 3); pg++) {
        const sheet = h('div', { class: 'sheet', style: { width: pw * k + 'px', height: ph * k + 'px' } });
        const its = list.items.slice(pg * per, pg * per + per);
        pageCells(pw, ph, o, its.length).forEach((c, i) => {
          const it = its[i];
          const box = h('div', { class: 'cell', style: { left: c.x * k + 'px', top: c.y * k + 'px', width: c.w * k + 'px', height: c.h * k + 'px' } });
          const src = it.path ? PV.api.fileUrl(it.path) : (imgSrc.get(it.id) || (() => { const u = U.resizeCanvas(it.canvas, Math.min(600, it.canvas.width), Math.min(600, it.canvas.width) * it.canvas.height / it.canvas.width).toDataURL('image/jpeg', 0.8); imgSrc.set(it.id, u); return u; })());
          box.appendChild(h('img', { src, style: { objectFit: o.fit === 'fit' ? 'contain' : o.fit === 'fill' ? 'cover' : 'fill' } }));
          sheet.appendChild(box);
        });
        preview.appendChild(sheet);
      }
      if (pages > 3) preview.appendChild(h('div', { class: 'hint' }, t('more_pages', pages - 3)));
    }
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('images_to_print')), list.el));
    const re = () => draw();
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('print_settings')),
      ui().select({ label: t('paper'), value: o.paper, onChange: (v) => { o.paper = v; re(); }, options: Object.keys(PAPERS).map((k) => ({ v: k, l: k === '4x6' ? '4×6 in' : k === '5x7' ? '5×7 in' : k === '10x15' ? '10×15 cm' : k === '13x18' ? '13×18 cm' : k.toUpperCase() })) }).el,
      ui().select({ label: t('orientation'), value: o.orient, onChange: (v) => { o.orient = v; re(); }, options: [{ v: 'auto', l: t('auto') }, { v: 'portrait', l: t('portrait') }, { v: 'landscape', l: t('landscape') }] }).el,
      ui().select({ label: t('fit_mode'), value: o.fit, onChange: (v) => { o.fit = v; re(); }, options: [{ v: 'fit', l: t('fit_contain') }, { v: 'fill', l: t('fit_cover') }, { v: 'stretch', l: t('fit_stretch') }] }).el,
      ui().select({ label: t('per_page'), value: o.perPage, onChange: (v) => { o.perPage = +v; re(); }, options: [1, 2, 4, 6, 9].map((n) => ({ v: n, l: String(n) })) }).el,
      ui().slider({ label: t('margin_mm'), min: 0, max: 40, value: o.margin, unit: 'mm', onInput: (v) => { o.margin = v; re(); } }).el,
      ui().num({ label: t('copies'), value: o.copies, min: 1, max: 99, onChange: (v) => { o.copies = Math.max(1, v || 1); } }).el));
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('preview')), preview));
    root.appendChild(h('div', { class: 'hint' }, t('print_hint')));
    root.appendChild(h('div', { class: 'applyrow' }, ui().btn({
      label: t('print'), icon: 'print', cls: 'primary', onClick: async () => {
        if (!list.items.length) { PV.ui.toast(t('list_empty')); return; }
        await doPrint(list.items, o, pageDims);
      },
    })));
    draw();
    return root;
  };

  async function doPrint(items, o, pageDims) {
    const urls = [];
    const root = h('div', { id: 'printroot' });
    const [pw, ph] = pageDims(items[0]);
    const per = o.perPage;
    const pages = [];
    for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
    const srcOf = async (it) => {
      const cv = it.canvas || (await PV.api.loadCanvas(it.path)).canvas;
      const k = Math.min(1, 3200 / Math.max(cv.width, cv.height));
      const c = k < 1 ? U.resizeCanvas(cv, cv.width * k, cv.height * k) : cv;
      const blob = await U.canvasToBlob(U.flattenOn(c, '#ffffff'), 'image/jpeg', 0.95);
      const u = URL.createObjectURL(blob); urls.push(u); return u;
    };
    for (const group of pages) {
      const page = h('div', { class: 'ppage', style: { width: pw + 'mm', height: ph + 'mm' } });
      const cells = pageCells(pw, ph, o, group.length);
      for (let i = 0; i < group.length; i++) {
        const c = cells[i];
        page.appendChild(h('img', { src: await srcOf(group[i]), style: { position: 'absolute', left: c.x + 'mm', top: c.y + 'mm', width: c.w + 'mm', height: c.h + 'mm', objectFit: o.fit === 'fit' ? 'contain' : o.fit === 'fill' ? 'cover' : 'fill' } }));
      }
      for (let n = 0; n < o.copies; n++) root.appendChild(n === 0 ? page : page.cloneNode(true));
    }
    const style = h('style', null, `@page { size: ${pw}mm ${ph}mm; margin: 0; }`);
    document.head.appendChild(style);
    document.body.appendChild(root);
    document.body.classList.add('printing');
    const cleanup = () => { document.body.classList.remove('printing'); root.remove(); style.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => { try { window.print(); } catch (e) { PV.ui.message(String(e)); cleanup(); } }, 250);
    setTimeout(cleanup, 180000);
  }

  // ======================= Settings =======================
  const THEMES = [['dark', 'theme_dark'], ['midnight', 'theme_midnight'], ['light', 'theme_light'], ['black', 'theme_black']];

  P.settingsPanel = () => {
    const root = h('div', { class: 'panelcol wide' });
    const pages = { gen: h('div'), sc: h('div'), ai: h('div') };
    const D = S().data;
    const sec = (title, ...kids) => h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t(title)), ...kids);

    pages.gen.appendChild(sec('set_general',
      ui().select({ label: t('language'), value: D.lang, options: [{ v: 'ar', l: 'العربية' }, { v: 'en', l: 'English' }], onChange: (v) => { S().set('lang', v); PV.app.applyLanguage(); } }).el,
      ui().select({ label: t('theme'), value: D.theme, options: THEMES.map(([v, k]) => ({ v, l: t(k) })), onChange: (v) => { S().set('theme', v); PV.app.applyTheme(); } }).el,
      ui().select({
        label: t('units'), value: D.units, onChange: (v) => S().set('units', v),
        options: [{ v: 'px', l: t('u_px') }, { v: 'mm', l: t('u_mm') }, { v: 'cm', l: t('u_cm') }, { v: 'in', l: t('u_in') }],
      }).el,
      ui().select({
        label: t('undo_limit'), value: String(D.undoLimit), onChange: (v) => S().set('undoLimit', Number(v)),
        options: [10, 25, 50, 100, 200, 500].map((n) => ({ v: String(n), l: String(n) })),
      }).el,
      h('div', { class: 'hint' }, t('undo_limit_hint'))));

    const lab = (key, label) => ui().check({ label: t(label), value: D[key], onChange: (v) => { S().set(key, v); PV.app.applyLabels(); } }).el;
    pages.gen.appendChild(sec('set_names', h('div', { class: 'hint' }, t('names_hint')),
      lab('labelsMenu', 'names_menu'), lab('labelsRail', 'names_rail'), lab('labelsViewBar', 'names_viewbar'), lab('labelsBrowseBar', 'names_browsebar')));

    pages.gen.appendChild(sec('set_browsing',
      ui().select({
        label: t('start_location'), value: D.startLocation, onChange: (v) => S().set('startLocation', v),
        options: [{ v: 'pc', l: t('this_pc') }, { v: 'documents', l: t('documents') }, { v: 'pictures', l: t('pictures') }, { v: 'last', l: t('last_location') }],
      }).el,
      ui().select({
        label: t('default_view'), value: D.viewMode, onChange: (v) => { S().set('viewMode', v); },
        options: [{ v: 'thumbs', l: t('view_thumbs') }, { v: 'list', l: t('view_list') }, { v: 'details', l: t('view_details') }],
      }).el,
      ui().slider({ label: t('thumb_size'), min: 80, max: 260, value: D.thumbSize, unit: 'px', onChange: (v) => S().set('thumbSize', v) }).el,
      ui().slider({ label: t('slide_seconds'), min: 1, max: 30, value: D.slideSeconds, unit: 's', onChange: (v) => S().set('slideSeconds', v) }).el));

    const dirRow = (key, label) => {
      const lab = h('div', { class: 'folderlbl', dir: 'ltr' }, D.exportDirs[key] || t('not_set'));
      return h('div', { class: 'dirrow' }, h('div', { class: 'flabel' }, t(label)), h('div', { class: 'folderrow' }, lab,
        ui().btn({ icon: 'folder', label: t('choose_folder'), onClick: async () => { const p = await PV.api.pickFolder(); if (p) { D.exportDirs[key] = p; S().save(); lab.textContent = p; } } }),
        ui().btn({ icon: 'close', cls: 'icononly', title: t('clear'), onClick: () => { D.exportDirs[key] = ''; S().save(); lab.textContent = t('not_set'); } })));
    };
    pages.gen.appendChild(sec('set_export_dirs', dirRow('single', 'export_image'), dirRow('batch', 'batch_export'), dirRow('merge', 'merge_images'), dirRow('capture', 'screen_capture')));

    pages.gen.appendChild(sec('set_default_app', h('div', { class: 'hint' }, t('default_app_hint')),
      h('div', { class: 'btnrow' }, ui().btn({ icon: 'settings', label: t('open_default_apps'), onClick: () => PV.api.openSystem('ms-settings:defaultapps').catch((e) => PV.ui.message(String(e))) }))));

    // shortcuts
    const table = h('div', { class: 'sctable' });
    const rows = {};
    const labelOf = (a) => t('sc_' + a);
    function renderShortcuts() {
      table.innerHTML = '';
      Object.keys(PV.settings.defaultShortcuts).forEach((a) => {
        const btn = h('button', { type: 'button', class: 'btn sckey', dir: 'ltr' }, D.shortcuts[a] || t('none'));
        btn.addEventListener('click', () => {
          btn.textContent = t('press_keys'); btn.classList.add('on');
          if (PV.settings.MOUSE_ACTIONS.includes(a)) {
            // mouse shortcut: wait for a click or wheel turn together with the modifier keys
            const done = (combo) => {
              window.removeEventListener('mousedown', onMouse, true); window.removeEventListener('wheel', onWheel, true); window.removeEventListener('keydown', onEsc, true);
              btn.classList.remove('on');
              if (combo === null) { btn.textContent = D.shortcuts[a] || t('none'); return; }
              if (combo === '') D.shortcuts[a] = '';
              else {
                const other = Object.keys(D.shortcuts).find((x) => x !== a && D.shortcuts[x] === combo);
                if (other) D.shortcuts[other] = '';
                D.shortcuts[a] = combo;
                if (other) PV.ui.toast(t('shortcut_moved', labelOf(other)));
              }
              S().save(); renderShortcuts();
            };
            const onMouse = (ev) => { if (ev.target === btn) return; ev.preventDefault(); ev.stopPropagation(); done(S().mouseCombo(ev, 'Click')); };
            const onWheel = (ev) => { ev.preventDefault(); ev.stopPropagation(); done(S().mouseCombo(ev, 'Wheel')); };
            const onEsc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(null); } else if (ev.key === 'Backspace') { ev.preventDefault(); ev.stopPropagation(); done(''); } };
            window.addEventListener('mousedown', onMouse, true); window.addEventListener('wheel', onWheel, { capture: true, passive: false }); window.addEventListener('keydown', onEsc, true);
            return;
          }
          const onKey = (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            const combo = S().combo(ev);
            if (!combo) return;
            window.removeEventListener('keydown', onKey, true);
            btn.classList.remove('on');
            if (ev.key === 'Escape') { btn.textContent = D.shortcuts[a] || t('none'); return; }
            if (ev.key === 'Backspace' && !ev.ctrlKey) { D.shortcuts[a] = ''; S().save(); renderShortcuts(); return; }
            const other = Object.keys(D.shortcuts).find((x) => x !== a && D.shortcuts[x] === combo);
            if (other) D.shortcuts[other] = '';
            D.shortcuts[a] = combo; S().save(); renderShortcuts();
            if (other) PV.ui.toast(t('shortcut_moved', labelOf(other)));
          };
          window.addEventListener('keydown', onKey, true);
        });
        table.appendChild(h('div', { class: 'scrow' }, h('span', null, labelOf(a)), btn));
      });
    }
    pages.ai.appendChild(PV.models.settingsSection());
    renderShortcuts();
    pages.sc.appendChild(sec('set_shortcuts', h('div', { class: 'hint' }, t('shortcuts_hint')), table,
      h('div', { class: 'btnrow' }, ui().btn({ icon: 'refresh', label: t('reset_shortcuts'), onClick: () => { D.shortcuts = Object.assign({}, PV.settings.defaultShortcuts); S().save(); renderShortcuts(); } }))));
    const TABS = [['gen', 'set_tab_general'], ['sc', 'set_tab_shortcuts'], ['ai', 'set_tab_ai']];
    const bar = h('div', { class: 'tabsmall tabsrow' });
    const show = (k) => {
      P._setTab = k;
      TABS.forEach(([id]) => { pages[id].style.display = id === k ? '' : 'none'; });
      [...bar.children].forEach((b, i) => b.classList.toggle('on', TABS[i][0] === k));
    };
    TABS.forEach(([id, key]) => bar.appendChild(h('button', { type: 'button', class: 'tabbtn', onclick: () => show(id) }, t(key))));
    root.appendChild(bar);
    TABS.forEach(([id]) => root.appendChild(pages[id]));
    show(P._setTab || 'gen');
    // full tab names: shrink the font only as much as needed so the three tabs stay on one row
    const fitTabs = () => { bar.style.fontSize = ''; let fs = 13; while (bar.scrollWidth > bar.clientWidth + 1 && fs > 10.5) { fs -= 0.5; bar.style.fontSize = fs + 'px'; } };
    requestAnimationFrame(() => { fitTabs(); requestAnimationFrame(fitTabs); });
    new ResizeObserver(fitTabs).observe(bar);
    return root;
  };

  // ======================= Help =======================
  P.helpPanel = () => {
    const root = h('div', { class: 'panelcol wide' });
    root.appendChild(h('div', { class: 'psec about' },
      h('div', { class: 'logo' }, h('img', { src: 'img/icon.png', width: 96, height: 96, alt: 'IMGGlass' })),
      h('div', { class: 'appname' }, 'IMGGlass'),
      h('div', { class: 'kv' }, h('div', { class: 'k' }, t('version') + ':'), h('div', { class: 'v' }, CFG.version || '0.1.0')),
      h('div', { class: 'kv' }, h('div', { class: 'k' }, t('website') + ':'), h('div', { class: 'v' }, CFG.website ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); PV.api.openSystem(CFG.website); } }, CFG.website) : t('not_set'))),
      h('div', { class: 'btnrow' }, ui().btn({
        icon: 'refresh', label: t('check_updates'), onClick: () => {
          if (!CFG.releasesUrl) { PV.ui.message(t('updates_not_configured')); return; }
          PV.api.openSystem(CFG.releasesUrl).catch((e) => PV.ui.message(String(e)));
        },
      }))));
    const topics = [
      ['help_view_t', 'help_view_b'], ['help_browse_t', 'help_browse_b'], ['help_edit_t', 'help_edit_b'], ['help_obj_t', 'help_obj_b'],
      ['help_select_t', 'help_select_b'], ['help_ai_t', 'help_ai_b'], ['help_export_t', 'help_export_b'], ['help_capture_t', 'help_capture_b'], ['help_keys_t', 'help_keys_b'],
    ];
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('help_file')),
      topics.map(([a, b]) => h('details', { class: 'helpitem' }, h('summary', null, t(a)), h('div', { class: 'helpbody' }, t(b).split('\n').map((l) => h('p', null, l)))))));
    return root;
  };

  // ======================= Favorites =======================
  P.favoritesPanel = () => {
    const root = h('div', { class: 'panelcol wide' });
    const D = S().data;
    const render = () => {
      root.innerHTML = '';
      const foldersBox = h('div', { class: 'favlist' });
      if (!D.favFolders.length) foldersBox.appendChild(h('div', { class: 'hint pad' }, t('no_fav_folders')));
      D.favFolders.forEach((p, i) => foldersBox.appendChild(h('div', { class: 'favrow' }, ui().icon('star', 18),
        h('button', { type: 'button', class: 'favname', dir: 'ltr', onclick: () => { PV.app.setMode('browse'); PV.browser.go(p); } }, p),
        ui().btn({ icon: 'close', cls: 'icononly', title: t('remove'), onClick: () => { D.favFolders.splice(i, 1); S().save(); PV.app.renderMenu(); render(); } }))));
      root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('fav_folders')), foldersBox,
        h('div', { class: 'btnrow' }, ui().btn({ icon: 'plus', label: t('add_folder'), onClick: async () => { const p = await PV.api.pickFolder(); if (p) PV.app.addFavoriteFolder(p, true); render(); } }))));
      const imgs = [...S().favImages];
      const grid = h('div', { class: 'favgrid' });
      if (!imgs.length) grid.appendChild(h('div', { class: 'hint pad' }, t('no_fav_images')));
      imgs.forEach((p) => grid.appendChild(h('button', { type: 'button', class: 'favimg', title: p, onclick: () => PV.app.openFromBrowser(p) }, h('img', { src: PV.api.fileUrl(p), loading: 'lazy' }), h('span', null, U.basename(p)))));
      root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('fav_images')), grid));
    };
    render();
    return root;
  };

  PV.panels = P;
})();
