// Application state, saved settings and keyboard shortcuts
(function () {
  const KEY = 'pv.settings.v1';
  const FAVS = 'pv.favimages.v1';

  const DEFAULT_SHORTCUTS = {
    open: 'Ctrl+O', save: 'Ctrl+S', saveAs: 'Ctrl+Shift+S', undo: 'Ctrl+Z', redo: 'Ctrl+Y',
    zoomIn: '+', zoomOut: '-', fit: '0', actual: '1', fullscreen: 'F', slideshow: 'F5',
    rotateLeft: 'L', rotateRight: 'R', flipH: 'H', flipV: 'V', favorite: 'Ctrl+B',
    next: 'ArrowRight', prev: 'ArrowLeft', toggleBrowse: 'Enter', del: 'Delete', selectAll: 'Ctrl+A', deselect: 'Ctrl+D', invertSelection: 'Ctrl+I',
    // mouse shortcuts (modifier + mouse action)
    healSource: 'Ctrl+Click', brushSize: 'Ctrl+Wheel', brushHardness: 'Ctrl+Alt+Wheel', brushFlow: 'Ctrl+Shift+Wheel', drawSelectTool: 'RightClick', selTolerance: 'Ctrl+Alt+Wheel',
    copyImage: 'Ctrl+C', closeTab: 'Ctrl+W', newCanvas: 'Ctrl+N',
  };

  const defaults = () => ({
    lang: 'ar', theme: 'dark', uiStyle: 'tabs', startLocation: 'pc', lastPath: '', viewMode: 'thumbs', thumbSize: 150,
    viewBg: 'gray', railOff: true, propsOff: true, autoUpdate: true, timingLog: false, winW: 0, winH: 0, capDelay: 0, capHide: true, showLabels: true, labelsMenu: true, labelsRail: true, labelsViewBar: true, labelsBrowseBar: true,
    units: 'px', qrText: 'IMGGlass', tipDelay: 'fast', slideSeconds: 3, undoLimit: 50, shortcutsVer: 3,
    exportDirs: { single: '', batch: '', merge: '', capture: '' },
    favFolders: [], shortcuts: Object.assign({}, DEFAULT_SHORTCUTS),
  });

  const S = {
    data: defaults(),
    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
        const d = defaults();
        S.data = Object.assign(d, raw);
        S.data.exportDirs = Object.assign(d.exportDirs, raw.exportDirs || {});
        S.data.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS, raw.shortcuts || {});
        // older saved versions: take the old single "show names" switch for the four new ones, and refresh changed shortcut defaults
        if (raw.labelsMenu === undefined && raw.showLabels !== undefined) S.data.labelsMenu = S.data.labelsRail = S.data.labelsViewBar = S.data.labelsBrowseBar = !!raw.showLabels;
        if ((raw.shortcutsVer || 1) < 2) { S.data.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS); S.data.shortcutsVer = 2; }
        if ((raw.shortcutsVer || 1) < 3) {
          // new defaults: Fit window = 0, Full screen = F (only when the user had not changed them)
          if (S.data.shortcuts.fit === 'F') S.data.shortcuts.fit = '0';
          if (S.data.shortcuts.fullscreen === 'F11') S.data.shortcuts.fullscreen = 'F';
          S.data.shortcutsVer = 3;
        }
        if (!['white', 'black', 'gray'].includes(S.data.viewBg)) S.data.viewBg = 'gray';
      } catch (e) { S.data = defaults(); }
      return S.data;
    },
    save() { try { localStorage.setItem(KEY, JSON.stringify(S.data)); } catch (e) { /* ignore */ } },
    set(k, v) { S.data[k] = v; S.save(); PV.bus.emit('settings', k, v); },
    defaultShortcuts: DEFAULT_SHORTCUTS,
    favImages: new Set(),
    loadFavs() { try { S.favImages = new Set(JSON.parse(localStorage.getItem(FAVS) || '[]')); } catch (e) { S.favImages = new Set(); } },
    saveFavs() { try { localStorage.setItem(FAVS, JSON.stringify([...S.favImages])); } catch (e) { /* ignore */ } },
  };

  // Turn a keyboard event into "Ctrl+Shift+Key". Letters and digits are taken from the physical key,
  // so shortcuts keep working when the keyboard language is Arabic (or any other language).
  const CODE_KEYS = { Equal: '+', Minus: '-', NumpadAdd: '+', NumpadSubtract: '-', BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.' };
  S.keyName = (e) => {
    let k = e.key;
    if (['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process'].includes(k)) return '';
    const c = e.code || '';
    if (k.length === 1 && /[^\x00-\x7F]/.test(k)) {
      if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
      else if (/^Digit[0-9]$/.test(c)) k = c.slice(5);
      else if (CODE_KEYS[c]) k = CODE_KEYS[c];
    }
    if (k === ' ') k = 'Space';
    if (k.length === 1) k = k.toUpperCase();
    if (k === '=') k = '+';
    return k;
  };
  S.combo = (e) => {
    const k = S.keyName(e);
    if (!k) return '';
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey && (k.length > 1 || e.ctrlKey || e.metaKey)) parts.push('Shift');
    parts.push(k);
    return parts.join('+');
  };

  S.MOUSE_ACTIONS = ['healSource', 'brushSize', 'brushHardness', 'brushFlow', 'drawSelectTool', 'selTolerance'];
  // "Ctrl+Alt+Wheel", "Shift+Click", "RightClick" ... kind: 'Click' | 'Wheel' | 'DoubleClick'
  S.mouseCombo = (e, kind) => {
    if (kind === 'Click') kind = e.button === 2 ? 'RightClick' : e.button === 1 ? 'MiddleClick' : 'Click';
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    parts.push(kind);
    return parts.join('+');
  };
  S.mouseIs = (action, e, kind) => !!S.data.shortcuts[action] && S.data.shortcuts[action] === S.mouseCombo(e, kind);

  S.actionFor = (combo) => {
    const m = S.data.shortcuts;
    for (const a in m) if (m[a] === combo) return a;
    return null;
  };

  PV.settings = S;
  PV.state = { docs: [], cur: null, mode: 'view', tool: '', colors: { fill: '#ffffff', stroke: '#000000' }, style: null };
})();
