/* Present — insights : corrélations entre habitudes (« quand tu fais X, tes autres habitudes montent à… »).
   Une corrélation n'est pas une cause : l'interface le dit et le coach reçoit la même consigne. */
(function () {
  const esc = U.esc;
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const Insights = {
    correlations(days = 90) {
      const today = U.today(), out = [];
      Store.activeHabits().forEach((h) => {
        const yes = [], no = [];
        for (let i = 1; i <= days; i++) {
          const d = U.add(today, -i);
          if (!Store.scheduled(h, d)) continue;
          const hs = Store.habitsOn(d); if (hs.length < 2) continue;
          let sum = 0; hs.forEach((x) => { sum += Math.min(1, Store.pct(x, d)); });
          const others = (sum - Math.min(1, Store.pct(h, d))) / (hs.length - 1);
          (Store.streakOk(h, d) ? yes : no).push(others);
        }
        if (yes.length >= 5 && no.length >= 5) {
          const a = Math.round(100 * avg(yes)), b = Math.round(100 * avg(no));
          out.push({ h, a, b, lift: a - b, yes: yes.length, no: no.length });
        }
      });
      return out.filter((x) => Math.abs(x.lift) >= 8).sort((x, y) => Math.abs(y.lift) - Math.abs(x.lift)).slice(0, 3);
    },
    card() {
      const list = Insights.correlations(); if (!list.length) return '';
      return `<section class="card"><div class="sec-hd sec-hd--in"><h2>${T('in.title')}</h2></div>
        <ul class="ins ins--corr">${list.map((x) => `<li>${T(x.lift > 0 ? 'in.pos' : 'in.neg', { h: esc(x.h.name), a: x.a, b: x.b })}<small class="muted"> · ${T('in.n', { y: x.yes, n: x.no })}</small></li>`).join('')}</ul>
        <p class="muted small">${T('in.note')}</p></section>`;
    }
  };
  window.Insights = Insights;
})();
