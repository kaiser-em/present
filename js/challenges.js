/* Present — défis : « faire X au moins N jours sur S ». Progression calculée à partir des données (aucun compteur à tenir). */
(function () {
  const esc = U.esc;
  const PRESETS = [[3, 3], [5, 7], [7, 7], [10, 14], [20, 30]];
  const all = () => (Store.settings.challenges || []);
  const save = (list) => Store.setSettings({ challenges: list });
  const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(+n || a)));
  const info = (c) => {
    const h = Store.habit(c.habitId), today = U.today(), end = U.add(c.start, c.span - 1);
    let done = 0;
    if (h) for (let d = c.start; d <= end && d <= today; d = U.add(d, 1)) if (Store.streakOk(h, d)) done++;
    const left = Math.max(0, Math.round((U.parse(end) - U.parse(today)) / 864e5) + 1);
    return { c, h, done, left, end, pct: Math.min(100, U.pct(done, c.target)) };
  };
  const Challenges = {
    list: () => all().map(info).filter((x) => x.h),
    active: () => Challenges.list().filter((x) => x.c.status === 'active'),
    /* clôture les défis réussis / échus ; ne réécrit que si quelque chose change (pas de boucle de rendu) */
    sync() {
      let changed = false; const today = U.today();
      const next = all().map((c) => {
        if (c.status !== 'active') return c;
        const i = info(c); if (!i.h) return c;
        if (i.done >= c.target) { changed = true; UI.toast(T('ch.won', { h: i.h.name }), { icon: 'trophy', ms: 4500 }); UI.haptic(30); return { ...c, status: 'won' }; }
        if (today > i.end) { changed = true; UI.toast(T('ch.lost', { h: i.h.name }), { ms: 3500 }); return { ...c, status: 'lost' }; }
        return c;
      });
      if (changed) save(next);
    },
    card() {
      const act = Challenges.active();
      if (!act.length) return `<button type="button" class="coachcard" data-act="ch-open">${UI.bubble('trophy', 'var(--gold)', 42, 21)}<span class="coachcard__t"><small>${T('ch.title')}</small><b>${T('ch.invite')}</b></span>${Icons.i('right', 20)}</button>`;
      return `<section class="card chl"><div class="sec-hd sec-hd--in"><h2>${T('ch.title')}</h2><button type="button" class="link" data-act="ch-open">${T('ch.new')}</button></div>
        ${act.map((x) => `<div class="chl__it" style="--c:${x.h.color}"><div class="chl__t">${UI.bubble(x.h.icon, x.h.color, 34, 17)}<span><b>${esc(x.h.name)}</b><small class="muted">${T('ch.opt', { n: x.c.target, s: x.c.span })} · ${T('ch.left', { d: x.left })}</small></span><em>${x.done}/${x.c.target}</em></div><div class="bar"><i style="width:${x.pct}%"></i></div></div>`).join('')}</section>`;
    },
    open() {
      const habits = Store.activeHabits(); let pick = habits[0] && habits[0].id;
      // objectif libre : N jours sur S jours (les préréglages ne sont que des raccourcis)
      let target = 7, span = 7;
      const list = Challenges.list().slice().reverse();
      UI.sheet({
        title: T('ch.title'), full: true,
        body: '<div id="ch-body"></div>',
        onMount(el) {
          const body = el.querySelector('#ch-body');
          const paint = () => {
            body.innerHTML = `${habits.length ? `<div class="card set"><div class="sec-hd sec-hd--in"><h2>${T('ch.new')}</h2></div>
              <h3 class="co__h">${T('ch.pick')}</h3><div class="chips" data-k="habit">${habits.map((h) => `<button type="button" class="chip${h.id === pick ? ' on' : ''}" data-v="${h.id}">${esc(h.name)}</button>`).join('')}</div>
              <h3 class="co__h">${T('ch.goal')}</h3><div class="chips" data-k="preset">${PRESETS.map(([n, s], i) => `<button type="button" class="chip${n === target && s === span ? ' on' : ''}" data-n="${n}" data-s="${s}" data-v="${i}">${T('ch.opt', { n, s })}</button>`).join('')}</div>
              <div class="row2" style="margin-top:12px">
                <label class="fld"><span>${T('ch.target')}</span><input class="inp" id="ch-n" type="number" inputmode="numeric" min="1" max="365" value="${target}"></label>
                <label class="fld"><span>${T('ch.span')}</span><input class="inp" id="ch-s" type="number" inputmode="numeric" min="1" max="365" value="${span}"></label></div>
              <p class="muted small" id="ch-sum">${T('ch.desc', { h: (habits.find((h) => h.id === pick) || habits[0]).name, n: target, s: span })}</p>
              <button type="button" class="btn btn--primary btn--full" data-go style="margin-top:14px">${Icons.i('trophy', 18)} ${T('ch.start')}</button></div>` : `<p class="muted">${T('ch.noHabits')}</p>`}
              <div class="sec-hd"><h2>${T('ch.history')}</h2></div>
              ${list.length ? `<div class="stack">${list.map((x) => `<div class="row-card row-card--sm">${UI.bubble(x.h.icon, x.h.color, 34, 17)}<span class="row-card__txt"><b>${esc(x.h.name)}</b><small>${T('ch.desc', { h: x.h.name, n: x.c.target, s: x.c.span })} · ${x.done}/${x.c.target}</small></span>
                ${x.c.status === 'active' ? `<span class="tag tag--g">${T('ch.active')}</span>` : `<span class="tag">${T('ch.state.' + x.c.status)}</span>`}
                <button type="button" class="icon-btn" data-del="${x.c.id}" aria-label="${T('ch.delete')}">${Icons.i('trash', 18)}</button></div>`).join('')}</div>` : `<p class="muted">${T('ch.none')}</p>`}`;
            const n = body.querySelector('#ch-n'), s = body.querySelector('#ch-s');
            if (!n) return;
            const refresh = () => {
              target = clamp(n.value, 1, 365); span = clamp(s.value, 1, 365);
              const sum = body.querySelector('#ch-sum');
              const h = habits.find((x) => x.id === pick) || habits[0];
              if (sum) sum.textContent = T('ch.desc', { h: h.name, n: target, s: span }) + ' · ' + T('ch.opt', { n: target, s: span });
              body.querySelectorAll('[data-k=preset] .chip').forEach((c) => c.classList.toggle('on', +c.dataset.n === target && +c.dataset.s === span));
            };
            n.oninput = s.oninput = refresh;
            n.onchange = () => { n.value = clamp(n.value, 1, 365); refresh(); };
            s.onchange = () => { s.value = clamp(s.value, 1, 365); refresh(); };
          };
          body.addEventListener('click', (e) => {
            const chip = e.target.closest('.chip'), del = e.target.closest('[data-del]');
            if (chip) {
              const k = chip.parentElement.dataset.k;
              if (k === 'habit') { pick = chip.dataset.v; const sum = body.querySelector('#ch-sum'), h = habits.find((x) => x.id === pick); if (sum && h) sum.textContent = T('ch.desc', { h: h.name, n: target, s: span }); return paint(); }
              target = +chip.dataset.n; span = +chip.dataset.s; return paint();
            }
            if (del) { save(all().filter((c) => c.id !== del.dataset.del)); const i = list.findIndex((x) => x.c.id === del.dataset.del); if (i >= 0) list.splice(i, 1); return paint(); }
            if (e.target.closest('[data-go]') && pick) {
              const n = body.querySelector('#ch-n'), s = body.querySelector('#ch-s');
              target = clamp(n ? n.value : target, 1, 365); span = clamp(s ? s.value : span, 1, 365);
              if (target > span) span = target;                                   // un défi ne peut pas viser plus de jours que sa durée
              save([...all(), { id: 'c_' + Math.random().toString(36).slice(2, 8), habitId: pick, target, span, start: U.today(), status: 'active' }]);
              UI.toast(T('ch.created'), { icon: 'check' }); UI.haptic(12); UI.closeAll ? UI.closeAll() : history.back();
            }
          });
          paint();
        }
      });
    }
  };
  Store.on(() => Challenges.sync());
  window.Challenges = Challenges;
})();
