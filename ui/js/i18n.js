// Translation engine. Strings live in strings.js as key: [arabic, english]
(function () {
  const dict = {};
  const I = {
    lang: 'ar',
    add(obj) { Object.assign(dict, obj); },
    has(k) { return k in dict; },
    t(key, ...args) {
      const e = dict[key];
      let s;
      if (!e) { s = key; } else { s = e[I.lang === 'en' ? 1 : 0] || e[1] || key; }
      if (args.length) s = s.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? args[i] : m));
      return s;
    },
    isRtl() { return I.lang === 'ar'; },
    setLang(l) {
      I.lang = l === 'en' ? 'en' : 'ar';
      document.documentElement.lang = I.lang;
      document.documentElement.dir = I.lang === 'ar' ? 'rtl' : 'ltr';
    },
  };
  PV.i18n = I;
  PV.t = I.t;
})();
