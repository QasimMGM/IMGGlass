// Direct (on-canvas) editing of text boxes and table cells.
(function () {
  const PV = window.PV, O = PV.objs, h = PV.ui.h;
  let cur = null; // { o, ta, cell, before }

  const doc = () => PV.state.cur;
  const stage = () => document.getElementById('stage');

  function inv(m, x, y) {
    const det = m[0] * m[3] - m[1] * m[2] || 1;
    const dx = x - m[4], dy = y - m[5];
    return [(m[3] * dx - m[2] * dy) / det, (-m[1] * dx + m[0] * dy) / det];
  }

  function cellAt(o, pt) {
    const [lx, ly] = inv(O.matrix(o), pt.x, pt.y);
    const rh = O.rowH(o), E = O.colEdges(o);
    let c = 0; while (c < o.cols - 1 && lx - o.x >= E[c + 1]) c++;
    return { r: Math.max(0, Math.min(o.rows - 1, Math.floor((ly - o.y) / rh))), c };
  }

  function place() {
    if (!cur) return;
    const d = doc(), o = cur.o, ta = cur.ta;
    if (!d || !d.objects.includes(o) || !PV.tools.sectionIs('text')) { setTimeout(() => finish(!!d && d.objects.includes(o)), 0); return; }
    let x = o.x, y = o.y, w = o.w, hh = o.h;
    if (cur.cell) {
      const rh = O.rowH(o), E = O.colEdges(o);
      x = o.x + E[cur.cell.c]; y = o.y + cur.cell.r * rh; w = E[cur.cell.c + 1] - E[cur.cell.c]; hh = rh;
    }
    const m = O.matrix(o), z = d.zoom;
    const C = [z * m[0], z * m[1], z * m[2], z * m[3], z * m[4] + d.px, z * m[5] + d.py];
    ta.style.width = w + 'px'; ta.style.height = hh + 'px';
    ta.style.transform = `matrix(${C.join(',')}) translate(${x}px, ${y}px)`;
  }

  function finish(commit) {
    if (!cur) return;
    const { o, ta, cell, before } = cur;
    cur = null;
    ta.remove();
    delete o.editing;
    if (!commit) {
      if (cell) o.cells[cell.r][cell.c] = before; else o.text = before;
    }
    O.sync(o);
    if (commit && ((cell ? o.cells[cell.r][cell.c] : o.text) !== before)) doc().commit(cell ? 'table text' : 'text');
    PV.viewer.requestRender();
    if (PV.tools.renderPanel) PV.tools.renderPanel();
  }

  function begin(o, pt, forceCell) {
    if (cur) finish(true);
    if (!o || (o.type !== 'text' && o.type !== 'table')) return;
    const d = doc();
    const cell = o.type === 'table' ? (forceCell || cellAt(o, pt)) : null;
    const before = cell ? (o.cells[cell.r][cell.c] || '') : o.text;
    const ta = h('textarea', { class: 'inlineedit', spellcheck: 'false' });
    ta.value = before;
    const size = o.size;
    const dir = cell ? (o.dir === 'auto' ? 'auto' : o.dir) : O.textDir(o);
    Object.assign(ta.style, {
      position: 'absolute', left: '0px', top: '0px', transformOrigin: '0 0', boxSizing: 'border-box', margin: '0', resize: 'none', overflow: 'hidden',
      font: `${o.italic ? 'italic ' : ''}${o.bold || (cell && o.header && cell.r === 0) ? 'bold ' : ''}${size}px "${o.font}", sans-serif`,
      lineHeight: String(o.lh), padding: (cell ? o.pad : o.pad) + 'px', color: o.fill, direction: dir === 'auto' ? 'ltr' : dir,
      textAlign: o.align, background: cell ? (o.header && cell.r === 0 ? o.hbg : o.bg) : (o.bgOn ? o.bg : 'transparent'),
      border: '1px dashed #2f7df6', outline: 'none', whiteSpace: cell ? 'nowrap' : 'pre-wrap', textDecoration: o.underline ? 'underline' : 'none', zIndex: 5,
    });
    if (dir === 'auto') ta.setAttribute('dir', 'auto');
    cur = { o, ta, cell, before };
    o.editing = cell ? { r: cell.r, c: cell.c } : true;
    stage().appendChild(ta);
    place();
    PV.viewer.requestRender();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.addEventListener('input', () => {
      if (cell) o.cells[cell.r][cell.c] = ta.value; else { o.text = ta.value; }
      O.sync(o);
      place();
      PV.viewer.requestRender();
    });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(false); return; }
      if (cell && e.key === 'Enter') { e.preventDefault(); finish(true); return; }
      if (cell && e.key === 'Tab') {
        e.preventDefault();
        const r = cell.r, c = cell.c + (e.shiftKey ? -1 : 1);
        finish(true);
        const n = c >= o.cols ? { r: r + 1, c: 0 } : c < 0 ? { r: r - 1, c: o.cols - 1 } : { r, c };
        if (n.r >= 0 && n.r < o.rows) begin(o, null, n);
        return;
      }
      if (!cell && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true); }
    });
    ta.addEventListener('blur', () => { if (cur && cur.ta === ta) finish(true); });
    ta.addEventListener('pointerdown', (e) => e.stopPropagation());
    ta.addEventListener('dblclick', (e) => e.stopPropagation());
  }

  PV.bus.on('objdblclick', (o, pt) => { if (o && pt && (o.type === 'text' || o.type === 'table')) begin(o, pt); });
  PV.inlineEdit = { begin, finish, active: () => !!cur, place };

})();
