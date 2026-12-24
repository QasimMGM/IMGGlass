// Quick tooltips: the text of every `title` attribute is shown by our own small label (150-350 ms) instead of the slow built-in one of the web view.
(() => {
  const PV = (window.PV = window.PV || {});
  const DELAYS = { instant: 30, fast: 150, normal: 350 };
  let tip = null, timer = null, cur = null;

  const delay = () => {
    let k = 'fast';
    try { k = (PV.settings && PV.settings.data && PV.settings.data.tipDelay) || 'fast'; } catch (e) { /* default */ }
    return DELAYS[k] == null ? DELAYS.fast : DELAYS[k];
  };
  const el = () => {
    if (!tip) { tip = document.createElement('div'); tip.id = 'pvtip'; document.body.appendChild(tip); }
    return tip;
  };
  const hide = () => { clearTimeout(timer); timer = null; if (tip) tip.classList.remove('on'); };
  // the real title comes back when the pointer leaves, so no other code is affected
  const giveBack = () => {
    if (cur && cur.__tipText != null) { if (!cur.getAttribute('title')) cur.setAttribute('title', cur.__tipText); delete cur.__tipText; }
    cur = null;
  };

  const show = (target, text) => {
    const t = el();
    t.textContent = text;
    t.classList.add('on');
    const r = target.getBoundingClientRect(), tw = t.offsetWidth, th = t.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    let x = r.left + r.width / 2 - tw / 2, y = r.bottom + 8;
    if (y + th > H - 4) y = r.top - th - 8;
    x = Math.max(4, Math.min(x, W - tw - 4));
    y = Math.max(4, y);
    t.style.left = x + 'px'; t.style.top = y + 'px';
  };

  document.addEventListener('mouseover', (e) => {
    const target = e.target && e.target.closest ? e.target.closest('[title],[data-tip]') : null;
    if (target === cur) return;
    hide(); giveBack();
    if (!target) return;
    const text = target.getAttribute('title') || target.__tipText;
    if (!text) return;
    if (target.getAttribute('title')) { target.__tipText = text; target.removeAttribute('title'); }
    cur = target;
    timer = setTimeout(() => { if (cur === target && document.contains(target)) show(target, text); }, delay());
  }, true);
  document.addEventListener('mouseout', (e) => {
    if (cur && (!e.relatedTarget || !cur.contains(e.relatedTarget))) { hide(); giveBack(); }
  }, true);
  ['pointerdown', 'wheel', 'keydown', 'scroll', 'contextmenu'].forEach((n) => document.addEventListener(n, hide, true));
  window.addEventListener('blur', () => { hide(); giveBack(); });
  PV.tooltipHide = hide;
})();
