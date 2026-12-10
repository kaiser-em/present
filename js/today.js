/* Present — écran Accueil */
(function () {
  const esc = U.esc;
  let prevPct = null;

  const habitRow = (h, date) => {
    const done = Store.isDone(h.id, date), v = Store.value(h.id, date), m = Store.meas(h);
    const prog = m ? `${Store.fmtVal(h, v)} / ${Store.fmtVal(h, h.target)}` : h.goal;
    const sub = [prog, h.time && U.t12(h.time), Store.note(h.id, date) && '✎'].filter(Boolean).join(' · ');
    return `<div class="row-card${done ? ' is-done' : ''}" data-id="${h.id}">
      <button type="button" class="row-card__main" data-act="habit-open" data-id="${h.id}">${UI.bubble(h.icon, h.color, 42, 21)}
        <span class="row-card__txt"><b>${esc(h.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>
      ${Forms.chk(h, date, 'habit-toggle')}</div>`;
  };
  const taskRow = (it) => `<div class="row-card${it.done ? ' is-done' : ''}">
      <button type="button" class="row-card__main" data-act="task-open" data-id="${it.id}">${UI.bubble(it.icon, it.color, 42, 21)}
        <span class="row-card__txt"><b>${esc(it.title)}</b><small>${it.start !== null ? U.hm(it.start) + (it.dur ? ' – ' + U.hm((it.start + it.dur) % 1440) : '') : T('tl.noTime')}</small></span></button>
      <button type="button" class="chk${it.done ? ' on' : ''}" data-act="task-toggle" data-id="${it.id}" role="checkbox" aria-checked="${it.done}" aria-label="${esc(it.title)}">${Icons.i('check', 16, 3.2)}</button></div>`;

  const Today = {
    acts: {
      'habit-open': (el) => Forms.entry(el.dataset.id, U.today()),
      'habit-toggle': (el) => App.toggleItem({ kind: 'habit', id: el.dataset.id, date: U.today() }),
      'task-open': (el) => Forms.task({ id: el.dataset.id, date: U.today() }),
      'task-toggle': (el) => App.toggleItem({ kind: 'task', id: el.dataset.id, date: U.today() }),
      'home-add-habit': () => Forms.habit(),
      'home-next': () => App.go('timeline', U.today()),
      'home-auto': () => Autopilot.open(U.today()),
      'home-focus': () => Focus.open(),
      'home-custom': () => Today.customize(),
      'ch-open': () => Challenges.open(),
      'jr-open': () => Journal.open(U.today()),
      'home-bell': () => Today.bell(),
      'home-all': () => App.go('calendar'),
      'home-coach': () => App.go('coach'),
      'home-verse': () => App.go('coach', 'verse'),
      'rl-open': () => window.Rules && Rules.open(),
      'rl-toggle': (el) => { const r = window.Rules && Rules.all().find((x) => x.id === el.dataset.id); if (!r) return; Rules.toggle(r, el.dataset.d || U.today()); UI.haptic(12); }
    },
    fab: 'add',
    greet(g, name) { const w = T('greet.' + g).replace(/\s*!$/, ''); return w + (name ? ' ' + name : '') + (I18n.lang === 'fr' ? ' !' : '!'); },

    KEYS: ['hero', 'coach', 'autopilot', 'next', 'challenges', 'rules', 'habits', 'tasks', 'journal', 'goal', 'quote'],
    fullOrder(H) { const o = (H.order || []).filter((k) => Today.KEYS.includes(k)); Today.KEYS.forEach((k) => { if (!o.includes(k)) o.push(k); }); return o; },
    order(H) { const hidden = new Set(H.hidden || []); return Today.fullOrder(H).filter((k) => !hidden.has(k)); },
    customize() {
      UI.sheet({
        title: T('home.title'), cls: 'sheet--dialog',
        body: '<p class="muted small">' + T('home.sub') + '</p><div id="hc-list" class="stack"></div>',
        foot: `<button class="btn btn--soft btn--full" id="hc-reset" type="button">${T('home.reset')}</button>`,
        onMount(el) {
          const list = el.querySelector('#hc-list');
          const get = () => ({ order: Today.fullOrder(Store.settings.home || {}), hidden: [...((Store.settings.home || {}).hidden || [])] });
          const put = (h) => Store.setSettings({ home: h });
          const paint = () => {
            const h = get();
            list.innerHTML = h.order.map((k, i) => `<div class="row-card row-card--sm hc__r" data-k="${k}"><span class="row-card__txt"><b>${T('home.' + k)}</b></span>
              <button type="button" class="icon-btn" data-mv="-1" ${i === 0 ? 'disabled' : ''} aria-label="${T('home.up')}">${Icons.i('left', 18).replace('<svg', '<svg style="transform:rotate(90deg)"')}</button>
              <button type="button" class="icon-btn" data-mv="1" ${i === h.order.length - 1 ? 'disabled' : ''} aria-label="${T('home.down')}">${Icons.i('left', 18).replace('<svg', '<svg style="transform:rotate(-90deg)"')}</button>
              <button type="button" class="switch${h.hidden.includes(k) ? '' : ' on'}" data-tg role="switch" aria-checked="${!h.hidden.includes(k)}" aria-label="${T('home.show')}"><i></i></button></div>`).join('');
          };
          list.addEventListener('click', (e) => {
            const row = e.target.closest('.hc__r'); if (!row) return; const k = row.dataset.k, h = get(), i = h.order.indexOf(k);
            const mv = e.target.closest('[data-mv]');
            if (mv) { const j = i + +mv.dataset.mv; if (j < 0 || j >= h.order.length) return; h.order.splice(j, 0, h.order.splice(i, 1)[0]); }
            else if (e.target.closest('[data-tg]')) { const x = h.hidden.indexOf(k); if (x >= 0) h.hidden.splice(x, 1); else h.hidden.push(k); }
            else return;
            put(h); paint();
          });
          el.querySelector('#hc-reset').onclick = () => { put({ order: [], hidden: [] }); paint(); };
          paint();
        }
      });
    },
    render() {
      const date = U.today(), hs = Store.habitsOn(date), s = Stats.day(date), streak = Stats.streak();
      const hr = new Date().getHours();
      const g = hr < 5 ? 'night' : hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening';
      const tasks = Store.itemsOn(date).filter((i) => i.kind === 'task');
      const now = U.nowMin();
      const next = Store.itemsOn(date).filter((i) => !i.done && i.start !== null && (i.start >= now || (i.dur && i.start + i.dur > now)))[0];
      const goal = Stats.nextMilestone(streak);
      const quote = T('quote.' + ((U.parse(date).getDate() % 5) + 1));
      const pct = s.total ? s.pct : 0;
      Today._pct = pct;

      const parts = {
        hero: `        <section class="card hero">
          <div class="hero__ring">${UI.ring(prevPct ?? 0, 104, 10)}<div class="hero__pct">${pct}<small>%</small></div></div>
          <div class="hero__info">
            <div class="hero__big">${s.done}<span> / ${s.total}</span></div><div class="muted">${T('today.habitsToday')}</div>
            <div class="hero__streak">${Icons.i('flame', 18, 2.2)}<b>${streak}</b> ${T(streak > 1 ? 'days' : 'day')}<small class="muted"> · ${T('today.streak')}</small></div>
          </div>
        </section>`,
        coach: `        ${window.CoachView && CoachView.info && CoachView.info.verse_due ? `<button type="button" class="coachcard" data-act="home-verse">${UI.bubble('book', 'var(--primary)', 42, 21)}<span class="coachcard__t"><small>${I18n.lang === 'fr' ? 'Verset à réviser' : 'Verse to review'}</small><b>${esc(CoachView.info.verse_due.ref)}</b></span>${Icons.i('right', 20)}</button>` : ''}
        ${window.CoachView && CoachView.info && CoachView.info.last ? `<button type="button" class="coachcard" data-act="home-coach">${UI.bubble('sparkle', 'var(--primary)', 42, 21)}<span class="coachcard__t"><small>Coach${CoachView.info.unread ? ' · ●' : ''}</small><b>${esc(CoachView.info.last.title || CoachView.info.last.text.slice(0, 70))}</b>${CoachView.info.last.title ? `<em>${esc(CoachView.info.last.text.slice(0, 90))}</em>` : ''}</span>${Icons.i(CoachView.info.last.audio ? 'play' : 'right', 20)}</button>` : ''}`,
        autopilot: `        ${Autopilot.card(date)}`,
        next: `        ${next ? `<button type="button" class="next" data-act="home-next" style="--c:${next.color}">${UI.bubble(next.icon, next.color, 40, 20)}
          <span class="next__t"><small>${T('today.next')} · ${U.hm(next.start)}</small><b>${esc(next.title)}</b></span>${Icons.i('right', 20)}</button>` : ''}`,
        challenges: Challenges.card(),
        rules: window.Rules ? Rules.card(date) : '',
        habits: `        <div class="sec-hd"><h2>${T('today.yourHabits')}</h2><button type="button" class="link" data-act="home-all">${T('today.seeAll')} ${Icons.i('right', 14, 2.5)}</button></div>
        ${hs.length ? `<div class="stack">${hs.map((h) => habitRow(h, date)).join('')}</div>` :
          `<div class="empty">${Icons.i('leaf', 40, 1.5)}<h3>${T(Store.activeHabits().length ? 'today.restDay' : 'today.noHabits')}</h3>${Store.activeHabits().length ? '' : `<p>${T('today.noHabitsSub')}</p><button class="btn btn--primary" data-act="home-add-habit" type="button">${T('habit.new')}</button>`}</div>`}`,
        tasks: `        ${tasks.length ? `<div class="sec-hd"><h2>${T('cal.tasks')}</h2></div><div class="stack">${tasks.map(taskRow).join('')}</div>` : ''}`,
        journal: Journal.card(date),
        goal: `        <section class="card goal"><div class="goal__hd">${Icons.i('trophy', 20)}<b>${T('goal.title')}</b></div>
          <p class="muted">${T('goal.sub', { n: goal })}</p>
          <div class="bar"><i style="width:${U.pct(Math.min(streak, goal), goal)}%"></i></div>
          <div class="goal__ft"><span>${T('goal.progress', { a: streak, b: goal })}</span></div></section>`,
        quote: `        <p class="quote">“${esc(quote)}”</p>`
      };
      return `
      <header class="appbar"><div class="brand">${Icons.i('leaf', 22, 2.2)}<span>Present</span></div>
        <div class="appbar__r"><button class="icon-btn" data-act="home-focus" aria-label="${T('fc.title')}">${Icons.i('target', 22)}</button><button class="icon-btn" data-act="home-custom" aria-label="${T('home.title')}">${Icons.i('sliders', 22)}</button><button class="icon-btn" data-act="home-bell" aria-label="${T('bell.title')}">${Icons.i('bell', 22)}</button></div></header>
      <div class="page">
        <div class="hello"><h1>${esc(Today.greet(g, Store.settings.name))}</h1><p class="muted">${esc(U.longDate(date))} · ${T('today.sub')}</p></div>
        ${Today.order(Store.settings.home || {}).map((k) => parts[k] || '').join('\n')}
      </div>`;
    },

    mount(root) {
      const fill = root.querySelector('.hero__ring .ring__fill');
      if (fill) {
        const r = +fill.getAttribute('r'), c = 2 * Math.PI * r;
        requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.strokeDashoffset = (c * (1 - Today._pct / 100)).toFixed(1); }));
      }
      prevPct = Today._pct;
    },

    bell() {
      const date = U.today(), items = Store.itemsOn(date).filter((i) => i.remind !== null && i.remind !== undefined && i.start !== null);
      const supported = window.Notifier && Notifier.supported;
      const perm = supported ? Notification.permission : 'denied';
      UI.sheet({
        title: T('bell.title'), cls: 'sheet--dialog',
        body: `${items.length ? `<div class="stack">${items.map((i) => `<div class="row-card row-card--sm">${UI.bubble(i.icon, i.color, 34, 17)}<span class="row-card__txt"><b>${esc(i.title)}</b><small>${U.hm(i.start - i.remind)}${i.remind ? ' · ' + T('rem.' + i.remind) : ''}</small></span>${i.done ? `<span class="tag">${T('done')}</span>` : ''}</div>`).join('')}</div>` : `<p class="muted">${T('bell.none')}</p>`}
          ${supported && perm !== 'granted' ? `<button type="button" class="btn btn--primary btn--full" id="bell-en">${T('bell.enable')}</button>` : ''}
          ${perm === 'denied' && supported ? `<p class="muted small">${T('set.notifDenied')}</p>` : ''}
          <p class="muted small">${T('bell.note')}</p>`,
        onMount(el, close) { const b = el.querySelector('#bell-en'); if (b) b.onclick = async () => { await Notifier.ensurePermission(); close(); }; }
      });
    }
  };
  window.TodayView = Today;
})();
