// Small UI building helpers (no framework)
(function () {
  const t = (...a) => PV.t(...a);

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const k in props) {
        const v = props[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else Object.assign(el.style, v); }
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    };
    children.forEach(add);
    return el;
  }

  const UI = {};
  UI.h = h;
  PV.h = h;

  UI.icon = (name, size) => h('span', { class: 'icwrap', html: PV.icon(name, size) });

  UI.btn = ({ icon, label, title, onClick, cls = '', disabled, id }) =>
    h('button', { class: 'btn ' + cls, type: 'button', id, title: title || label || '', onclick: onClick, disabled },
      icon ? UI.icon(icon, 18) : null, label ? h('span', null, label) : null);

  // a row: the name and the control. Only the name and the control react to a click (not the empty space between them)
  let fieldN = 0;
  UI.field = (label, control, cls = '') => {
    const real = control && /^(INPUT|TEXTAREA)$/.test(control.tagName);   // a drop-down list is NOT linked to its name (a click on the name must not open it)
    let lab;
    if (real) { if (!control.id) control.id = 'fld' + (++fieldN); lab = h('label', { class: 'flabel', for: control.id }, label); }
    else lab = h('span', { class: 'flabel' }, label);
    return h('div', { class: 'field ' + cls }, lab, control);
  };

  UI.section = (title, ...kids) =>
    h('div', { class: 'psec' }, title ? h('div', { class: 'ptitle' }, title) : null, ...kids);

  // collapsible sub-section; open/closed state is remembered per key
  UI.fold = (key, title, defOpen, ...kids) => {
    const get = () => { try { const f = PV.settings.data.folds || {}; return key in f ? !!f[key] : defOpen; } catch (e) { return defOpen; } };
    let open = get();
    const body = h('div', { class: 'foldbody' }, ...kids);
    const ic = h('span', { class: 'foldic' });
    const head = h('div', { class: 'ptitle sub foldhead', role: 'button', tabindex: '0' }, h('span', null, title), ic);
    const apply = () => { body.style.display = open ? '' : 'none'; ic.innerHTML = ''; ic.appendChild(UI.icon(open ? 'chevd' : (PV.i18n.isRtl() ? 'chevl' : 'chevr'), 16)); head.classList.toggle('open', open); };
    const toggle = () => { open = !open; apply(); try { const f = Object.assign({}, PV.settings.data.folds || {}); f[key] = open; PV.settings.set('folds', f); } catch (e) { /* ignore */ } };
    head.addEventListener('click', toggle);
    head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    apply();
    return h('div', { class: 'fold' }, head, body);
  };

  UI.row = (...kids) => h('div', { class: 'prow' }, ...kids);

  // Slider with number box. returns {el, get, set}
  // the value a slider returns to on double click is fixed the first time it is seen (per name, range and selected object),
  // so rebuilding the panel after a change does not turn the last value into the "default"
  const sliderDefaults = new Map();
  UI.slider = ({ label, min = 0, max = 100, step = 1, value = 0, def, onInput, onChange, unit = '', hardMax }) => {
    const dk = [label, min, max, unit, PV.state && PV.state.cur && PV.state.cur.sel ? PV.state.cur.sel.join(',') : ''].join('|');
    if (def === undefined) { if (!sliderDefaults.has(dk)) sliderDefaults.set(dk, value); def = sliderDefaults.get(dk); }
    // the slider handle covers min..max for quick adjusting; the number box accepts more for lengths (px / mm)
    if (hardMax === undefined) hardMax = unit === 'px' ? max * 25 : unit === 'mm' ? max * 10 : max;
    const range = h('input', { type: 'range', min, max, step, value });
    const num = h('input', { type: 'number', min, max: hardMax, step, value, class: 'numbox' });
    let cur = value;
    const set = (v, fire) => {
      v = Number(v);
      if (Number.isNaN(v)) v = cur;
      v = Math.min(hardMax, Math.max(min, v));
      cur = v; range.value = Math.min(max, v); num.value = v;
      if (fire && onInput) onInput(v);
    };
    range.addEventListener('input', () => set(range.value, true));
    range.addEventListener('change', () => { if (onChange) onChange(cur); });
    num.addEventListener('input', () => { if (num.value !== '' && num.value !== '-') set(num.value, true); });
    num.addEventListener('change', () => { set(num.value, true); if (onChange) onChange(cur); });
    range.addEventListener('dblclick', () => { set(def, true); if (onChange) onChange(cur); });
    const el = h('div', { class: 'slider' },
      h('div', { class: 'srow' }, h('span', { class: 'flabel' }, label), h('span', { class: 'sval' }, num, unit ? h('i', null, unit) : null)),
      range);
    return { el, get: () => cur, set: (v) => set(v, false), reset: () => set(def, true) };
  };

  UI.select = ({ label, options, value, onChange, cls = '' }) => {
    const sel = h('select', { class: 'sel ' + cls },
      options.map((o) => h('option', { value: o.v, selected: String(o.v) === String(value) }, o.l)));
    sel.addEventListener('change', () => onChange && onChange(sel.value));
    const el = label ? UI.field(label, sel) : sel;
    return { el, sel, get: () => sel.value, set: (v) => { sel.value = v; } };
  };

  UI.check = ({ label, value, onChange }) => {
    const cb = h('input', { type: 'checkbox', checked: !!value });
    cb.addEventListener('change', () => onChange && onChange(cb.checked));
    return { el: h('label', { class: 'check' }, cb, h('span', null, label)), cb, get: () => cb.checked, set: (v) => { cb.checked = !!v; } };
  };

  // One row for "name + on/off box + colour": [x] Fill      (eyedropper)(colour)
  // checked === undefined -> no tick box (always on). locked -> ticked and cannot be changed.
  UI.colorRow = ({ label, checked, locked = false, value = '#000000', onToggle, onInput, onChange }) => {
    const hasBox = checked !== undefined;
    const col = UI.color({ value, onInput, onChange });
    const cb = hasBox ? h('input', { type: 'checkbox', checked: !!checked || locked, disabled: locked }) : null;
    const el = h('div', { class: 'crow' }, hasBox ? h('label', { class: 'check' }, cb, h('span', null, label)) : h('span', { class: 'flabel' }, label), col.el);
    const sync = () => el.classList.toggle('off', hasBox && !cb.checked);
    if (cb) cb.addEventListener('change', () => { sync(); onToggle && onToggle(cb.checked); });
    sync();
    return { el, cb, color: col, get: () => col.get && col.get(), set: (v) => col.set && col.set(v), setChecked: (v) => { if (cb) { cb.checked = !!v; sync(); } } };
  };

  // ---- eyedropper helpers (shared by every colour box in the program) ----
  // a round magnifier that follows the pointer while picking a colour
  const mag = { el: null };
  UI.mag = {
    show(src, sx, sy, cx, cy) {
      if (!mag.el) {
        mag.el = h('canvas', { width: 63, height: 63, style: { position: 'fixed', zIndex: 99999, width: '84px', height: '84px', border: '2px solid #fff', borderRadius: '50%', boxShadow: '0 0 0 1px #000, 0 2px 8px rgba(0,0,0,.5)', pointerEvents: 'none', imageRendering: 'pixelated', background: '#888' } });
        document.body.appendChild(mag.el);
      }
      const e = mag.el;
      e.style.left = Math.min(window.innerWidth - 90, cx + 18) + 'px'; e.style.top = Math.min(window.innerHeight - 90, cy + 18) + 'px';
      const g = e.getContext('2d'); g.clearRect(0, 0, 63, 63); g.imageSmoothingEnabled = false;
      g.drawImage(src, Math.round(sx) - 4, Math.round(sy) - 4, 9, 9, 0, 0, 63, 63);
      g.strokeStyle = '#000'; g.lineWidth = 1; g.strokeRect(28.5, 28.5, 7, 7);
      g.strokeStyle = '#fff'; g.strokeRect(27.5, 27.5, 9, 9);
    },
    hide() { if (mag.el) { mag.el.remove(); mag.el = null; } },
  };
  UI.pickSource = null; // set by the export window: { el: preview canvas, raw: () => canvas without effects }
  let pickEnd = null;
  UI.cancelPick = () => { if (pickEnd) pickEnd(); };
  // Starts picking a colour: from the preview picture when the export window is open, otherwise from the
  // main picture. btn is highlighted while picking; Esc cancels. cb(hex) gets the chosen colour.
  UI.startPick = (btn, cb) => {
    if (pickEnd) { const was = pickEnd.btn === btn; pickEnd(); if (was) return; }
    const src = UI.pickSource && UI.pickSource.el && UI.pickSource.el.isConnected && UI.pickSource.el.getClientRects().length ? UI.pickSource : null; // only while the export window is really on screen
    if (!src && !PV.state.cur) return;
    const cleanups = [];
    const end = () => {
      cleanups.forEach((f) => f()); UI.mag.hide();
      if (btn) btn.classList.remove('on');
      if (!src) { PV.state.pick = null; if (PV.viewer.canvas) PV.viewer.canvas.style.cursor = ''; }
      pickEnd = null;
    };
    end.btn = btn;
    pickEnd = end;
    if (btn) btn.classList.add('on');
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); end(); } };
    window.addEventListener('keydown', key, true); cleanups.push(() => window.removeEventListener('keydown', key, true));
    if (src) {
      const cv = src.el;
      const px = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(cv.width - 1, Math.max(0, Math.floor((e.clientX - r.left) * cv.width / r.width))), Math.min(cv.height - 1, Math.max(0, Math.floor((e.clientY - r.top) * cv.height / r.height)))]; };
      const raw = () => (src.raw && src.raw()) || cv;
      const move = (e) => { const [x, y] = px(e); UI.mag.show(raw(), x, y, e.clientX, e.clientY); };
      const down = (e) => {
        e.preventDefault(); e.stopPropagation();
        if (e.button === 2) { end(); return; }
        const [x, y] = px(e);
        const p = raw().getContext('2d').getImageData(x, y, 1, 1).data;
        if (p[3] > 0) { const hex = '#' + [p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); cb(hex); } else PV.ui.toast(PV.t('pick_transparent'));
      };
      const leave = () => UI.mag.hide();
      cv.style.cursor = PV.viewer.eyeCursor();
      const noMenu = (e) => e.preventDefault();
      cv.addEventListener('pointermove', move); cv.addEventListener('pointerdown', down, true); cv.addEventListener('pointerleave', leave); cv.addEventListener('contextmenu', noMenu);
      cleanups.push(() => { cv.style.cursor = ''; cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerdown', down, true); cv.removeEventListener('pointerleave', leave); cv.removeEventListener('contextmenu', noMenu); });
    } else {
      PV.state.pick = { cb, end }; // stays active: pick as many colours as you like
      PV.viewer.canvas.style.cursor = PV.viewer.eyeCursor();
    }
    PV.ui.toast(PV.t(src ? 'pick_preview_hint' : 'pick_hint'));
  };

  // colour input with a built-in eyedropper (picks from the image, including objects)
  UI.color = ({ label, value, onInput, onChange, noPick }) => {
    const inp = h('input', { type: 'color', value: value || '#000000', class: 'colorin' });
    inp.addEventListener('input', () => onInput && onInput(inp.value));
    inp.addEventListener('change', () => onChange && onChange(inp.value));
    let el = inp;
    if (!noPick) {
      const pickBtn = UI.btn({ icon: 'eyedrop', title: PV.t('eyedropper'), cls: 'icononly eyebtn', onClick: (ev) => {
        ev.preventDefault();
        UI.startPick(pickBtn, (c) => { inp.value = c; onInput && onInput(c); onChange && onChange(c); if (PV.viewer) PV.viewer.requestRender(); });
      } });
      el = h('span', { class: 'colorwrap' }, inp, pickBtn);
    }
    return { el: label ? UI.field(label, el, 'inline') : el, inp, get: () => inp.value, set: (v) => { inp.value = v; } };
  };

  UI.num = ({ label, value = 0, min, max, step = 1, onChange, cls = '' }) => {
    const inp = h('input', { type: 'number', value, min, max, step, class: 'numbox wide ' + cls });
    inp.addEventListener('change', () => onChange && onChange(Number(inp.value)));
    return { el: label ? UI.field(label, inp) : inp, inp, get: () => Number(inp.value), set: (v) => { inp.value = v; } };
  };

  // tiny arithmetic parser (+ - * / % parentheses) - no eval, because the app's CSP forbids it
  UI.evalExpr = (src) => {
    let i = 0; const n = src.length;
    const num = () => { const m = /^\d*\.?\d+/.exec(src.slice(i)); if (!m) throw 0; i += m[0].length; let v = parseFloat(m[0]); if (src[i] === '%') { i++; v /= 100; } return v; };
    const atom = () => { if (src[i] === '(') { i++; const v = add(); if (src[i] !== ')') throw 0; i++; return v; } if (src[i] === '-') { i++; return -atom(); } if (src[i] === '+') { i++; return atom(); } return num(); };
    const mul = () => { let v = atom(); while (src[i] === '*' || src[i] === '/') { const o = src[i++]; const r = atom(); v = o === '*' ? v * r : v / r; } return v; };
    const add = () => { let v = mul(); while (src[i] === '+' || src[i] === '-') { const o = src[i++]; const r = mul(); v = o === '+' ? v + r : v - r; } return v; };
    try { const v = add(); return i === n && isFinite(v) ? v : null; } catch (e) { return null; }
  };

  // number box that also accepts a formula such as 360/6 (evaluated into the box when leaving it)
  UI.calc = ({ label, value = 0, min, max, step = 1, onChange, cls = '' }) => {
    const inp = h('input', { type: 'text', inputmode: 'decimal', value, class: 'numbox wide ' + cls, title: PV.t('calc_hint') });
    const parse = () => {
      const src = String(inp.value).replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/٫/g, '.').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632).replace(/\s+/g, '');
      const v0 = UI.evalExpr(src); let v = v0 == null ? NaN : v0;
      if (!isFinite(v)) return null;
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      return Math.round(v * 1000) / 1000;
    };
    const ev = () => {
      let v = parse(); if (v == null) v = Number(inp.dataset.last || 0);
      inp.value = v; inp.dataset.last = v;
      return v;
    };
    // keep the stored value up to date while typing too, so a panel refresh never brings back the old numbers
    inp.addEventListener('input', () => { const v = parse(); if (v != null) { inp.dataset.last = v; onChange && onChange(v); } });
    inp.dataset.last = value;
    inp.addEventListener('change', () => { const v = ev(); onChange && onChange(v); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { inp.blur(); } });
    // keyboard Up / Down arrows raise / lower the typed value; Shift = x10
    const stepBy = (dir, big) => {
      let v = parse(); if (v == null) v = Number(inp.dataset.last || 0);
      v = Math.round((v + dir * step * (big ? 10 : 1)) * 1000) / 1000;
      if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v);
      inp.value = v; inp.dataset.last = v; onChange && onChange(v);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); stepBy(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey); } });
    // mouse wheel while the box has focus, and side up / down buttons - same behaviour as the other number boxes
    inp.addEventListener('wheel', (e) => { if (document.activeElement === inp) { e.preventDefault(); stepBy(e.deltaY < 0 ? 1 : -1, e.shiftKey); } }, { passive: false });
    const sb = (txt, dir) => h('button', { type: 'button', tabindex: '-1', class: 'calcarrow', onmousedown: (e) => e.preventDefault(), onclick: (e) => stepBy(dir, e.shiftKey) }, txt);
    const box = h('div', { class: 'calcbox' }, inp, h('div', { class: 'calcarrows' }, sb('▲', 1), sb('▼', -1)));
    inp.dataset.calc = '1';
    return { el: label ? UI.field(label, box) : box, inp, get: ev, set: (v) => { inp.value = v; inp.dataset.last = v; } };
  };

  UI.text = ({ label, value = '', onInput, placeholder = '', cls = '' }) => {
    const inp = h('input', { type: 'text', value, placeholder, class: 'textin ' + cls });
    inp.addEventListener('input', () => onInput && onInput(inp.value));
    return { el: label ? UI.field(label, inp) : inp, inp, get: () => inp.value, set: (v) => { inp.value = v; } };
  };

  // segmented / toggle group of icon buttons. items: [{v, icon, label, title}]
  UI.seg = ({ items, value, onChange, cls = '' }) => {
    const btns = items.map((it) => h('button', {
      type: 'button', class: 'segbtn', title: it.title || it.label || '', dataset: { v: it.v },
      onclick: () => { set(it.v); onChange && onChange(it.v); },
    }, it.icon ? UI.icon(it.icon, 18) : null, it.label ? h('span', null, it.label) : null));
    const el = h('div', { class: 'seg ' + cls }, btns);
    function set(v) { btns.forEach((b) => b.classList.toggle('on', b.dataset.v === String(v))); }
    set(value);
    return { el, set, get: () => (btns.find((b) => b.classList.contains('on')) || {}).dataset?.v };
  };

  // ---- modal dialog -> Promise resolving to chosen button value ----
  UI.modal = ({ title, body, buttons }) =>
    new Promise((resolve) => {
      const close = (v) => { overlay.remove(); resolve(v); };
      const btns = (buttons || [{ v: true, l: t('ok'), primary: true }]).map((b) =>
        h('button', { class: 'btn ' + (b.primary ? 'primary' : ''), type: 'button', onclick: () => close(b.v) }, b.l));
      const overlay = h('div', { class: 'overlay' },
        h('div', { class: 'modal', role: 'dialog' },
          title ? h('div', { class: 'mtitle' }, title) : null,
          h('div', { class: 'mbody' }, body),
          h('div', { class: 'mbtns' }, btns)));
      document.body.appendChild(overlay);
      const first = overlay.querySelector('.btn.primary') || overlay.querySelector('.btn');
      if (first) first.focus();
    });

  UI.message = (msg, title) => UI.modal({ title: title || '', body: String(msg) });

  UI.toastEl = null;
  UI.toast = (msg, ms = 2600) => {
    if (!UI.toastEl) { UI.toastEl = h('div', { class: 'toast' }); document.body.appendChild(UI.toastEl); }
    const el = UI.toastEl;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(UI._tt);
    UI._tt = setTimeout(() => el.classList.remove('show'), ms);
  };

  UI.progress = () => {
    const bar = h('div', { class: 'pbar' });
    const label = h('div', { class: 'plabel' });
    const el = h('div', { class: 'progress' }, h('div', { class: 'ptrack' }, bar), label);
    return { el, set: (f, text) => { bar.style.width = Math.round(f * 100) + '%'; label.textContent = text || ''; } };
  };

  // Ask: save changes? -> 'save' | 'discard' | 'cancel'
  UI.askSave = (name) => UI.modal({
    title: t('unsaved'),
    body: t('unsaved_msg', name),
    buttons: [
      { v: 'save', l: t('save'), primary: true },
      { v: 'discard', l: t('discard') },
      { v: 'cancel', l: t('cancel') },
    ],
  });

  UI.confirm = (msg, yes, no) => UI.modal({
    body: msg,
    buttons: [{ v: true, l: yes || t('yes'), primary: true }, { v: false, l: no || t('cancel') }],
  });

  UI.prompt = (title, value, selLen) =>
    new Promise((resolve) => {
      const inp = h('input', { type: 'text', class: 'textin', value: value || '' });
      const overlay = h('div', { class: 'overlay' },
        h('div', { class: 'modal' },
          h('div', { class: 'mtitle' }, title),
          h('div', { class: 'mbody' }, inp),
          h('div', { class: 'mbtns' },
            h('button', { class: 'btn primary', onclick: () => { overlay.remove(); resolve(inp.value); } }, t('ok')),
            h('button', { class: 'btn', onclick: () => { overlay.remove(); resolve(null); } }, t('cancel')))));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { overlay.remove(); resolve(inp.value); }
        if (e.key === 'Escape') { overlay.remove(); resolve(null); }
      });
      document.body.appendChild(overlay);
      inp.focus();
      if (selLen > 0) inp.setSelectionRange(0, selLen); else inp.select();
    });

  // pop-up (right-click) menu: items = [label, fn, icon, {on, disabled}] or '-' for a separator
  UI.popupMenu = (ev, items) => {
    ev.preventDefault();
    document.querySelectorAll('.ctxmenu').forEach((m) => m.remove());
    const m = h('div', { class: 'ctxmenu' }, items.map((it) => (it === '-' ? h('div', { class: 'ctxsep' }) :
      h('button', { type: 'button', class: 'ctxitem' + (it[3] && it[3].on ? ' on' : ''), disabled: !!(it[3] && it[3].disabled), onclick: () => { close(); it[1](); } }, UI.icon(it[2], 16), h('span', null, it[0])))));
    document.body.appendChild(m);
    const w = m.offsetWidth, hh = m.offsetHeight;
    m.style.left = Math.max(2, Math.min(ev.clientX, window.innerWidth - w - 4)) + 'px';
    m.style.top = Math.max(2, Math.min(ev.clientY, window.innerHeight - hh - 4)) + 'px';
    // close on a click outside the menu (a click on an item must still reach the item)
    const out = (e2) => { if (!m.contains(e2.target)) close(); };
    const esc = (e2) => { if (e2.key === 'Escape') close(); };
    function close() { m.remove(); window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', esc, true); }
    setTimeout(() => { window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', esc, true); }, 0);
  };

  PV.ui = UI;

  // Shift + Up / Down arrow = step x10 in every number box of the program
  window.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'number' || el.dataset.calc) return;
    if (!e.shiftKey || e.ctrlKey || e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault(); e.stopPropagation();
    try { if (e.key === 'ArrowUp') el.stepUp(10); else el.stepDown(10); } catch (err) { /* ignore */ }
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, true);
})();