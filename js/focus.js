/* Present — mode focus : une seule chose à l'écran (compte à rebours, respiration, ambiance sonore générée localement).
   « Blocage des distractions » = ce qu'une PWA peut vraiment faire : notifications et toasts masqués, écran maintenu allumé.
   Le temps peut être imputé à une tâche / habitude du jour (comme le chronomètre). */
(function () {
  const esc = U.esc, DURS = [15, 25, 45, 60];
  let ctx = null, nodes = [], wake = null;

  /* ambiance : bruit généré par WebAudio (aucun fichier) */
  const noise = (type) => {
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (type === 'ocean') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w * 0.5; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; return src;
  };
  const stopSound = () => { nodes.forEach((n) => { try { n.stop ? n.stop() : n.disconnect(); } catch (e) {} }); nodes = []; };
  const playSound = (kind) => {
    stopSound(); if (kind === 'none') return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume();
      const src = noise(kind), g = ctx.createGain(), f = ctx.createBiquadFilter(); g.gain.value = kind === 'rain' ? 0.35 : 0.5;
      if (kind === 'rain') { f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 0.5; } else { f.type = 'lowpass'; f.frequency.value = 600; }
      src.connect(f); f.connect(g); g.connect(ctx.destination); src.start(); nodes.push(src);
      if (kind === 'ocean') { const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.28; lfo.connect(lg); lg.connect(g.gain); lfo.start(); nodes.push(lfo); }
    } catch (e) { /* audio indisponible : on reste en silence */ }
  };
  const chime = () => {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      [660, 880].forEach((hz, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.25 + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 1.2); o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + i * 0.25); o.stop(ctx.currentTime + i * 0.25 + 1.3); });
    } catch (e) {}
  };
  const keepAwake = async (on) => { try { if (on && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); else if (wake) { await wake.release(); wake = null; } } catch (e) {} };
  const mmss = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  const Focus = {
    open(link) {
      if (document.getElementById('focus')) return;
      const items = Store.itemsOn(U.today()).filter((i) => !i.done);
      const S = { dur: 25, left: 25 * 60, run: false, ambiance: 'none', link: link || '', t0: 0, spent: 0, iv: 0 };
      const el = document.createElement('div'); el.id = 'focus'; el.className = 'focus'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', T('fc.title'));
      document.body.appendChild(el); document.body.classList.add('is-focus'); keepAwake(true); history.pushState({ focus: 1 }, ''); let pushed = true;
      const chips = (k, opts, val) => `<div class="chips" data-k="${k}">${opts.map(([v, l]) => `<button type="button" class="chip${String(v) === String(val) ? ' on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
      const paint = () => {
        el.innerHTML = `<button type="button" class="focus__x icon-btn" data-x aria-label="${T('fc.close')}">${Icons.i('x', 24)}</button>
          <div class="focus__c"><div class="focus__orb${S.run ? ' run' : ''}"></div><div class="focus__t" aria-live="off">${mmss(S.left)}</div><p class="focus__s">${T('fc.breathe')}</p></div>
          <div class="focus__ctl">
            ${S.run || S.spent ? '' : `<h3>${T('fc.dur')}</h3>${chips('dur', DURS.map((n) => [n, T('min') === 'min' ? n + ' min' : n + ' min']), S.dur)}`}
            <h3>${T('fc.ambiance')}</h3>${chips('amb', [['none', T('fc.none')], ['rain', T('fc.rain')], ['ocean', T('fc.ocean')]], S.ambiance)}
            ${S.run || S.spent ? '' : `<h3>${T('fc.link')}</h3><select class="inp" data-k="link"><option value="">${T('fc.nolink')}</option>${items.map((i) => `<option value="${i.kind}:${i.id}"${S.link === i.kind + ':' + i.id ? ' selected' : ''}>${esc(i.title)}</option>`).join('')}</select>`}
            <div class="focus__btns"><button type="button" class="btn btn--primary btn--lg" data-go>${S.run ? Icons.i('pause', 20) + ' ' + T('fc.pause') : Icons.i('play', 20) + ' ' + T(S.spent ? 'fc.resume' : 'fc.start')}</button>${S.spent ? `<button type="button" class="btn btn--soft btn--lg" data-end>${T('fc.stop')}</button>` : ''}</div>
            <p class="focus__dnd">${T('fc.dnd')}</p></div>`;
      };
      const tick = () => {
        const used = S.spent + (Date.now() - S.t0) / 1000; S.left = Math.max(0, S.dur * 60 - used);
        const t = el.querySelector('.focus__t'); if (t) t.textContent = mmss(S.left);
        if (S.left <= 0) finish(true);
      };
      const halt = () => { if (S.run) { S.spent += (Date.now() - S.t0) / 1000; S.run = false; clearInterval(S.iv); } };
      function finish(auto) {
        halt(); stopSound(); const min = Math.round(S.spent / 60);
        if (S.link && min >= 1) { const [k, id] = S.link.split(':'); Store.addSpent(k, id, U.today(), min); }
        if (auto) { chime(); UI.haptic(40); }
        close(); UI.toast(auto ? T('fc.done') : (min >= 1 ? T('fc.logged', { d: U.dur(min) }) : T('fc.close')), { icon: 'check', ms: 3500 });
      }
      function close() { halt(); stopSound(); keepAwake(false); document.body.classList.remove('is-focus'); el.remove(); window.removeEventListener('popstate', onPop); if (pushed && history.state && history.state.focus) { pushed = false; history.back(); } }
      const onPop = () => { pushed = false; close(); };
      window.addEventListener('popstate', onPop);
      el.addEventListener('click', (e) => {
        const chip = e.target.closest('.chip'), k = chip && chip.parentElement.dataset.k;
        if (chip && k === 'dur') { S.dur = +chip.dataset.v; S.left = S.dur * 60; return paint(); }
        if (chip && k === 'amb') { S.ambiance = chip.dataset.v; if (S.run) playSound(S.ambiance); return paint(); }
        if (e.target.closest('[data-x]')) { return S.spent >= 60 ? finish(false) : close(); }
        if (e.target.closest('[data-end]')) return finish(false);
        if (e.target.closest('[data-go]')) {
          if (S.run) { halt(); stopSound(); } else { S.run = true; S.t0 = Date.now(); S.iv = setInterval(tick, 500); playSound(S.ambiance); }
          paint();
        }
      });
      el.addEventListener('change', (e) => { if (e.target.dataset.k === 'link') S.link = e.target.value; });
      paint();
    }
  };
  window.Focus = Focus;
})();
