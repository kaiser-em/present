/* Present — défis : « faire X au moins N jours sur S ». Progression calculée à partir des données (aucun compteur à tenir). */
(function () {
  const esc = U.esc;
  const PRESETS = [[3, 3], [5, 7], [7, 7], [10, 14], [20, 30]];
  const all = () => (Store.settings.challenges || []);
  const save = (list) => Store.setSettings({ challenges: list });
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
      const habits = Store.activeHabits(); let pick = habits[0] && habits[0].id, preset = 2;
      const list = Challenges.list().slice().reverse();
      UI.sheet({
        title: T('ch.title'), full: true,
        body: '<div id="ch-body"></div>',
        onMount(el) {
          const body = el.querySelector('#ch-body');
          const paint = () => {
            body.innerHTML = `${habits.length ? `<div class="card set"><div class="sec-hd sec-hd--in"><h2>${T('ch.new')}</h2></div>
              <h3 class="co__h">${T('ch.pick')}</h3><div class="chips" data-k="habit">${habits.map((h) => `<button type="button" class="chip${h.id === pick ? ' on' : ''}" data-v="${h.id}">${esc(h.name)}</button>`).join('')}</div>
              <h3 class="co__h">${T('ch.goal')}</h3><div class="chips" data-k="preset">${PRESETS.map(([n, s], i) => `<button type="button" class="chip${i === preset ? ' on' : ''}" data-v="${i}">${T('ch.opt', { n, s })}</button>`).join('')}</div>
              <button type="button" class="btn btn--primary btn--full" data-go style="margin-top:14px">${Icons.i('trophy', 18)} ${T('ch.start')}</button></div>` : `<p class="muted">${T('ch.noHabits')}</p>`}
              <div class="sec-hd"><h2>${T('ch.history')}</h2></div>
              ${list.length ? `<div class="stack">${list.map((x) => `<div class="row-card row-card--sm">${UI.bubble(x.h.icon, x.h.color, 34, 17)}<span class="row-card__txt"><b>${esc(x.h.name)}</b><small>${T('ch.desc', { h: x.h.name, n: x.c.target, s: x.c.span })} · ${x.done}/${x.c.target}</small></span>
                ${x.c.status === 'active' ? `<span class="tag tag--g">${T('ch.active')}</span>` : `<span class="tag">${T('ch.state.' + x.c.status)}</span>`}
                <button type="button" class="icon-btn" data-del="${x.c.id}" aria-label="${T('ch.delete')}">${Icons.i('trash', 18)}</button></div>`).join('')}</div>` : `<p class="muted">${T('ch.none')}</p>`}`;
          };
          body.addEventListener('click', (e) => {
            const chip = e.target.closest('.chip'), del = e.target.closest('[data-del]');
            if (chip) { const k = chip.parentElement.dataset.k; if (k === 'habit') pick = chip.dataset.v; else preset = +chip.dataset.v; return paint(); }
            if (del) { save(all().filter((c) => c.id !== del.dataset.del)); const i = list.findIndex((x) => x.c.id === del.dataset.del); if (i >= 0) list.splice(i, 1); return paint(); }
            if (e.target.closest('[data-go]') && pick) {
              const [n, s] = PRESETS[preset];
              save([...all(), { id: 'c_' + Math.random().toString(36).slice(2, 8), habitId: pick, target: n, span: s, start: U.today(), status: 'active' }]);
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
