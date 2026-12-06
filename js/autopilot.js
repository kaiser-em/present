/* Present — Autopilote du jour
   Replanifie automatiquement la journée : tâches en retard, chevauchements, tâches « sans horaire » et boîte de réception
   sont replacées dans les plages libres. Le moteur est déterministe (aucune IA requise), rapide et hors-ligne ;
   l'utilisateur voit le plan, décoche ce qu'il refuse, applique d'un tap et peut tout annuler.
   Règles : seuls les blocs ponctuels (tâches non récurrentes, non terminées) bougent ; habitudes, récurrences,
   éléments terminés et chronomètre en cours sont des ancres fixes. */
(function () {
  const esc = U.esc;
  const DEF = { from: '07:00', to: '22:00', gap: 5, inbox: true };
  const INBOX_CAP = 5, DEF_DUR = 30;
  const cfg = () => Object.assign({}, DEF, Store.settings.autopilot || {});
  const ceil5 = (m) => Math.ceil(m / 5) * 5;
  const overlaps = (a, b) => a.s < b.e && b.s < a.e;

  /* plages libres : minutes libres dans [from, to] une fois les intervalles `busy` retirés */
  function freeMinutes(busy, from, to) {
    if (to <= from) return 0;
    const iv = busy.map((b) => ({ s: Math.max(b.s, from), e: Math.min(b.e, to) })).filter((b) => b.e > b.s).sort((a, b) => a.s - b.s);
    let free = 0, cur = from;
    iv.forEach((b) => { if (b.s > cur) free += b.s - cur; cur = Math.max(cur, b.e); });
    return free + Math.max(0, to - cur);
  }

  /* premier créneau de `dur` minutes à partir de `from`, en respectant la pause `gap` autour des blocs */
  function findSlot(busy, dur, from, limit, gap) {
    const iv = busy.map((b) => ({ s: b.s - gap, e: b.e + gap })).sort((a, b) => a.s - b.s);
    let s = ceil5(from);
    for (let guard = 0; guard < 200; guard++) {
      if (s + dur > limit) return null;
      const hit = iv.find((b) => b.e > s && b.s < s + dur);
      if (!hit) return s;
      s = ceil5(hit.e);
    }
    return null;
  }

  function plan(date, opt) {
    const c = Object.assign(cfg(), opt || {});
    const today = U.today();
    if (date < today) return { past: true, cfg: c, moves: [], unplaced: [], freeBefore: 0, freeAfter: 0, more: 0 };
    const isToday = date === today, now = isToday ? U.nowMin() : 0;
    const W0 = U.toMin(c.from) ?? 420, W1 = U.toMin(c.to) ?? 1320, gap = +c.gap || 0;
    const from0 = Math.max(W0, isToday ? ceil5(now + 5) : 0);
    const running = (it) => !!window.Timer && Timer.is('task', it.id, date);

    const items = Store.itemsOn(date);
    const movable = (it) => it.kind === 'task' && !it.repeat && !it.done && !running(it);
    const timed = items.filter((it) => it.start !== null && it.dur > 0);
    const overdue = (it) => isToday && movable(it) && it.start + it.dur <= now;

    // 1. ancres fixes : tout ce qui ne peut pas bouger (et occupe du temps)
    const anchors = [];
    timed.filter((it) => !movable(it)).forEach((it) => anchors.push({ s: it.start, e: it.start + it.dur, title: it.title }));
    // 2. blocs mobiles : en retard → à replacer ; sinon on les garde s'ils ne chevauchent rien, sinon à replacer
    const queue = [];
    timed.filter(movable).sort((a, b) => a.start - b.start).forEach((it) => {
      const iv = { s: it.start, e: it.start + it.dur, title: it.title };
      if (overdue(it)) { queue.push({ it, reason: 'overdue', min: from0 }); return; }
      const hit = anchors.find((a) => overlaps(a, iv));
      if (hit) queue.push({ it, reason: 'conflict', ref: hit.title, min: Math.max(from0, it.start) });
      else anchors.push(iv);
    });
    // 3. sans horaire (ce jour) puis boîte de réception
    items.filter((it) => it.kind === 'task' && it.start === null && movable(it)).forEach((it) => queue.push({ it, reason: 'untimed', min: from0 }));
    let more = 0;
    if (c.inbox) {
      const inbox = Store.inbox().filter((t) => !t.done);
      inbox.slice(0, INBOX_CAP).forEach((t) => queue.push({ it: { kind: 'task', id: t.id, title: t.title, icon: t.icon, color: t.color, start: null, dur: t.dur || 0, raw: t }, reason: 'inbox', min: from0 }));
      more = Math.max(0, inbox.length - INBOX_CAP);
    }

    // 4. placement glouton, dans l'ordre : retards → conflits → sans horaire → boîte de réception
    const order = { overdue: 0, conflict: 1, untimed: 2, inbox: 3 };
    queue.sort((a, b) => order[a.reason] - order[b.reason]);
    const freeBefore = freeMinutes(anchors, from0, W1), moves = [], unplaced = [];
    queue.forEach(({ it, reason, ref, min }) => {
      const dur = it.dur || DEF_DUR;
      const lo = Math.max(min, (c.after || {})[it.id] || 0);                       // « pas avant » demandé par le coach
      let s = findSlot(anchors, dur, lo, W1, gap);
      if (s === null && reason === 'conflict') s = findSlot(anchors, dur, Math.max(from0, (c.after || {})[it.id] || 0), W1, gap);
      if (s === null) { unplaced.push({ it, reason, dur }); return; }
      if (reason === 'conflict' && s === it.start) return;
      anchors.push({ s, e: s + dur, title: it.title });
      const t = it.raw;
      moves.push({ id: it.id, title: it.title, icon: it.icon, color: it.color, reason, ref, dur,
        from: { date: t.date, start: t.start, dur: t.dur }, to: { date, start: s, dur } });
    });
    return { cfg: c, moves, unplaced, freeBefore, freeAfter: freeMinutes(anchors, from0, W1), more, isToday };
  }

  const apply = (moves) => moves.map((m) => Store.updateTask(m.id, { date: m.to.date, start: m.to.start, dur: m.to.dur }));
  const undo = (moves) => moves.forEach((m) => Store.updateTask(m.id, { date: m.from.date, start: m.from.start, dur: m.from.dur }));

  /* ---------------- interface ---------------- */
  const reasonText = (m) => T('ap.r.' + m.reason);
  const slot = (m) => `${m.from.start !== null && m.from.date === m.to.date ? U.hm(m.from.start) + ' → ' : ''}${U.hm(m.to.start)} – ${U.hm((m.to.start + m.dur) % 1440)}`;

  function open(date) {
    date = date && date >= U.today() ? date : U.today();
    let review = null, noteText = '', busy = false;
    const compute = () => plan(date, review ? { after: review.afterMin } : {});
    let P = compute(), sel = new Set(P.moves.map((m) => m.id));
    UI.sheet({
      title: T('ap.title'), full: true, cls: 'apl',
      body: '<div id="ap-body"></div>',
      foot: `<button class="btn btn--soft btn--full" data-close type="button">${T('btn.close')}</button><button class="btn btn--primary btn--full" id="ap-ok" type="button"></button>`,
      onMount(el, close) {
        const body = el.querySelector('#ap-body'), ok = el.querySelector('#ap-ok');
        const setRow = (key, label, inner) => `<div class="set__r"><span>${label}</span>${inner}</div>`;
        const paint = () => {
          const n = P.moves.filter((m) => sel.has(m.id)).length, c = P.cfg;
          const gain = P.freeAfter - P.freeBefore;
          const coachOn = !window.CoachView || !CoachView.info || CoachView.info.configured;
          body.innerHTML = `
            ${P.moves.length && coachOn ? `<section class="apl__coach">
              ${review && review.summary ? `<div class="apl__say"><span class="apl__av">${Icons.i('sparkle', 16, 2.2)}</span><p>${esc(review.summary)}</p></div>` : ''}
              <div class="apl__ask"><input class="inp" id="apl-note" type="text" maxlength="300" placeholder="${esc(T('ap.notePh'))}" value="${esc(noteText)}" ${busy ? 'disabled' : ''}>
                <button type="button" class="btn btn--soft" data-ask ${busy ? 'disabled' : ''}>${Icons.i('sparkle', 16, 2.2)} ${busy ? T('ap.asking') : T(review ? 'ap.askAgain' : 'ap.ask')}</button></div></section>` : ''}
            <p class="apl__sum"><b>${esc(U.longDate(date))}</b> · ${P.moves.length ? T(P.moves.length > 1 ? 'ap.sumN' : 'ap.sum1', { n: P.moves.length }) : T('ap.empty')}</p>
            <p class="muted small">${T('ap.freeAfter', { t: U.dur(P.freeAfter) || '0 min' })}</p>
            ${P.moves.length ? `<ul class="apl__list">${P.moves.map((m) => `
              <li><label class="apl__it" style="--c:${m.color}">
                <input type="checkbox" data-id="${m.id}" ${sel.has(m.id) ? 'checked' : ''}>
                <span class="apl__ck">${Icons.i('check', 14, 3.4)}</span>
                ${UI.bubble(m.icon, m.color, 40, 20)}
                <span class="apl__t"><b>${esc(m.title)}</b><small>${slot(m)}${m.ref ? ' · ' + esc(m.ref) : ''}</small>${review && review.defer.includes(m.id) ? `<small class="apl__note apl__note--defer">↷ ${T('ap.defer')}</small>` : ''}${review && review.notes[m.id] ? `<small class="apl__note">${esc(review.notes[m.id])}</small>` : ''}</span>
                <span class="tag apl__tag apl__tag--${m.reason}">${esc(reasonText(m))}</span></label></li>`).join('')}</ul>` : `<div class="empty">${Icons.i('sparkle', 40, 1.5)}<h3>${T('ap.empty')}</h3></div>`}
            ${P.unplaced.length ? `<div class="apl__warn">${Icons.i('clock', 18)}<span><b>${T('ap.unplaced')}</b><br>${P.unplaced.map((u) => esc(u.it.title) + ' (' + U.dur(u.dur) + ')').join(' · ')}</span></div>` : ''}
            ${P.more ? `<p class="muted small">${T('ap.more', { n: P.more })}</p>` : ''}
            <div class="card set apl__set">
              <div class="sec-hd"><h2>${T('ap.set')}</h2></div>
              ${setRow('from', T('ap.from'), `<input class="inp inp--time" type="time" data-k="from" value="${c.from}">`)}
              ${setRow('to', T('ap.to'), `<input class="inp inp--time" type="time" data-k="to" value="${c.to}">`)}
              <div class="set__r set__r--seg"><span>${T('ap.gap')}</span><div class="seg" role="radiogroup">${[0, 5, 10, 15].map((g) => `<button type="button" class="seg__b${+c.gap === g ? ' on' : ''}" data-gap="${g}" role="radio" aria-checked="${+c.gap === g}">${g} min</button>`).join('')}</div></div>
              <div class="set__r"><span>${T('ap.inbox')}</span><button type="button" class="switch${c.inbox ? ' on' : ''}" data-inbox role="switch" aria-checked="${!!c.inbox}" aria-label="${T('ap.inbox')}"><i></i></button></div>
            </div>`;
          ok.textContent = T('ap.apply', { n });
          ok.disabled = !n;
        };
        const refresh = (patch) => { Store.setSettings({ autopilot: Object.assign(cfg(), patch) }); P = compute(); sel = new Set(P.moves.map((m) => m.id).filter((id) => !(review && review.defer.includes(id)))); paint(); };
        const ask = async () => {
          if (busy || !P.moves.length) return;
          busy = true; paint();
          const body = { date, now: U.hm24(U.nowMin()), lang: I18n.lang, note: noteText, window: [P.cfg.from, P.cfg.to], free_after: P.freeAfter,
            moves: P.moves.map((m) => ({ id: m.id, title: m.title, reason: m.reason, from: m.from.start === null ? '' : U.hm24(m.from.start), to: U.hm24(m.to.start), dur: m.dur })),
            unplaced: P.unplaced.map((u) => u.it.title + ' (' + u.dur + ' min)') };
          try {
            const r = await CoachView.api('plan', { method: 'POST', body: JSON.stringify(body) }, 60000);
            if (r.status !== 200) UI.toast((r.json && r.json.error) || T('ap.coachErr'), { ms: 4500 });
            else {
              const afterMin = {}; Object.keys(r.json.after || {}).forEach((id) => { afterMin[id] = U.toMin(r.json.after[id]); });
              review = Object.assign({ summary: '', notes: {}, defer: [], after: {} }, r.json, { afterMin });
              P = compute(); sel = new Set(P.moves.map((m) => m.id).filter((id) => !review.defer.includes(id)));
            }
          } catch (e) { UI.toast(T('ap.coachErr'), { ms: 4500 }); }
          busy = false; paint();
        };
        body.addEventListener('input', (e) => { if (e.target.id === 'apl-note') noteText = e.target.value; });
        body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'apl-note') { e.preventDefault(); ask(); } });
        body.addEventListener('change', (e) => {
          const t = e.target;
          if (t.matches('input[type=checkbox]')) { t.checked ? sel.add(t.dataset.id) : sel.delete(t.dataset.id); paint(); }
          else if (t.dataset.k && /^\d{2}:\d{2}$/.test(t.value)) refresh({ [t.dataset.k]: t.value });
        });
        body.addEventListener('click', (e) => {
          if (e.target.closest('[data-ask]')) return ask();
          const g = e.target.closest('[data-gap]'), i = e.target.closest('[data-inbox]');
          if (g) refresh({ gap: +g.dataset.gap }); else if (i) refresh({ inbox: !cfg().inbox });
        });
        ok.onclick = () => {
          const chosen = P.moves.filter((m) => sel.has(m.id)); if (!chosen.length) return;
          close(); apply(chosen); UI.haptic(12);
          UI.toast(T(chosen.length > 1 ? 'ap.appliedN' : 'ap.applied1', { n: chosen.length }), { icon: 'check', action: () => undo(chosen) });
        };
        paint();
      }
    });
  }

  /* pastille dans la timeline / carte sur l'accueil */
  const count = (date) => { try { return plan(date).moves.length; } catch (e) { return 0; } };
  const card = (date) => {
    const n = count(date); if (!n) return '';
    return `<button type="button" class="coachcard apl__card" data-act="home-auto">${UI.bubble('sparkle', 'var(--primary)', 42, 21)}<span class="coachcard__t"><small>${T('ap.title')}</small><b>${T(n > 1 ? 'ap.sumN' : 'ap.sum1', { n })}</b></span>${Icons.i('right', 20)}</button>`;
  };

  window.Autopilot = { plan, apply, undo, open, count, card, freeMinutes, findSlot };
})();
