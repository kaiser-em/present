/* Present — Timeline (time blocker façon Structured) */
(function () {
  const esc = U.esc;
  const PX_H = 56;                 // hauteur d'une heure
  const pillH = (dur) => (dur ? U.clamp(Math.round((dur / 60) * PX_H), 56, 380) : 56);
  const end = (it) => (it.start ?? 0) + (it.dur || 0);

  function dots(d) {
    const its = Store.itemsOn(d);
    const sorted = [...its.filter((i) => i.kind === 'task'), ...its.filter((i) => i.kind === 'habit')];
    const seen = new Set(), pick = [];
    sorted.forEach((i) => { if (pick.length < 4 && !seen.has(i.color)) { seen.add(i.color); pick.push(i); } });
    return pick.map((i) => `<span class="wk__dot" style="--c:${i.color}">${Icons.i(i.icon, 8, 3)}</span>`).join('');
  }

  function row(it, d, idx, nowMin, isToday, conflict) {
    const past = d < U.today() || (isToday && it.dur && end(it) <= nowMin) || (isToday && !it.dur && it.start < nowMin);
    const future = isToday && it.dur && it.start > nowMin;
    const h = pillH(it.dur);
    const inProg = isToday && it.dur && nowMin >= it.start && nowMin < end(it);
    const prog = inProg ? Math.round(((nowMin - it.start) / it.dur) * 100) : (past || it.done ? 100 : 0);
    const rem = inProg ? `<span class="tl__rem">${T('tl.remaining', { d: U.dur(end(it) - nowMin) })}</span>` : '';
    const mv = it.kind === 'habit' && Store.meas(it.raw) ? ` · ${Store.fmtVal(it.raw, it.val || 0)}/${Store.fmtVal(it.raw, it.raw.target)}` : '';
    const range = inProg ? rem : (it.dur ? `${U.hm(it.start)} - ${U.hm(end(it) % 1440)} (${U.dur(it.dur)})` : U.hm(it.start)) + mv;
    const subs = it.kind === 'task' && it.raw.subtasks.length ? `<span class="tl__tag">${Icons.i('check', 12, 3)} ${Store.subDone(d, it.id).length}/${it.raw.subtasks.length}</span>` : '';
    const notes = it.kind === 'task' && it.raw.notes ? `<span class="tl__tag">${Icons.i('file', 12)}</span>` : '';
    const small = h <= 60;
    const timing = isToday && window.Timer && Timer.is(it.kind, it.id, d);
    const go = isToday && window.Timer && (timing || Timer.can(it)) ? `<button type="button" class="tl__go${timing ? ' on' : ''}${timing && !Timer.st.running ? ' paused' : ''}" data-act="tl-timer">${Icons.i(timing && Timer.st.running ? 'pause' : 'play', 12)} ${timing ? `<span class="tm-live">${Timer.fmt()}</span>` : T('tm.start')}</button>` : '';
    // Future tasks get is-future class for muted styling
    const futureClass = future ? ' is-future' : '';
    // For progress bar: use gradient fill for in-progress, solid for past/done, empty for future
    const fillStyle = inProg ? `background: linear-gradient(to bottom, var(--c) 0%, color-mix(in srgb, var(--c) 55%, transparent) ${prog}%, transparent ${prog}%);` : '';
    return `<div class="tl__row${it.done ? ' is-done' : ''}${inProg ? ' is-now' : ''}${past && !inProg ? ' is-past' : ''}${futureClass}${inProg && prog < 14 ? ' nt0' : ''}${inProg && prog > 86 ? ' nt1' : ''}${timing ? ' is-timing' : ''}${small ? ' small' : ''}" style="--c:${it.color};--h:${h}px;--p:${prog}%" data-kind="${it.kind}" data-id="${it.id}" data-i="${idx}" data-dur="${it.dur || 0}" data-t0="${it.start}" data-t1="${it.start + (it.dur || 30)}">
      <div class="tl__time"><span class="tl__t0">${U.hmc(it.start)}</span>${it.dur && h >= 110 ? `<span class="tl__t1">${U.hmc(end(it) % 1440)}</span>` : ''}${inProg ? `<span class="tl__tnow">${U.hmc(nowMin)}</span>` : ''}</div>
      <div class="tl__rail"><div class="tl__pill${it.dur ? '' : ' tl__pill--dot'}" style="${fillStyle}">${it.dur ? '<i class="tl__fill"></i>' : ''}${Icons.i(it.icon, 20, 2)}</div></div>
      <div class="tl__body" data-act="tl-open" role="button" tabindex="0">
        <div class="tl__meta">${range}${it.repeat ? ' ' + Icons.i('repeat', 13) : ''}</div>
        <div class="tl__title${small ? ' tl__title--sm' : ''}">${esc(it.title)}</div>
        ${subs || notes || conflict ? `<div class="tl__tags">${subs}${notes}${conflict ? `<span class="tl__tag tl__tag--warn">${Icons.i('clock', 12)} ${T('tl.conflict')}</span>` : ''}</div>` : ''}
        ${go}
      </div>
      <button type="button" class="tl__chk${it.done ? ' on' : ''}" data-act="tl-toggle" role="checkbox" aria-checked="${it.done}" aria-label="${esc(it.title)}">${it.done ? Icons.i('check', 16, 3.4) : ''}</button>
    </div>`;
  }

  function gap(prev, next, d, nowMin, isToday) {
    const from = prev ? end(prev) : 0, to = next ? next.start : 24 * 60, g = to - from;
    if (prev && next && g <= 0) return `<div class="tl__gap tl__gap--tight" style="--c1:${prev.color};--c2:${next.color}"><div class="tl__rail"><i class="tl__conn"></i></div></div>`;
    if (g < 5) return '';
    const past = d < U.today() || (isToday && to <= nowMin);
    const inGap = isToday && nowMin >= from && nowMin < to;
    const hgt = U.clamp(Math.round(34 + g * 0.3), 40, 120);
    const txt = past && g >= 20 ? `<span class="tl__gap-t">${Icons.i('hourglass', 15)} ${T('tl.past')}</span>`
      : !past && g >= 20 ? `<button type="button" class="tl__gap-t tl__gap-add" data-act="tl-addgap" data-start="${Math.max(from, inGap ? Math.ceil(nowMin / 5) * 5 : from)}" data-dur="${Math.min(g, 60)}">${T('tl.free', { d: U.dur(g) })} ${Icons.i('plus', 14, 2.5)}</button>` : '';
    const now = inGap ? `<div class="tl__now" style="top:${U.pct(nowMin - from, g)}%"><span>${U.hmc(nowMin)}</span><i></i></div>` : '';
    const dashed = g > 15;
    return `<div class="tl__gap${dashed ? ' is-dashed' : ''}" data-t0="${from}" data-t1="${to}" style="--h:${hgt}px;--c1:${prev ? prev.color : 'var(--line)'};--c2:${next ? next.color : 'var(--line)'}">
      <div class="tl__rail">${prev || next ? '<i class="tl__conn"></i>' : ''}</div><div class="tl__gap-body">${txt}</div>${now}</div>`;
  }

  /* -------- Glisser-déposer : correspondance pixel ↔ minute --------
     Chaque ligne / trou porte data-t0 / data-t1 (minutes). On interpole à l'intérieur du segment sous le doigt ;
     au-delà des extrémités on prolonge à l'échelle de base (PX_H pixels par heure). */
  const SNAP = 5, EDGE = 22;
  const segments = (list) => [...list.querySelectorAll('.tl__row[data-t0], .tl__gap[data-t0]')]
    .map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, h: r.height, t0: +el.dataset.t0, t1: +el.dataset.t1 }; })
    .filter((x) => x.h > 0 && x.t1 > x.t0);
  const timeAt = (segs, y) => {
    if (!segs.length) return null;
    for (const x of segs) if (y >= x.top && y <= x.top + x.h) return x.t0 + ((y - x.top) / x.h) * (x.t1 - x.t0);
    const first = segs[0], last = segs[segs.length - 1], ppm = PX_H / 60;
    if (y < first.top) return first.t0 - (first.top - y) / ppm;
    if (y > last.top + last.h) return last.t1 + (y - (last.top + last.h)) / ppm;
    let best = segs[0], bd = Infinity;                       // marge entre deux segments : le plus proche
    segs.forEach((x) => { const d = Math.min(Math.abs(y - x.top), Math.abs(y - (x.top + x.h))); if (d < bd) { bd = d; best = x; } });
    return y < best.top ? best.t0 : best.t1;
  };
  const yAt = (segs, t) => {
    if (!segs.length) return null;
    for (const x of segs) if (t >= x.t0 && t <= x.t1) return x.top + ((t - x.t0) / (x.t1 - x.t0)) * x.h;
    const first = segs[0], last = segs[segs.length - 1], ppm = PX_H / 60;
    return t < first.t0 ? first.top - (first.t0 - t) * ppm : last.top + last.h + (t - last.t1) * ppm;
  };

  const Timeline = {
    fab: 'task',
    acts: {
      'tl-day': (el) => App.setDate(el.dataset.d),
      'tl-inbox': () => Forms.inbox(App.date),
      'tl-auto': () => Autopilot.open(App.date),
      'tl-pick': () => Forms.datePicker(App.date, (d) => App.setDate(d)),
      'tl-today': () => App.setDate(U.today()),
      'tl-open': (el) => { const r = el.closest('[data-id]'); Timeline.open(r.dataset.kind, r.dataset.id); },
      'tl-toggle': (el) => { const r = el.closest('[data-id]'); UI.haptic(); App.toggleItem({ kind: r.dataset.kind, id: r.dataset.id, date: App.date }); },
      'tl-addgap': (el) => Forms.task({ date: App.date, start: +el.dataset.start, dur: +el.dataset.dur }),
      'tl-add-empty': () => Forms.task({ date: App.date }),
      'tl-timer': (el) => { const r = el.closest('[data-id]'); Timer.begin(r.dataset.kind, r.dataset.id, App.date); },
      'tl-prevw': () => App.setDate(U.add(App.date, -7)),
      'tl-nextw': () => App.setDate(U.add(App.date, 7)),
      'tl-sub': (el) => { Store.toggleSub(App.date, el.dataset.tid, el.dataset.sid); }
    },

    open(kind, id) {
      if (kind === 'habit') return Forms.entry(id, App.date);
      Timeline.detail(id, App.date);
    },

    // Fiche de détail d'une tâche (notes, sous-tâches cochables)
    detail(id, d) {
      const t = Store.task(id); if (!t) return;
      const it = { kind: 'task', id, date: d, title: t.title, done: Store.isTaskDone(id, d) };
      const body = () => {
        const sd = Store.subDone(d, id);
        return `<div class="det"><div class="det__hd">${UI.bubble(t.icon, t.color, 52, 26)}<div><b>${esc(t.title)}</b><div class="muted">${U.longDate(d)}${t.start !== null ? ' · ' + U.hm(t.start) + (t.dur ? ' – ' + U.hm((t.start + t.dur) % 1440) + ' (' + U.dur(t.dur) + ')' : '') : ''}</div></div></div>
          ${t.notes ? `<p class="det__n">${esc(t.notes)}</p>` : ''}
          ${d === U.today() && Timer.can({ kind: 'task', done: Store.isTaskDone(id, d), dur: t.dur }) ? `<button type="button" class="btn btn--soft btn--full" data-do="timer" style="margin-bottom:12px">${Icons.i(Timer.is('task', id, d) ? 'pause' : 'play', 18)} ${T(Timer.is('task', id, d) ? 'tm.pause' : 'tm.start')}</button>` : ''}
          ${t.subtasks.length ? `<div class="stack">${t.subtasks.map((s) => `<button type="button" class="subrow${sd.includes(s.id) ? ' on' : ''}" data-sid="${s.id}"><span class="chk${sd.includes(s.id) ? ' on' : ''}">${Icons.i('check', 14, 3.4)}</span><span>${esc(s.t)}</span></button>`).join('')}</div>` : ''}
        </div>`;
      };
      UI.sheet({
        title: '', cls: 'sheet--dialog', body: body(),
        foot: `<button class="btn btn--soft btn--full" data-do="edit" type="button">${Icons.i('edit', 18)} ${T('btn.edit')}</button><button class="btn btn--primary btn--full" data-do="done" type="button">${Icons.i('check', 18, 3)} ${T(it.done ? 'act.uncomplete' : 'act.complete')}</button>`,
        onMount(el, close) {
          el.addEventListener('click', (e) => {
            const s = e.target.closest('.subrow'), b = e.target.closest('[data-do]');
            if (s) { Store.toggleSub(d, id, s.dataset.sid); el.querySelector('.sheet__bd').innerHTML = body(); }
            else if (b && b.dataset.do === 'timer') { close(); Timer.begin('task', id, d); }
            else if (b && b.dataset.do === 'done') { App.toggleItem(it); close(); }
            else if (b) { close(); setTimeout(() => Forms.task({ id, date: d }), 260); }
          });
        }
      });
    },

    render() {
      const d = App.date, today = U.today(), isToday = d === today, nowMin = U.nowMin();
      const [y, m] = [U.parse(d).getFullYear(), U.parse(d).getMonth()];
      const monthName = U.cap(U.fmt(d, { month: 'long' }));
      const all = Store.itemsOn(d), untimed = all.filter((i) => i.start === null), items = all.filter((i) => i.start !== null);
      const inbox = Store.inbox().length;
      const week = U.week(d);

      let list = '';
      if (!items.length && !untimed.length) {
        list = `<div class="empty">${Icons.i('calendar', 44, 1.4)}<h3>${T('tl.empty')}</h3><p>${T('tl.emptySub')}</p><button class="btn btn--primary" data-act="tl-add-empty" type="button">${Icons.i('plus', 18, 2.5)} ${T('task.new')}</button></div>`;
      } else {
        const before = items.length && isToday && nowMin < items[0].start;
        const nowTop = `<div class="tl__now tl__now--top"><span>${U.hmc(nowMin)}</span><i></i></div>`;
        let html = untimed.length ? `<div class="tl__untimed"><div class="tl__lbl">${T('tl.noTime')}</div>${untimed.map((u) => `<div class="tl__un${u.done ? ' is-done' : ''}" style="--c:${u.color}" data-kind="${u.kind}" data-id="${u.id}">${UI.bubble(u.icon, u.color, 34, 17)}<button type="button" class="tl__un-t" data-act="tl-open">${esc(u.title)}</button><button type="button" class="tl__chk${u.done ? ' on' : ''}" data-act="tl-toggle" role="checkbox" aria-checked="${u.done}" aria-label="${esc(u.title)}">${u.done ? Icons.i('check', 16, 3.4) : ''}</button></div>`).join('')}</div>` : '';
        if (before) html += nowTop;
        items.forEach((it, i) => {
          const prev = items[i - 1];
          if (prev) html += gap(prev, it, d, nowMin, isToday);
          const conflict = prev && it.dur && prev.dur && it.start < end(prev);
          html += row(it, d, i, nowMin, isToday, conflict);
        });
        const last = items[items.length - 1];
        if (last && end(last) < 23 * 60) html += gap(last, null, d, nowMin, isToday);
        list = `<div class="tl__list" id="tl-list">${html}</div>`;
      }

      return `
      <div class="tl__top"><header class="tl__hd">
        <h1 class="tl__month">${esc(monthName)} <span>${y}</span></h1>
        <div class="tl__hd-r">
          ${!isToday ? `<button type="button" class="pill-btn" data-act="tl-today">${T('btn.today')}</button>` : ''}
          ${d >= today ? `<button type="button" class="icon-btn icon-btn--lg" data-act="tl-auto" aria-label="${T('ap.title')}">${Icons.i('sparkle', 22)}${Autopilot.count(d) ? `<b class="badge">${Autopilot.count(d)}</b>` : ''}</button>` : ''}
          <button type="button" class="icon-btn icon-btn--lg" data-act="tl-inbox" aria-label="${T('tl.inbox')}">${Icons.i('inbox', 22)}${inbox ? `<b class="badge">${inbox}</b>` : ''}</button>
          <button type="button" class="icon-btn icon-btn--lg" data-act="tl-pick" aria-label="${T('tl.pickDate')}">${Icons.i('calendar', 22)}</button>
        </div>
      </header>
      <div class="wk" id="wk">${week.map((w) => `<button type="button" class="wk__d${w === d ? ' sel' : ''}${w === today ? ' today' : ''}" data-act="tl-day" data-d="${w}" aria-label="${esc(U.longDate(w))}" ${w === d ? 'aria-current="date"' : ''}>
          <span class="wk__w">${U.wdShort(w)}</span><span class="wk__n">${U.parse(w).getDate()}</span><span class="wk__dots">${dots(w)}</span></button>`).join('')}</div></div>
      <div class="tl" id="tl">${list}</div>`;
    },

    mount(root) {
      const tl = root.querySelector('#tl'); if (!tl) return;

      // défilement vers "maintenant" (ou le premier élément) à l'ouverture d'un jour
      if (App._tlScroll) {
        App._tlScroll = false;
        const target = tl.querySelector('.tl__now') || tl.querySelector('.tl__row.is-now') || tl.querySelector('.tl__row:not(.is-done)') || tl.querySelector('.tl__row');
        if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
      }

      const list = tl.querySelector('#tl-list'), sc = document.getElementById('view');
      const itemOf = (row) => Store.itemsOn(App.date).find((x) => x.id === row.dataset.id && x.kind === row.dataset.kind);
      let press = null, drag = null, blockClick = false;

      /* Appui long (350 ms) = « soulever » le bloc : on le glisse verticalement pour changer son heure.
         Relâché sans bouger → menu d'actions rapides (comportement d'avant). */
      const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
      tl.addEventListener('pointerdown', (e) => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || drag) return;
        const row = e.target.closest('.tl__row');
        if (!row || e.target.closest('.tl__chk, .tl__go')) return;
        cancelPress();
        press = { row, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, timer: setTimeout(() => lift(), 350) };
      });
      tl.addEventListener('pointermove', (e) => {
        if (!press) return;
        press.cx = e.clientX; press.cy = e.clientY;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress();     // c'est un défilement
      });
      tl.addEventListener('pointerup', cancelPress);
      tl.addEventListener('pointercancel', cancelPress);
      tl.addEventListener('click', (e) => { if (blockClick) { e.stopPropagation(); e.preventDefault(); } }, true);
      tl.addEventListener('contextmenu', (e) => { if (e.target.closest('.tl__row')) e.preventDefault(); });

      const update = () => {
        const d = drag; if (!d) return;
        if (!list.isConnected) return end(false);
        const top = d.y - d.grab;
        d.ghost.style.transform = `translate3d(0, ${top - d.top0}px, 0) scale(1.02)`;
        const segs = segments(list), t = timeAt(segs, top);
        if (t === null) return;
        const dur = d.it.dur || 0, max = Math.max(0, 1440 - Math.max(SNAP, Math.min(dur, 1435)));
        d.newStart = U.clamp(Math.round(t / SNAP) * SNAP, 0, max);
        d.label.textContent = U.hm(d.newStart) + (dur ? ' – ' + U.hm((d.newStart + dur) % 1440) : '');
        d.label.classList.toggle('same', d.newStart === d.oldStart);
        const y = yAt(segs, d.newStart);
        if (y !== null) d.line.style.top = (y - list.getBoundingClientRect().top) + 'px';
      };
      const autoscroll = () => {
        const d = drag; if (!d) return;
        const hdr = tl.parentElement.querySelector('.tl__top'), r = sc.getBoundingClientRect();
        const topEdge = hdr ? hdr.getBoundingClientRect().bottom : r.top, zone = 90;
        let v = 0;
        if (d.y < topEdge + zone) v = -Math.ceil((topEdge + zone - d.y) / 5); else if (d.y > r.bottom - zone) v = Math.ceil((d.y - (r.bottom - zone)) / 5);
        v = U.clamp(v, -EDGE, EDGE);
        if (v) { sc.scrollTop += v; update(); }
        d.raf = requestAnimationFrame(autoscroll);
      };
      const onMove = (e) => { if (!drag) return; drag.y = e.clientY; if (Math.abs(e.clientY - drag.y0) > 6) drag.moved = true; update(); };
      const onUp = () => end(true);
      const onCancel = () => end(false);
      const onKey = (e) => { if (e.key === 'Escape') end(false); };

      function lift() {
        const p = press; press = null;
        if (!p || !p.row.isConnected) return;
        const it = itemOf(p.row); if (!it) return;
        const rect = p.row.getBoundingClientRect();
        const ghost = p.row.cloneNode(true);
        ghost.classList.add('tl__ghost'); ghost.removeAttribute('data-act');
        ghost.style.cssText += `;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;`;
        const label = document.createElement('div'); label.className = 'tl__ghost-t'; ghost.appendChild(label);
        const line = document.createElement('div'); line.className = 'tl__drop'; line.innerHTML = '<i></i>'; list.appendChild(line);
        document.body.appendChild(ghost);
        p.row.classList.add('is-lifted'); document.body.classList.add('is-dragging-tl');
        sc.style.scrollBehavior = 'auto'; App._touching = true; Timeline._dragging = true; blockClick = true;
        drag = { it, row: p.row, ghost, label, line, top0: rect.top, grab: p.cy - rect.top, y: p.cy, y0: p.cy, moved: false, oldStart: it.start, newStart: it.start, raf: 0 };
        UI.haptic(18);
        window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel); window.addEventListener('keydown', onKey);
        update(); drag.raf = requestAnimationFrame(autoscroll);
      }
      function end(commit) {
        const d = drag; if (!d) return; drag = null;
        cancelAnimationFrame(d.raf);
        window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel); window.removeEventListener('keydown', onKey);
        d.ghost.remove(); d.line.remove(); d.row.classList.remove('is-lifted');
        document.body.classList.remove('is-dragging-tl'); sc.style.scrollBehavior = '';
        App._touching = false; Timeline._dragging = false; Timeline._lastDrag = Date.now();
        setTimeout(() => { blockClick = false; }, 350);
        if (!commit) return;
        if (!d.moved) return Forms.taskActions(d.it);                       // simple appui long : menu rapide
        if (d.newStart === d.oldStart) return;
        const { kind, id } = d.it;
        Store.moveItem(kind, id, d.newStart); UI.haptic(10);
        UI.toast(T(d.it.repeat ? 'tl.movedSeries' : 'tl.movedTo', { t: U.hm(d.newStart) }), { icon: 'check', action: () => Store.moveItem(kind, id, d.oldStart) });
      }

      // balayage horizontal → jour précédent / suivant (ignoré pendant / juste après un glisser-déposer)
      const swipe = (el) => {
        let x0 = 0, y0 = 0, ts = 0;
        el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; ts = Date.now(); }, { passive: true });
        el.addEventListener('touchend', (e) => {
          if (Timeline._dragging || Date.now() - (Timeline._lastDrag || 0) < 500) return;
          const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
          if (Math.abs(dx) > 70 && Math.abs(dy) < 45 && Date.now() - ts < 900) App.setDate(U.add(App.date, dx < 0 ? 1 : -1));
        }, { passive: true });
      };
      swipe(tl); swipe(root.querySelector('#wk'));
    }
  };
  // Pendant un glisser-déposer, on bloque le défilement natif (écouteur unique, non passif)
  document.addEventListener('touchmove', (e) => { if (Timeline._dragging && e.cancelable) e.preventDefault(); }, { passive: false });
  window.TimelineView = Timeline;
})();
