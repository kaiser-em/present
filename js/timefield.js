/* Present — champs d'heure au format 12 h (AM/PM) en anglais.
   <input type="time"> suit la langue du système, pas celle de l'app : en anglais on le remplace par trois listes
   (heure · minute · AM/PM) et l'input d'origine reste, caché, source de vérité en « HH:MM » (valeur lue et écrite
   par le reste du code, évènements input/change relayés). En français, le champ natif est conservé. */
(function () {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const pad = (n) => String(n).padStart(2, '0');
  const opts = (a, b, f) => Array.from({ length: b - a + 1 }, (_, i) => `<option value="${a + i}">${f(a + i)}</option>`).join('');

  function build(inp) {
    inp.dataset.tf = '1';
    const w = document.createElement('span'); w.className = 'tf';
    const lab = inp.getAttribute('aria-label') || '';
    w.innerHTML = `<select class="inp tf__h" aria-label="${lab} hour"><option value="">--</option>${opts(1, 12, String)}</select><b>:</b>` +
      `<select class="inp tf__m" aria-label="${lab} minute"><option value="">--</option>${opts(0, 59, pad)}</select>` +
      `<select class="inp tf__p" aria-label="AM/PM"><option value="am">AM</option><option value="pm">PM</option></select>`;
    inp.after(w); inp.style.display = 'none';
    const [H, M, P] = w.querySelectorAll('select');
    const paint = () => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(desc.get.call(inp) || '');
      if (!m) { H.value = ''; M.value = ''; P.value = 'am'; return; }
      const h = +m[1]; H.value = String(h % 12 || 12); M.value = String(+m[2]); P.value = h < 12 ? 'am' : 'pm';
    };
    Object.defineProperty(inp, 'value', { configurable: true, get() { return desc.get.call(inp); }, set(v) { desc.set.call(inp, v); paint(); } });
    const push = () => {
      let v = '';
      if (H.value !== '') {
        if (M.value === '') M.value = '0';
        const h = (+H.value % 12) + (P.value === 'pm' ? 12 : 0);
        v = `${pad(h)}:${pad(+M.value)}`;
      }
      desc.set.call(inp, v);
      inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    };
    w.addEventListener('change', (e) => { e.stopPropagation(); push(); });
    paint();
  }
  const run = (root) => { if (window.I18n && I18n.lang === 'en') (root || document).querySelectorAll('input[type=time]:not([data-tf])').forEach(build); };
  let raf = 0;
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => run()); })
    .observe(document.documentElement, { childList: true, subtree: true });
  window.TimeField = { run };
  document.addEventListener('DOMContentLoaded', () => run());
})();
