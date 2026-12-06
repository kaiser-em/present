/* Present — conversation vocale avec le coach (mains libres).
   Reconnaissance : Web Speech API du navigateur. Voix : Edge TTS côté serveur (voix neuronales, au choix, phrase par phrase avec
   préchargement de la suivante) ; repli automatique sur la synthèse du navigateur si le serveur ne peut pas synthétiser.
   Boucle : écoute → le coach répond (2 phrases) → lecture → écoute… Les propositions (créer / déplacer une tâche…) sont
   annoncées à voix haute et validées par « oui » / « non » (ou d'un tap) : jamais d'action sans accord. Toucher l'orbe interrompt la voix. */
(function () {
  const Coach = window.CoachView, esc = U.esc, t = (k, v) => Coach.tx(k, v);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const YES = /^(oui|ouais|ok|okay|d.accord|vas.y|fais.le|accepte|c.est bon|yes|yeah|yep|sure|do it|go ahead)\b/i, NO = /^(non|nan|nope|no|pas maintenant|annule|laisse|ignore|cancel|skip|not now)\b/i;
  const plain = (s) => String(s || '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  const chunks = (s) => (s.match(/[^.!?…]+[.!?…]*\s*/g) || [s]).reduce((a, x) => { const l = a[a.length - 1]; if (l && (l + x).length < 170) a[a.length - 1] = l + x; else a.push(x); return a; }, []);

  const Voice = {
    open() {
      if (!SR) return UI.toast(t('talkNoSR'));
      if (document.getElementById('voice')) return;
      if (Coach.info && !Coach.info.configured) return Coach.settings();
      const lang = I18n.lang === 'fr' ? 'fr-FR' : 'en-US';
      const S = { on: true, state: 'idle', mute: false, rec: null, awaiting: null, quiet: 0, gen: 0, edge: !Coach.info || Coach.info.tts_available !== false, warned: false };
      const A = new Audio(); A.preload = 'auto';
      try { A.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; A.play().catch(() => {}); } catch (e) {}   // débloque la lecture audio (geste utilisateur)
      const tts = () => (Coach.info && Coach.info.settings && Coach.info.settings.tts) || {};
      const voiceName = () => { const v = (Coach.info && Coach.info.voices || []).find((x) => x.id === tts().talk_voice); return v ? v.label : (I18n.lang === 'fr' ? 'Vivienne' : 'Ava'); };
      const el = document.createElement('div'); el.id = 'voice'; el.className = 'voice'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', t('talk'));
      el.innerHTML = `<button type="button" class="voice__x icon-btn" data-end aria-label="${t('talkStop')}">${Icons.i('x', 24)}</button>
        <div class="voice__c"><button type="button" class="voice__orb" data-orb aria-label="${t('talk')}"></button><p class="voice__st" aria-live="polite"></p><p class="voice__vn muted small"></p><p class="voice__me"></p><p class="voice__co"></p></div>
        <div class="voice__ctl"><button type="button" class="btn btn--soft btn--lg" data-voice>${Icons.i('mic', 18)} <span>${t('talkVoice')}</span></button><button type="button" class="btn btn--soft btn--lg" data-mute>${Icons.i('music', 18)} <span>${t('talkMute')}</span></button><button type="button" class="btn btn--primary btn--lg" data-end>${t('talkStop')}</button></div>`;
      document.body.appendChild(el); document.body.classList.add('is-focus');
      const $ = (q) => el.querySelector(q);
      const set = (st, label) => { S.state = st; el.dataset.state = st; $('.voice__st').textContent = label || ''; };
      const pickVoice = () => { const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang.slice(0, 2))); return vs.find((v) => /natural|google|neural/i.test(v.name)) || vs[0] || null; };

      const stopAudio = () => { S.gen++; try { A.pause(); } catch (e) {} try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) {} };
      const fetchPart = (part) => Coach.api('speak', { method: 'POST', body: JSON.stringify({ text: part, lang: I18n.lang }) }, 40000)
        .then((r) => { if (r.status !== 200 || !r.json.url) throw new Error(r.json.error || 'tts'); return r.json.url + (Sync.token ? '?token=' + encodeURIComponent(Sync.token) : ''); });
      const playUrl = (url, gen) => new Promise((res, rej) => {
        const done = () => { A.onended = A.onerror = null; res(); };
        A.onended = done; A.onerror = () => { A.onended = A.onerror = null; rej(new Error('audio')); };
        A.src = url; A.play().catch((e) => { A.onended = A.onerror = null; if (gen !== S.gen) res(); else rej(e); });
      });
      const browserSpeak = (parts, gen) => new Promise((res) => {
        let i = 0; const next = () => {
          if (gen !== S.gen || !S.on || i >= parts.length || !window.speechSynthesis) return res();
          const u = new SpeechSynthesisUtterance(parts[i++]); u.lang = lang; const v = pickVoice(); if (v) u.voice = v;
          u.onend = next; u.onerror = next; speechSynthesis.speak(u);
        }; next();
      });
      const speak = async (text, then) => {
        text = plain(text); $('.voice__co').textContent = text;
        if (S.mute || !text) return then && then();
        stopAudio(); const gen = S.gen; set('speak', t('talkSay'));
        const parts = chunks(text);
        if (S.edge) {
          const q = parts.map(() => null), ask = (i) => { if (i < parts.length && !q[i]) { q[i] = fetchPart(parts[i]); q[i].catch(() => {}); } };
          ask(0); ask(1);
          for (let i = 0; i < parts.length; i++) {
            if (gen !== S.gen || !S.on) return;
            try { const url = await q[i]; if (gen !== S.gen || !S.on) return; ask(i + 1); ask(i + 2); await playUrl(url, gen); }
            catch (e) {
              if (gen !== S.gen || !S.on) return;
              S.edge = false; if (!S.warned) { S.warned = true; UI.toast(t('talkFallback'), { ms: 4500 }); }
              await browserSpeak(parts.slice(i), gen); break;
            }
          }
        } else await browserSpeak(parts, gen);
        if (gen === S.gen && S.on) then && then();
      };
      const listen = () => {
        if (!S.on) return;
        $('.voice__vn').textContent = voiceName(); set('listen', S.awaiting ? t('talkYesNo') : t('talkOn'));
        const r = S.rec = new SR(); r.lang = lang; r.interimResults = true; r.continuous = false; let got = false;
        r.onresult = (e) => { const res = e.results[e.results.length - 1], tx = res[0].transcript; $('.voice__me').textContent = tx; if (res.isFinal && !got) { got = true; S.quiet = 0; handle(tx); } };
        r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { UI.toast(t('talkNoSR')); end(); } };
        r.onend = () => { S.rec = null; if (S.on && !got && S.state === 'listen') setTimeout(listen, ++S.quiet > 4 ? 1200 : 250); };
        try { r.start(); } catch (e) { setTimeout(listen, 500); }
      };
      const answerProposal = (accept) => {
        const a = S.awaiting; S.awaiting = null;
        const p = Coach.resolveProposal(a.mid, a.pid, accept);
        if (accept && p && p.type === 'autopilot') { end(); return Autopilot.open((p.args && p.args.date) || U.today()); }
        speak(accept ? t('talkDone') : t('talkSkip'), listen);
      };
      const handle = async (text) => {
        text = text.trim(); if (!text) return listen();
        if (S.awaiting) { if (YES.test(text)) return answerProposal(true); if (NO.test(text)) return answerProposal(false); S.awaiting = null; }
        set('think', t('talkThink'));
        let msg = null;
        try { const r = await Coach.api('chat', { method: 'POST', body: JSON.stringify({ text, voice: true, lang: I18n.lang }) }, 90000); if (r.status === 200) msg = r.json.message; else UI.toast(r.json.error || t('talkErr')); }
        catch (e) { UI.toast(t('talkErr')); }
        if (!S.on) return;
        Coach.poll();
        if (!msg) return speak(t('talkErr'), listen);
        const p = (msg.proposals || []).find((x) => x.status === 'pending');
        speak(msg.text, () => {
          if (!p) return listen();
          S.awaiting = { mid: msg.id, pid: p.id };
          speak(p.label + '. ' + t('talkYesNo'), listen);
        });
      };
      const voicePicker = () => {
        const I = Coach.info; if (!I) return;
        const cur = () => tts().talk_voice || (I18n.lang === 'fr' ? 'fr-FR-VivienneMultilingualNeural' : 'en-US-AvaMultilingualNeural');
        const wasListening = S.state === 'listen'; try { S.rec && S.rec.abort(); } catch (e) {}
        const sh = UI.sheet({
          title: t('talkVoiceT'), full: true,
          body: `${S.edge ? '' : `<p class="msg__err small">${t('talkFallback')}</p>`}<div class="fld"><span>${t('talkSpeed')} <b id="tv-rv"></b></span><input type="range" class="ap__seek" id="tv-rate" min="-30" max="30" step="5"></div><p class="muted small">${Coach.c('vMulti')}</p><div id="tv-list">${Coach.voiceList(cur())}</div>`,
          onMount(el) {
            const put = async (patch) => { const r = await Coach.api('settings', { method: 'PUT', body: JSON.stringify({ tts: patch }) }); if (r.status === 200) Coach.info = { ...Coach.info, ...r.json, voices: Coach.info.voices }; return r.status === 200; };
            const rate = el.querySelector('#tv-rate'), rv = el.querySelector('#tv-rv'), paint = () => { rate.style.setProperty('--v', (+rate.value + 30) / 0.6 + '%'); rv.textContent = (rate.value > 0 ? '+' : '') + rate.value + '%'; };
            rate.value = tts().talk_rate || 0; paint(); rate.oninput = paint; rate.onchange = () => put({ talk_rate: +rate.value });
            el.querySelector('#tv-list').onclick = async (e) => {
              const pick = e.target.closest('[data-pick]'), pv = e.target.closest('[data-prev]');
              if (pick) { el.querySelectorAll('.vo').forEach((x) => x.classList.toggle('on', x.dataset.v === pick.dataset.pick)); if (await put({ talk_voice: pick.dataset.pick })) $('.voice__vn').textContent = voiceName(); }
              if (pv) {
                pv.classList.add('busy'); stopAudio();
                try { const r = await Coach.api('preview', { method: 'POST', body: JSON.stringify({ voice: pv.dataset.prev, lang: I18n.lang }) }, 60000); if (r.status !== 200) throw new Error(r.json.error); Coach.Preview.a.src = r.json.url + (Sync.token ? '?token=' + encodeURIComponent(Sync.token) : ''); await Coach.Preview.a.play(); }
                catch (err) { UI.toast(String(err.message || t('talkErr')), { ms: 4000 }); }
                pv.classList.remove('busy');
              }
            };
          },
          onClose: () => { Coach.Preview.stop(); if (S.on && wasListening) setTimeout(listen, 300); }
        });
        sh.el.parentElement.style.zIndex = 400;
      };
      function end() {
        if (!S.on) return; S.on = false;
        try { S.rec && S.rec.abort(); } catch (e) {} stopAudio(); A.removeAttribute('src');
        document.body.classList.remove('is-focus'); el.remove(); Coach.poll();
      }
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-end]')) return end();
        if (e.target.closest('[data-mute]')) { S.mute = !S.mute; $('[data-mute] span').textContent = t(S.mute ? 'talkUnmute' : 'talkMute'); if (S.mute) { stopAudio(); if (S.state === 'speak') listen(); } return; }
        if (e.target.closest('[data-voice]')) return voicePicker();
        if (e.target.closest('[data-orb]')) {                       // interruption : on coupe la voix et on écoute
          if (S.state === 'speak') { stopAudio(); listen(); }
          else if (S.state === 'idle' || S.state === 'listen') { try { S.rec && S.rec.abort(); } catch (x) {} listen(); }
        }
      });
      listen();
    }
  };
  window.Voice = Voice;
  Object.assign(Coach.acts, { 'co-talk': () => Voice.open() });
})();
