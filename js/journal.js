/* Present — journal : page dédiée (liste, recherche, écriture pour n'importe quel jour, suppression, export)
   + brouillon pré-rempli à partir des données du jour (habitudes, tâches, temps suivi). Une entrée par jour, stockée dans settings.journal. */
(function () {
  const esc = U.esc;
  I18n.add('fr', {
    'nav.journal': 'Journal', 'jr.page': 'Mes journaux', 'jr.write': 'Écrire aujourd’hui', 'jr.edit': 'Modifier celui d’aujourd’hui', 'jr.new': 'Nouvelle entrée', 'jr.search': 'Rechercher dans mes journaux…',
    'jr.entries': 'entrées', 'jr.thisMonth': 'ce mois-ci', 'jr.streak': 'jours d’affilée', 'jr.words': '{n} mots', 'jr.none': 'Aucun journal pour l’instant', 'jr.noneSub': 'Écris ta première entrée : quelques lignes suffisent.',
    'jr.noMatch': 'Aucun résultat.', 'jr.delete': 'Supprimer', 'jr.deleteQ': 'Supprimer ce journal ?', 'jr.deleteSub': 'Le texte de ce jour sera effacé.', 'jr.deleted': 'Journal supprimé', 'jr.export': 'Exporter en Markdown', 'jr.exported': 'Journaux exportés',
    'jr.unsaved': 'Modifications non enregistrées', 'jr.unsavedSub': 'Enregistrer avant de quitter ?', 'jr.discard': 'Ne pas enregistrer', 'jr.date': 'Date', 'jr.placeholder': 'Écris librement…', 'jr.empty': '(vide)', 'jr.prefillAsk': 'Ajouter le résumé du jour sous ton texte', 'jr.dirty': 'Non enregistré', 'jr.open': 'Ouvrir', 'jr.share': 'Partager avec le coach', 'jr.shareSub': 'Le coach lit tes entrées des 14 derniers jours (envoyées à ton fournisseur d’IA).'
  });
  I18n.add('en', {
    'nav.journal': 'Journal', 'jr.page': 'My journals', 'jr.write': 'Write today', 'jr.edit': 'Edit today’s entry', 'jr.new': 'New entry', 'jr.search': 'Search my journals…',
    'jr.entries': 'entries', 'jr.thisMonth': 'this month', 'jr.streak': 'days in a row', 'jr.words': '{n} words', 'jr.none': 'No journal yet', 'jr.noneSub': 'Write your first entry: a few lines is enough.',
    'jr.noMatch': 'No results.', 'jr.delete': 'Delete', 'jr.deleteQ': 'Delete this journal entry?', 'jr.deleteSub': 'This day’s text will be erased.', 'jr.deleted': 'Entry deleted', 'jr.export': 'Export as Markdown', 'jr.exported': 'Journals exported',
    'jr.unsaved': 'Unsaved changes', 'jr.unsavedSub': 'Save before leaving?', 'jr.discard': 'Discard', 'jr.date': 'Date', 'jr.placeholder': 'Write freely…', 'jr.empty': '(empty)', 'jr.prefillAsk': 'Add today’s summary below your text', 'jr.dirty': 'Unsaved', 'jr.open': 'Open', 'jr.share': 'Share with the coach', 'jr.shareSub': 'The coach reads your entries from the last 14 days (sent to your AI provider).'
  });
  const all = () => Store.settings.journal || {};
  const words = (s) => (String(s).trim().match(/\S+/g) || []).length;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const drafts = {};                                  // texte en cours d'édition (survit aux rafraîchissements de l'écran)
  const clean = (d, text) => { const t = String(text || '').trim(); return t && t !== Journal.draft(d).trim() ? t : ''; };   // un brouillon intact n'est pas un journal écrit

  const Journal = {
    q: '', cur: null,
    get: (d) => all()[d] || '',
    set(d, text) {
      const j = { ...all() }, t = clean(d, text);
      if (t) j[d] = t; else delete j[d];
      Store.setSettings({ journal: j }); delete drafts[d];
    },
    streak() {
      const j = all(); let d = j[U.today()] ? U.today() : U.add(U.today(), -1), n = 0;
      while (j[d]) { n++; d = U.add(d, -1); }
      return n;
    },
    draft(d) {
      const hs = Store.habitsOn(d), done = hs.filter((h) => Store.streakOk(h, d)), miss = hs.filter((h) => !Store.streakOk(h, d));
      const tasks = Store.itemsOn(d).filter((i) => i.kind === 'task'), td = tasks.filter((i) => i.done);
      const tracked = Stats.time(d, d).tracked, L = [];
      if (hs.length) {
        L.push(T('jr.habits', { d: done.length, t: hs.length }));
        if (done.length) L.push('✓ ' + T('jr.did', { l: done.map((h) => h.name).join(', ') }));
        if (miss.length) L.push('↻ ' + T('jr.missed', { l: miss.map((h) => h.name).join(', ') }));
      }
      if (tasks.length) L.push(T('jr.tasks', { d: td.length, t: tasks.length }));
      if (tracked > 0) L.push(T('jr.time', { t: U.dur(Math.round(tracked)) }));
      return L.join('\n') + (L.length ? '\n\n' : '') + [T('jr.well'), T('jr.learned'), T('jr.tomorrow')].join('\n\n') + '\n';
    },
    card(d) {
      const has = !!Journal.get(d).trim();
      return `<button type="button" class="coachcard" data-act="jr-open">${UI.bubble('pen', 'var(--primary)', 42, 21)}<span class="coachcard__t"><small>${T('jr.title')}</small><b>${T(has ? 'jr.done' : 'jr.card')}</b></span>${Icons.i('right', 20)}</button>`;
    },
    open(d) { App.go('journal', d && ISO.test(d) ? d : U.today()); },

    toMarkdown() {
      const j = all();
      return '# ' + T('jr.page') + '\n\n' + Object.keys(j).sort().reverse().map((d) => `## ${U.longDate(d)} (${d})\n\n${j[d].trim()}\n`).join('\n');
    },
    download() {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Journal.toMarkdown()], { type: 'text/markdown' })); a.download = `present-journal-${U.today()}.md`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      UI.toast(T('jr.exported'), { icon: 'check' });
    },

    /* ----- vue (liste ou éditeur selon #/journal[/date]) ----- */
    list() {
      const j = all(), q = Journal.q.trim().toLowerCase();
      const keys = Object.keys(j).filter((d) => j[d].trim()).sort().reverse();
      const shown = q ? keys.filter((d) => (j[d] + ' ' + U.longDate(d)).toLowerCase().includes(q)) : keys;
      const month = U.today().slice(0, 7), nm = keys.filter((d) => d.startsWith(month)).length, st = Journal.streak(), td = !!j[U.today()];
      let html = '', cur = '';
      shown.forEach((d) => {
        const m = d.slice(0, 7);
        if (m !== cur) { cur = m; html += `<div class="jl__m">${esc(U.cap(U.monthTitle(+m.slice(0, 4), +m.slice(5, 7) - 1)))}</div>`; }
        const txt = j[d].trim().replace(/\n{2,}/g, '\n'), prev = txt.split('\n').slice(0, 3).join(' · ');
        html += `<button type="button" class="jl__i" data-act="jr-edit" data-d="${d}"><span class="jl__d"><b>${U.parse(d).getDate()}</b><small>${esc(U.wdShort(d))}</small></span><span class="jl__t"><span class="jl__p">${esc(prev.slice(0, 160))}</span><small class="muted">${T('jr.words', { n: words(txt) })}</small></span>${Icons.i('right', 18)}</button>`;
      });
      return `<header class="appbar"><button type="button" class="icon-btn" data-act="jr-back" aria-label="${T('btn.back')}">${Icons.i('back', 22)}</button><div class="brand"><span>${T('jr.page')}</span></div>
        <div class="appbar__r">${keys.length ? `<button type="button" class="icon-btn" data-act="jr-export" aria-label="${T('jr.export')}">${Icons.i('download', 21)}</button>` : ''}<button type="button" class="icon-btn" data-act="jr-new" aria-label="${T('jr.new')}">${Icons.i('plus', 22)}</button></div></header>
        <div class="page">
          <button type="button" class="btn btn--primary btn--full btn--lg" data-act="jr-today">${Icons.i('pen', 18)} ${T(td ? 'jr.edit' : 'jr.write')}</button>
          <div class="toggle-row card"><div><div class="tr__t">${T('jr.share')}</div><div class="muted tr__s">${T('jr.shareSub')}</div></div><button type="button" class="switch${Store.settings.journalShare !== false ? ' on' : ''}" data-act="jr-share" role="switch" aria-checked="${Store.settings.journalShare !== false}" aria-label="${esc(T('jr.share'))}"><i></i></button></div>
          ${keys.length ? `<div class="jl__kpi card"><div><b>${keys.length}</b><span>${T('jr.entries')}</span></div><div><b>${nm}</b><span>${T('jr.thisMonth')}</span></div><div><b>${st}</b><span>${T('jr.streak')}</span></div></div>
          <input class="inp" id="jl-q" type="search" placeholder="${esc(T('jr.search'))}" value="${esc(Journal.q)}" autocomplete="off">` : ''}
          ${keys.length ? (shown.length ? `<div class="jl">${html}</div>` : `<p class="muted center">${T('jr.noMatch')}</p>`) : `<div class="empty">${UI.bubble('pen', 'var(--primary)', 64, 30)}<h3>${T('jr.none')}</h3><p>${T('jr.noneSub')}</p></div>`}
        </div>`;
    },
    editor(d) {
      const stored = Journal.get(d), text = drafts[d] !== undefined ? drafts[d] : (stored || Journal.draft(d));
      Journal.cur = d;
      return `<header class="appbar"><button type="button" class="icon-btn" data-act="jr-back" aria-label="${T('btn.back')}">${Icons.i('back', 22)}</button><div class="brand"><span>${esc(U.longDate(d))}</span></div>
        <div class="appbar__r">${stored ? `<button type="button" class="icon-btn" data-act="jr-del" aria-label="${T('jr.delete')}">${Icons.i('trash', 20)}</button>` : ''}</div></header>
        <div class="page jr">
          <div class="row"><button type="button" class="icon-btn" data-act="jr-prev" aria-label="←">${Icons.i('left', 20)}</button><input class="inp" type="date" id="jr-date" value="${d}" max="${U.today()}" aria-label="${T('jr.date')}"><button type="button" class="icon-btn" data-act="jr-next" aria-label="→" ${d >= U.today() ? 'disabled' : ''}>${Icons.i('right', 20)}</button></div>
          <textarea class="inp jr__ta" id="jr-ta" rows="14" maxlength="8000" placeholder="${esc(T('jr.placeholder'))}">${esc(text)}</textarea>
          <div class="row jr__meta"><small class="muted" id="jr-wc">${T('jr.words', { n: words(text) })}</small><small class="jr__dirty" id="jr-dirty" hidden>${T('jr.dirty')}</small></div>
          <div class="row"><button class="btn btn--soft btn--full" id="jr-fill" type="button">${T('jr.fill')}</button><button class="btn btn--primary btn--full" id="jr-ok" type="button">${T('jr.save')}</button></div>
        </div>`;
    },
    render(param) { return param && ISO.test(param) ? Journal.editor(param) : (Journal.cur = null, Journal.list()); },
    isDirty(d) { return drafts[d] !== undefined && drafts[d].trim() !== (Journal.get(d) || Journal.draft(d)).trim(); },
    mount(root) {
      const q = root.querySelector('#jl-q');
      if (q) q.addEventListener('input', () => {
        Journal.q = q.value; const pos = q.selectionStart;
        const view = document.getElementById('view'); view.innerHTML = Journal.list(); const n = view.querySelector('#jl-q'); n && (n.focus(), n.setSelectionRange(pos, pos)); Journal.mount(view);
      });
      const ta = root.querySelector('#jr-ta'); if (!ta) return;
      const d = Journal.cur, wc = root.querySelector('#jr-wc'), dirty = root.querySelector('#jr-dirty');
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(260, ta.scrollHeight + 4) + 'px'; };
      const upd = () => { drafts[d] = ta.value; wc.textContent = T('jr.words', { n: words(ta.value) }); dirty.hidden = !Journal.isDirty(d); grow(); };
      ta.addEventListener('input', upd); grow(); dirty.hidden = !Journal.isDirty(d);
      root.querySelector('#jr-date').onchange = (e) => { const v = e.target.value; if (ISO.test(v) && v <= U.today()) Journal.go(v); else e.target.value = d; };
      root.querySelector('#jr-fill').onclick = () => {
        const cur = ta.value.trim(), dr = Journal.draft(d);
        ta.value = !cur || cur === Journal.draft(d).trim() ? dr : cur + '\n\n' + dr; upd(); ta.focus();
      };
      root.querySelector('#jr-ok').onclick = () => { Journal.set(d, ta.value); UI.toast(T('jr.saved'), { icon: 'check' }); App.go('journal'); };
    },
    async guard(d) {                                       // quitter l'éditeur avec du texte non enregistré
      if (!d || !Journal.isDirty(d)) return true;
      const c = await UI.choose({ title: T('jr.unsaved'), text: T('jr.unsavedSub'), options: [{ label: T('jr.save'), value: 'save', primary: true }, { label: T('jr.discard'), value: 'drop', danger: true }, { label: T('btn.cancel'), value: null }] });
      if (c === 'save') { Journal.set(d, drafts[d]); UI.toast(T('jr.saved'), { icon: 'check' }); return true; }
      if (c === 'drop') { delete drafts[d]; return true; }
      return false;
    },
    async go(d) { const cur = Journal.cur; if (cur && cur !== d && !(await Journal.guard(cur))) return; App.go('journal', d || ''); },
    acts: {
      'jr-open': () => Journal.open(U.today()),
      'jr-back': async () => { if (await Journal.guard(Journal.cur)) { if (Journal.cur) App.go('journal'); else App.back(); } },
      'jr-today': () => Journal.go(U.today()),
      'jr-edit': (el) => Journal.go(el.dataset.d),
      'jr-new': async () => {
        UI.sheet({ title: T('jr.new'), cls: 'sheet--dialog', body: `<label class="fld"><span>${T('jr.date')}</span><input class="inp" type="date" id="jn-d" value="${U.today()}" max="${U.today()}"></label><button class="btn btn--primary btn--full" id="jn-ok" type="button">${T('jr.open')}</button>`,
          onMount(el, close) { el.querySelector('#jn-ok').onclick = () => { const v = el.querySelector('#jn-d').value; if (ISO.test(v) && v <= U.today()) { close(); setTimeout(() => Journal.go(v), 240); } }; } });
      },
      'jr-export': () => Journal.download(),
      'jr-share': () => Store.setSettings({ journalShare: Store.settings.journalShare === false }),
      'jr-prev': () => Journal.go(U.add(Journal.cur, -1)),
      'jr-next': () => { if (Journal.cur < U.today()) Journal.go(U.add(Journal.cur, 1)); },
      'jr-del': async () => { const d = Journal.cur; if (await UI.confirm({ title: T('jr.deleteQ'), text: T('jr.deleteSub'), ok: T('jr.delete'), danger: true })) { Journal.set(d, ''); delete drafts[d]; UI.toast(T('jr.deleted'), { icon: 'check' }); App.go('journal'); } }
    }
  };
  window.Journal = Journal; window.JournalView = Journal;
})();
