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
  // Opens the normal Windows print dialog for the current picture (no own print screen)
  P.printNow = async () => {
    const d = PV.state.cur;
    if (!d) { PV.ui.toast(t('no_image')); return; }
    const cv = d.composite();
    const k = Math.min(1, 3200 / Math.max(cv.width, cv.height));
    const c = k < 1 ? U.resizeCanvas(cv, cv.width * k, cv.height * k) : cv;
    const blob = await U.canvasToBlob(U.flattenOn(c, '#ffffff'), 'image/jpeg', 0.95);
    const url = URL.createObjectURL(blob);
    const root = h('div', { id: 'printroot' }, h('img', { src: url, style: { display: 'block', width: '100%', height: '100vh', objectFit: 'contain' } }));
    const style = h('style', null, '@page { margin: 8mm; }');
    document.head.appendChild(style);
    document.body.appendChild(root);
    document.body.classList.add('printing');
    const cleanup = () => { document.body.classList.remove('printing'); root.remove(); style.remove(); URL.revokeObjectURL(url); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    const img = root.firstChild;
    const go = () => setTimeout(() => { try { window.print(); } catch (e) { PV.ui.message(String(e)); cleanup(); } }, 150);
    if (img.complete) go(); else img.addEventListener('load', go);
    setTimeout(cleanup, 180000);
  };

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
      ui().select({ label: t('view_bg'), value: D.viewBg || 'gray', options: [{ v: 'white', l: t('white') }, { v: 'black', l: t('black') }, { v: 'gray', l: t('view_bg_gray') }], onChange: (v) => { S().set('viewBg', v); PV.app.applyViewBg(); } }).el,
      ui().select({ label: t('tip_delay'), value: D.tipDelay || 'fast', options: [{ v: 'instant', l: t('tip_instant') }, { v: 'fast', l: t('tip_fast') }, { v: 'normal', l: t('tip_normal') }], onChange: (v) => S().set('tipDelay', v) }).el,
      ui().check({ label: t('timing_log'), value: !!D.timingLog, onChange: (v) => S().set('timingLog', v) }).el,
      ui().field(t('qr_default_text'), (() => { const i = PV.ui.h('input', { type: 'text', class: 'textin', value: D.qrText == null ? 'IMGGlass' : D.qrText }); i.addEventListener('change', () => S().set('qrText', i.value)); return i; })()),
      ui().check({ label: t('auto_update'), value: D.autoUpdate !== false, onChange: (v) => S().set('autoUpdate', v) }).el,
      ui().select({
        label: t('units'), value: D.units, onChange: (v) => S().set('units', v),
        options: [{ v: 'px', l: t('u_px') }, { v: 'mm', l: t('u_mm') }, { v: 'cm', l: t('u_cm') }, { v: 'in', l: t('u_in') }],
      }).el,
      ui().select({
        label: t('undo_limit'), value: String(D.undoLimit), onChange: (v) => S().set('undoLimit', Number(v)),
        options: [10, 25, 50, 100, 200, 500].map((n) => ({ v: String(n), l: String(n) })),
      }).el,
      h('div', { class: 'hint' }, t('undo_limit_hint'))));

    pages.gen.appendChild(sec('set_browsing',
      ui().select({
        label: t('default_view'), value: D.viewMode, onChange: (v) => { S().set('viewMode', v); },
        options: [{ v: 'thumbs', l: t('view_thumbs') }, { v: 'list', l: t('view_list') }, { v: 'details', l: t('view_details') }],
      }).el,
      ui().slider({ label: t('thumb_size'), min: 80, max: 260, value: D.thumbSize, unit: 'px', onChange: (v) => S().set('thumbSize', v) }).el,
      ui().slider({ label: t('slide_seconds'), min: 1, max: 30, value: D.slideSeconds, unit: 's', onChange: (v) => S().set('slideSeconds', v) }).el));

    pages.gen.appendChild(sec('screen_capture',
      ui().slider({ label: t('delay_seconds'), min: 0, max: 10, value: D.capDelay || 0, unit: 's', onChange: (v) => S().set('capDelay', v) }).el,
      ui().check({ label: t('hide_app_capture'), value: D.capHide !== false, onChange: (v) => S().set('capHide', v) }).el));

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
          PV.app.checkUpdates(false);
        },
      }))));
    const topics = [
      ['help_view_t', 'help_view_b'], ['help_browse_t', 'help_browse_b'], ['help_edit_t', 'help_edit_b'], ['help_obj_t', 'help_obj_b'],
      ['help_select_t', 'help_select_b'], ['help_ai_t', 'help_ai_b'], ['help_export_t', 'help_export_b'], ['help_capture_t', 'help_capture_b'], ['help_keys_t', 'help_keys_b'],
    ];
    root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('help_file')),
      topics.map(([a, b]) => h('details', { class: 'helpitem' }, h('summary', null, t(a)), h('div', { class: 'helpbody' }, t(b).split('\n').map((l) => h('p', null, l))))),
      // one section "Supported formats" with a place for reading and a place for exporting
      h('details', { class: 'helpitem' }, h('summary', null, t('help_formats_t')),
        h('div', { class: 'helpbody' },
          [['help_read_t', 'help_read_b'], ['help_write_t', 'help_write_b']].map(([a, b]) => h('div', { class: 'fmtgroup' }, h('div', { class: 'fmthead' }, t(a)), t(b).split('\n').map((l) => h('p', null, l))))))));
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
      imgs.forEach((p) => grid.appendChild(h('button', { type: 'button', class: 'favimg', title: p, onclick: () => PV.app.openFromBrowser(p) }, U.pathImg(p, { loading: 'lazy' }), h('span', null, U.basename(p)))));
      root.appendChild(h('div', { class: 'psec' }, h('div', { class: 'ptitle' }, t('fav_images')), grid));
    };
    render();
    return root;
  };

  PV.panels = P;
})();
