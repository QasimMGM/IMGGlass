// Tool registry, left rail, tool panel and the live-preview helper used by adjust/effects/AI tools
(function () {
  const U = PV.util;
  const h = PV.h;
  const T = { registry: {}, order: [] };

  T.register = (tool) => { T.registry[tool.id] = tool; T.order.push(tool.id); };
  T.current = () => T.registry[PV.state.tool] || null;

  T.select = function (id) {
    // 'text' and 'image' are sections of the Draw tool: opening them opens Draw on that section
    const alias = T.registry[id];
    if (alias && alias.parent) { const par = T.registry[alias.parent]; par.openSection(id, PV.state.tool === alias.parent); id = alias.parent; }
    if (id && !PV.state.cur) { PV.ui.toast(PV.t('open_first')); id = ''; }
    // coming from a full-page panel (e.g. image comparison): leave it and open the tool
    const fromPanel = !!id && PV.state.mode === 'panel' && PV.app && PV.app.setMode;
    if (fromPanel) PV.app.setMode('view');
    const prev = T.current();
    const isNew = PV.state.tool !== id;
    // remember how the picture looked when the tool was opened: "Restore" goes back to this
    const dd = PV.state.cur;
    if (dd && (isNew || T._baseDoc !== dd || !T._base)) { T._base = dd.history[dd.hi]; T._baseDoc = dd; }
    if (prev && prev.deactivate) prev.deactivate(isNew);
    PV.state.tool = id;
    const cur = T.current();
    if (cur && cur.activate) cur.activate(isNew);
    document.getElementById('app').classList.toggle('notool', !id);
    T.renderRail();
    T.renderPanel();
    PV.viewer.canvas.style.cursor = (cur && cur.cursor) || 'grab';
    PV.viewer.requestRender();
  };

  T.renderRail = function () {
    const rail = document.getElementById('rail');
    rail.innerHTML = '';
    rail.classList.toggle('labels', !!PV.settings.data.labelsRail);
    T.order.filter((id) => !T.registry[id].parent).forEach((id) => {
      const tool = T.registry[id];
      rail.appendChild(h('button', {
        class: 'railbtn' + (PV.state.tool === id ? ' on' : ''), type: 'button', title: PV.t(tool.title),
        onclick: () => T.select(PV.state.tool === id && PV.state.mode !== 'panel' ? '' : id),
      }, PV.ui.icon(tool.icon, 24), h('span', { class: 'rlabel' }, PV.t(tool.title))));
    });
    // names on / off, remembered between sessions
    const on = !!PV.settings.data.labelsRail;
    rail.appendChild(h('button', {
      class: 'railbtn railtitles', type: 'button', title: PV.t('rail_titles'),
      onclick: () => { PV.settings.set('labelsRail', !on); PV.app.applyLabels(); },
    }, PV.ui.icon(on === PV.i18n.isRtl() ? 'chevl' : 'chevr', 24)));
    rail.appendChild(h('div', { class: 'railsep' }));
    rail.appendChild(T.colorBox());
  };

  // Studio rail: fill / stroke colour box (front square = fill, back square = stroke), swap and default buttons
  T.colorBox = function () {
    const st = () => PV.state.style || {};
    const mk = (k) => {
      const i = h('input', { type: 'color', class: 'cbx cbx-' + k, value: st()[k] || '#000000', title: PV.t(k) });
      i.addEventListener('input', () => T.setStyleColor && T.setStyleColor(k, i.value, true));
      i.addEventListener('change', () => T.setStyleColor && T.setStyleColor(k, i.value, false));
      return i;
    };
    const fill = mk('fill'), stroke = mk('stroke');
    const box = h('div', { class: 'colbox' }, stroke, fill,
      h('button', { type: 'button', class: 'cbx-swap', title: PV.t('swap_colors'), onclick: () => T.swapStyleColors && T.swapStyleColors() }, PV.ui.icon('swap', 12)),
      h('button', { type: 'button', class: 'cbx-def', title: PV.t('default_colors'), onclick: () => T.defaultStyleColors && T.defaultStyleColors() }, h('i'), h('i')));
    T._colBox = { fill, stroke };
    return box;
  };
  if (PV.bus && PV.bus.on) PV.bus.on('colorschanged', () => { const b = T._colBox; if (!b || !PV.state.style) return; b.fill.value = PV.state.style.fill || '#ffffff'; b.stroke.value = PV.state.style.stroke || '#000000'; });

  T.renderPanel = function () {
    const panel = document.getElementById('toolpanel');
    const tool = T.current();
    // keep the scroll position when the same panel is redrawn (apply / restore / option changes)
    const prevBody = panel.querySelector('.tpbody');
    const noKeep = T._noSpacer; T._noSpacer = false;
    const keep = tool && T._panelTool === tool.id ? { p: panel.scrollTop, b: prevBody ? prevBody.scrollTop : 0 } : null;
    T._panelTool = tool ? tool.id : null;
    panel.innerHTML = '';
    if (!tool) return;
    const body = h('div', { class: 'tpbody' });
    panel.appendChild(h('div', { class: 'tphead' }, PV.t(tool.title)));
    panel.appendChild(body);
    if (tool.panel) tool.panel(body);
    if (keep) {
      panel.scrollTop = keep.p;
      // the panel got shorter (e.g. after undo): add blank space below so it stays exactly where the user was
      const need = keep.b - (body.scrollHeight - body.clientHeight);
      if (need > 0 && !noKeep) body.appendChild(h('div', { class: 'tpspacer', style: 'height:' + Math.ceil(need + 8) + 'px;flex:none' }));
      body.scrollTop = keep.b;
    }
  };


  // ---------- user-resizable side panels (tool panel + right menu) ----------
  T.initGrips = function () {
    const app = document.getElementById('app'); if (!app || app._grips) return; app._grips = true;
    const mk = (id, varName, key, min, max) => {
      const panel = document.getElementById(id); if (!panel) return;
      const set = (w) => { w = Math.max(min, Math.min(max, Math.round(w))); document.documentElement.style.setProperty(varName, w + 'px'); return w; };
      try { if (PV.settings.data[key]) set(PV.settings.data[key]); } catch (e) { /* default width */ }
      const grip = h('div', { class: 'panelgrip' }); app.appendChild(grip);
      let onLeft = false;
      const place = () => {
        const st = document.getElementById('stage'); const pr = panel.getBoundingClientRect(); const ar = app.getBoundingClientRect();
        if (!st || !pr.width) { grip.style.display = 'none'; return; }
        grip.style.display = '';
        onLeft = pr.left < st.getBoundingClientRect().left;
        grip.style.top = (pr.top - ar.top) + 'px'; grip.style.height = pr.height + 'px';
        grip.style.left = ((onLeft ? pr.right : pr.left) - ar.left - 5) + 'px';
      };
      grip.addEventListener('pointerdown', (e) => {
        place(); e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag');
        const x0 = e.clientX, w0 = panel.getBoundingClientRect().width;
        const move = (ev) => { set(w0 + (onLeft ? ev.clientX - x0 : x0 - ev.clientX)); place(); };
        const up = () => { grip.classList.remove('drag'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up);
          try { PV.settings.data[key] = Math.round(panel.getBoundingClientRect().width); PV.settings.save(); } catch (er) { /* ignore */ } };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
      });
      grip.addEventListener('dblclick', () => { document.documentElement.style.removeProperty(varName); try { delete PV.settings.data[key]; PV.settings.save(); } catch (e) { /* ignore */ } place(); });
      new ResizeObserver(place).observe(panel); new ResizeObserver(place).observe(app); new MutationObserver(place).observe(app, { attributes: true, attributeFilter: ['class'] });
      place();
    };
    mk('toolpanel', '--panelw', 'panelW', 240, 460);
    mk('menu', '--menuw', 'menuW', 200, 460);
    T.initToggles();
  };

  // small arrows on the panel edges that collapse the tool rail+panel (left) and the properties panel (right)
  T.initToggles = function () {
    const app = document.getElementById('app'); if (!app || app._toggles) return; app._toggles = true;
    const S = PV.settings;
    const mk = (cls, key, getEdge) => {
      const b = h('button', { type: 'button', class: 'paneltoggle', dataset: { key } }); app.appendChild(b);
      const off = () => !!S.data[key];
      const place = () => {
        const st = document.getElementById('stage'); if (!st) return;
        const sr = st.getBoundingClientRect(), ar = app.getBoundingClientRect();
        const side = getEdge(); // 'start' = group sits at the left of stage, 'end' = right
        const rail = document.getElementById('rail'), tp = document.getElementById('toolpanel'), mn = document.getElementById('menu');
        let edge;
        const target = side === 'tools' ? [rail, tp] : [mn];
        const vis = target.filter((e) => e && e.offsetWidth > 0);
        const rtl = getComputedStyle(app).direction === 'rtl';
        const onLeft = side === 'tools' ? rtl : !rtl;
        if (vis.length) { const rs = vis.map((e) => e.getBoundingClientRect()); edge = onLeft ? Math.max(...rs.map((r) => r.right)) : Math.min(...rs.map((r) => r.left)); }
        else edge = onLeft ? sr.left : sr.right;
        const w = 15;
        b.style.left = (edge - ar.left - (onLeft ? (vis.length ? w : 0) : (vis.length ? 0 : w))) + 'px';
        b.style.top = (sr.top - ar.top + sr.height / 2 - 27) + 'px';
        const open = !off();
        b.innerHTML = ''; b.appendChild(PV.ui.icon(onLeft === open ? 'chevl' : 'chevr', 14));
        b.title = PV.t(open ? 'collapse_panel' : 'expand_panel');
      };
      b.addEventListener('click', () => { S.data[key] = !S.data[key]; S.save(); PV.bus.emit('panelchanged', key); app.classList.toggle(cls, !!S.data[key]); place(); setTimeout(() => { place(); PV.viewer && PV.viewer.resize && PV.viewer.resize(); PV.viewer && PV.viewer.requestRender(); }, 30); });
      app.classList.toggle(cls, off());
      T.toggleFns = T.toggleFns || {}; T.toggleFns[key] = () => b.click();
      new ResizeObserver(place).observe(app); new MutationObserver(place).observe(app, { attributes: true, attributeFilter: ['class'] });
      const st = document.getElementById('stage'); if (st) new ResizeObserver(place).observe(st);
      T.placeToggles = (T.placeToggles || []); T.placeToggles.push(place);
      place();
    };
    mk('rail-off', 'railOff', () => 'tools');
    mk('props-off', 'propsOff', () => 'props');
  };

  // open / close a side panel from a button or menu: 'railOff' = the editing panel, 'propsOff' = the properties panel
  T.togglePanel = (key) => { if (T.toggleFns && T.toggleFns[key]) T.toggleFns[key](); };
  T.panelOpen = (key) => !PV.settings.data[key];

  // Redraw only the panel of the current tool (e.g. after selection changes)
  T.refreshPanel = () => { if (T.current() && T.current().refresh) T.current().refresh(); };

  // ---------- live preview on a reduced copy of the image ----------
  T.makePreview = function (doc, maxSide = 1400) {
    const scale = Math.min(1, maxSide / Math.max(doc.w, doc.h));
    const small = scale < 1 ? U.resizeCanvas(doc.base, doc.w * scale, doc.h * scale) : U.copyCanvas(doc.base);
    const sctx = small.getContext('2d');
    const src = sctx.getImageData(0, 0, small.width, small.height);
    const out = U.makeCanvas(small.width, small.height);
    const octx = out.getContext('2d');
    let smallMask = null;
    const getMask = () => {
      if (!doc.mask) return null;
      const mc = U.makeCanvas(small.width, small.height);
      mc.getContext('2d').drawImage(doc.mask, 0, 0, small.width, small.height);
      smallMask = PV.px.maskFromCanvas(mc);
      return smallMask;
    };
    const P = {
      doc, canvas: out, scale,
      update(fn) {
        const img = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
        fn(img, scale);
        const m = getMask();
        if (m) {
          const orig = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
          PV.px.blendMask(orig, img, m);
          octx.putImageData(orig, 0, 0);
        } else octx.putImageData(img, 0, 0);
        PV.viewer.requestRender();
      },
      show() { PV.viewer.preview = P; },
      end() { if (PV.viewer.preview === P) { PV.viewer.preview = null; PV.viewer.compare = null; } PV.viewer.requestRender(); },
    };
    P.update(() => {});
    P.show();
    return P;
  };

  T.toggleCompare = (on) => {
    PV.viewer.compare = on ? { pos: 0.5 } : null;
    PV.viewer.requestRender();
  };

  // Standard "Apply / Reset" buttons row
  // undo everything applied since the tool was opened
  T.restoreSession = () => {
    const d = PV.state.cur;
    const i = d && T._base && T._baseDoc === d ? d.history.indexOf(T._base) : -1;
    if (i < 0 || i === d.hi) { PV.ui.toast(PV.t('nothing_to_restore')); return false; }
    d.restore(i);
    PV.viewer.fitToWindow(d);
    PV.ui.toast(PV.t('restored'));
    T.select(PV.state.tool);
    return true;
  };
  // 'fill with' choice -> real colour ('color' = the fill colour currently chosen in the Colours tool)
  T.fillVal = (v) => (v === 'color' ? ((PV.state.style && typeof PV.state.style.fill === 'string' && PV.state.style.fill) || '#ffffff') : v);
  T.restoreBtn = (cls) => PV.ui.btn({ label: PV.t('restore_changes'), icon: 'undo', cls: cls || '', onClick: () => T.restoreSession() });
  T.applyRow = (onApply, onReset) => h('div', { class: 'applyrow' },
    PV.ui.btn({ label: PV.t('apply'), icon: 'check', cls: 'primary cmp', onClick: onApply }),
    T.restoreBtn('cmp'),
    onReset ? PV.ui.btn({ label: PV.t('reset'), icon: 'refresh', cls: 'cmp', onClick: onReset }) : null);

  PV.tools = T;
})();
