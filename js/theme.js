/* Present — thème : clair / sombre résolu + couleur d'accent lisible dans les deux modes.
   Chargé dans <head> (avant le 1er rendu) pour éviter tout flash ; réutilisé par App.applyTheme(). */
(function () {
  const ACCENTS = [
    { id: 'coral', name: 'Corail', hex: '#F29B93' }, { id: 'blue', name: 'Bleu', hex: '#5F84A8' },
    { id: 'green', name: 'Vert', hex: '#8FBF6A' }, { id: 'purple', name: 'Prune', hex: '#8E4568' },
    { id: 'orange', name: 'Ambre', hex: '#E8A800' }, { id: 'teal', name: 'Turquoise', hex: '#3FA7A0' },
    { id: 'pink', name: 'Rose', hex: '#C0587A' }, { id: 'indigo', name: 'Indigo', hex: '#5F6FA8' }
  ];
  const DARK_INK = '#2A0F0C', SURFACE_DARK = '#1C1C1F';
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A.map((v, i) => v + (B[i] - v) * t)); };

  // sombre : on éclaircit un accent trop foncé pour qu'il reste visible sur la surface
  const accentFor = (h, dark) => { if (!dark) return h; let c = h, t = 0; while (contrast(c, SURFACE_DARK) < 4 && t < 0.9) { t += 0.08; c = mix(h, '#FFFFFF', t); } return c; };
  // texte posé sur un fond d'accent : blanc si le contraste est correct, sinon encre foncée
  const onColor = (h) => (contrast(h, '#FFFFFF') >= 3.6 ? '#FFFFFF' : DARK_INK);

  const Theme = {
    ACCENTS, onColor, accentFor,
    isDark(s) { const t = (s || {}).theme; return t === 'dark' || (t !== 'light' && !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); },
    apply(s) {
      s = s || {};
      const root = document.documentElement, dark = Theme.isDark(s);
      const a = ACCENTS.find((x) => x.id === s.colorTheme) || ACCENTS[0], p = accentFor(a.hex, dark);
      root.dataset.theme = dark ? 'dark' : 'light';
      root.dataset.density = s.density === 'compact' ? 'compact' : 'comfortable';
      root.style.setProperty('--accent', p);
      root.style.setProperty('--on-primary', onColor(p));
      const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', dark ? '#121214' : '#F2F2F4');
      return dark;
    }
  };
  window.Theme = Theme;
  try { Theme.apply((JSON.parse(localStorage.getItem('present_v2') || '{}').settings) || {}); } catch (e) { Theme.apply({}); }
})();
