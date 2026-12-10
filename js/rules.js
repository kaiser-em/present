/* Present — règles de vie : permanentes, hebdomadaires ou mensuelles.
   Ex. « je pratique l'honnêteté cette semaine », « sans téléphone après 20h00 ».
   Une règle est un engagement, pas une habitude : elle est visible sur l'Accueil, on peut la valider chaque jour,
   et le coach la reçoit dans ses données. */
(function () {
  const esc = U.esc;
  const L = {
    fr: { title: 'Mes règles de vie', add: 'Ajouter', empty: 'Aucune règle active. Pose un engagement pour la semaine ou pour la vie.', new: 'Nouvelle règle', edit: 'Modifier la règle', ph: 'Ex. Sans téléphone après 20h00', period: 'Portée', 'p.perm': 'Permanente', 'p.week': 'Cette semaine', 'p.month': 'Ce mois-ci', since: 'Depuis (facultatif)', save: 'Enregistrer', del: 'Supprimer', delQ: 'Supprimer cette règle ?', delSub: 'Elle et son historique de validation seront effacés.', list: 'Toutes mes règles', created: 'Règle enregistrée', deleted: 'Règle supprimée', count: '{n} jours validés', none: 'Aucune règle pour l’instant.' },
    en: { title: 'My rules for life', add: 'Add', empty: 'No active rule. Set a commitment for the week or for life.', new: 'New rule', edit: 'Edit rule', ph: 'E.g. No phone after 8:00 pm', period: 'Scope', 'p.perm': 'Permanent', 'p.week': 'This week', 'p.month': 'This month', since: 'Since (optional)', save: 'Save', del: 'Delete', delQ: 'Delete this rule?', delSub: 'The rule and its check history will be erased.', list: 'All my rules', created: 'Rule saved', deleted: 'Rule deleted', count: '{n} days kept', none: 'No rule yet.' }
  };
  const t = (k, v) => { let s = (L[I18n.lang] || L.fr)[k] || L.fr[k] || k; if (v) for (const x in v) s = s.replaceAll('{' + x + '}', v[x]); return s; };

  const all = () => (Store.settings.rules || []).filter((r) => r && r.text);
  const save = (list) => Store.setSettings({ rules: list });
  // une règle hebdo/mensuelle ne vaut que pour LA semaine / LE mois du début choisi (sinon elle se répéterait à l'infini)
  const anchor = (r) => (/^\d{4}-\d{2}-\d{2}$/.test(String(r.start || '')) ? r.start : (r.created || U.today()));
  const span = (r) => {
    const a0 = anchor(r);
    if (r.period === 'week') { const a = U.weekStart(a0); return [a, U.add(a, 6)]; }
    if (r.period === 'month') { const d = U.parse(a0); return [U.iso(new Date(d.getFullYear(), d.getMonth(), 1)), U.iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]; }
    return ['0000-01-01', '9999-12-31'];
  };
  const active = (date) => all().filter((r) => { const [a, b] = span(r); return date >= a && date <= b; });
  const done = (r, date) => (r.log || []).includes(date);
  const toggle = (r, date) => {
    const log = (r.log || []).slice(), i = log.indexOf(date);
    if (i >= 0) log.splice(i, 1); else log.push(date);
    save(all().map((x) => (x.id === r.id ? { ...x, log: log.sort() } : x)));
  };
  const periodLbl = (r) => t('p.' + (r.period || 'perm'));

  const Rules = {
    all, active, done, toggle, span, periodLbl,
    card(date) {
      const list = active(date);
      return `<section class="card rules"><div class="sec-hd sec-hd--in"><h2>${t('title')}</h2><button type="button" class="link" data-act="rl-open">${t('add')}</button></div>
        ${list.length ? `<div class="stack">${list.map((r) => `<div class="row-card row-card--sm"><span class="row-card__txt"><b>${esc(r.text)}</b><small class="muted">${periodLbl(r)}</small></span>
          <button type="button" class="chk${done(r, date) ? ' on' : ''}" data-act="rl-toggle" data-id="${r.id}" data-d="${date}" role="checkbox" aria-checked="${done(r, date)}" aria-label="${esc(r.text)}">${Icons.i('check', 15, 3.2)}</button></div>`).join('')}</div>`
          : `<p class="muted small">${t('empty')}</p>`}</section>`;
    },
    open(editId) {
      const ex = editId ? all().find((r) => r.id === editId) : null;
      const st = { text: ex ? ex.text : '', period: ex ? ex.period : 'perm', start: ex ? ex.start || '' : '' };
      UI.sheet({
        title: ex ? t('edit') : t('new'), full: true,
        body: `<label class="fld"><span>${ex ? t('edit') : t('new')}</span><textarea class="inp" id="rl-text" rows="2" maxlength="160" placeholder="${esc(t('ph'))}">${esc(st.text)}</textarea></label>
          <div class="fld"><span>${t('period')}</span><div class="chips" id="rl-p">${['perm', 'week', 'month'].map((p) => `<button type="button" class="chip${p === st.period ? ' on' : ''}" data-v="${p}">${t('p.' + p)}</button>`).join('')}</div></div>
          <label class="fld"><span>${t('since')}</span><input class="inp" type="date" id="rl-start" value="${esc(st.start)}"></label>
          ${all().length ? `<div class="sec-hd"><h2>${t('list')}</h2></div><div class="stack">${all().map((r) => `<div class="row-card row-card--sm"><span class="row-card__txt"><b>${esc(r.text)}</b><small class="muted">${periodLbl(r)} · ${t('count', { n: (r.log || []).length })}</small></span>
            <button type="button" class="icon-btn" data-edit="${r.id}" aria-label="${t('edit')}">${Icons.i('edit', 18)}</button>
            <button type="button" class="icon-btn" data-del="${r.id}" aria-label="${t('del')}">${Icons.i('trash', 18)}</button></div>`).join('')}</div>` : `<p class="muted small">${t('none')}</p>`}`,
        foot: `<button class="btn btn--soft btn--full" data-close type="button">${T('btn.cancel')}</button><button class="btn btn--primary btn--full" id="rl-save" type="button">${t('save')}</button>`,
        onMount(el, close) {
          const ta = el.querySelector('#rl-text'); if (!ex) setTimeout(() => ta && ta.focus(), 300);
          el.querySelector('#rl-p').onclick = (e) => {
            const b = e.target.closest('.chip'); if (!b) return;
            st.period = b.dataset.v; el.querySelectorAll('#rl-p .chip').forEach((x) => x.classList.toggle('on', x === b));
          };
          el.addEventListener('click', async (e) => {
            const del = e.target.closest('[data-del]'), ed = e.target.closest('[data-edit]');
            if (ed) { close(); return setTimeout(() => Rules.open(ed.dataset.edit), 260); }
            if (del) {
              if (!(await UI.confirm({ title: t('del'), text: t('delSub'), ok: T('btn.delete'), danger: true }))) return;
              save(all().filter((r) => r.id !== del.dataset.del)); UI.toast(t('deleted'), { icon: 'check' }); close(); setTimeout(() => Rules.open(), 240);
            }
          });
          el.querySelector('#rl-save').onclick = () => {
            const text = (ta.value || '').trim(); if (!text) { ta.classList.add('err'); ta.focus(); return; }
            const start = el.querySelector('#rl-start').value || '';
            if (ex) save(all().map((r) => (r.id === ex.id ? { ...r, text, period: st.period, start } : r)));
            else save([...all(), { id: U.id('r_'), text, period: st.period, start, created: U.today(), log: [] }]);
            UI.toast(t('created'), { icon: 'check' }); UI.haptic(10); close();
          };
        }
      });
    }
  };
  window.Rules = Rules;
})();
