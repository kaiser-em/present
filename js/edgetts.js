/* Present — synthèse vocale Edge (voix neuronales Microsoft) directement dans l'app.
   Aucun serveur : le WebSocket part de la page (le shell Android n'a donc plus besoin du moteur vocal du téléphone).
   L'audio revient en mp3, joué depuis un blob local. Repli possible sur la voix de l'appareil. */
(function () {
  const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';                       // jeton public du service « lecture à voix haute » Edge
  const HOST = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
  const VER = '1-130.0.2849.68';
  const FMT = 'audio-24khz-48kbitrate-mono-mp3';

  // voix par langue (les « Multilingual » lisent le français et l'anglais)
  const VOICES = {
    fr: { def: 'fr-FR-VivienneMultilingualNeural', all: ['fr-FR-VivienneMultilingualNeural', 'fr-FR-DeniseNeural', 'fr-FR-HenriNeural', 'fr-FR-RemyMultilingualNeural'] },
    en: { def: 'en-US-AvaMultilingualNeural', all: ['en-US-AvaMultilingualNeural', 'en-US-EmmaMultilingualNeural', 'en-US-AndrewMultilingualNeural', 'en-GB-SoniaNeural'] }
  };
  const EDGE_NAME = /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+(Multilingual)?Neural$/;

  const ok = () => typeof WebSocket !== 'undefined' && !!(window.crypto && window.crypto.subtle) && !!window.Blob;
  const rid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

  /* Sec-MS-GEC : SHA-256 des « ticks » Windows arrondis à 5 min + jeton public, en hexadécimal majuscule. */
  async function gec() {
    let t = Date.now() / 1000 + 11644473600;
    t -= t % 300;
    const ticks = String(Math.round(t * 1e7));
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ticks + TOKEN));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function voiceFor(voice, lang) {
    const l = String(lang || 'fr').slice(0, 2) === 'en' ? 'en' : 'fr';
    if (voice && EDGE_NAME.test(String(voice))) return voice;
    return VOICES[l].def;
  }

  /* Synthétise un texte. Résout l'URL blob du mp3 (durée ≈ 0,5 s par 10 mots). */
  function synth({ text, voice, lang, rate = 0, timeout = 25000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!ok()) return reject(new Error('edge indisponible'));
      const clean = String(text || '').trim();
      if (!clean) return reject(new Error('texte vide'));
      let done = false, ws, timer, parts = [], ended = false;
      const finish = (err) => {
        if (done) return; done = true;
        clearTimeout(timer);
        try { ws && ws.close(); } catch (e) {}
        if (err) return reject(err);
        if (!parts.length) return reject(new Error('audio vide'));
        const len = parts.reduce((n, b) => n + b.length, 0), buf = new Uint8Array(len);
        let o = 0; parts.forEach((p) => { buf.set(p, o); o += p.length; });
        const url = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
        resolve(url);
      };
      const start = async () => {
        let token;
        try { token = await gec(); } catch (e) { return finish(e); }
        const url = `${HOST}?TrustedClientToken=${TOKEN}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=1-${VER.replace(/^1-/, '')}`;
        try { ws = new WebSocket(url); } catch (e) { return finish(e); }
        ws.binaryType = 'arraybuffer';
        timer = setTimeout(() => finish(new Error('délai dépassé')), timeout);
        ws.onopen = () => {
          const ts = new Date().toISOString();
          ws.send(`X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
            JSON.stringify({ context: { synthesis: { audio: { metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' }, outputFormat: FMT } } } }));
          const r = Math.max(-50, Math.min(50, Math.round(+rate || 0)));
          const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang || 'fr-FR'}'>` +
            `<voice name='${voiceFor(voice, lang)}'><prosody pitch='+0Hz' rate='${(r >= 0 ? '+' : '') + r}%' volume='+0%'>${esc(clean)}</prosody></voice></speak>`;
          ws.send(`X-RequestId:${rid()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`);
        };
        ws.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            if (/Path:turn\.end/.test(ev.data)) { ended = true; return finish(); }
            return;
          }
          const buf = new Uint8Array(ev.data);
          if (buf.length < 2) return;
          const hl = (buf[0] << 8) | buf[1];
          const head = new TextDecoder().decode(buf.subarray(2, 2 + hl));
          if (!/Path:audio/i.test(head)) return;
          parts.push(buf.subarray(2 + hl));
        };
        ws.onerror = () => finish(new Error('connexion Edge impossible'));
        ws.onclose = () => { if (!done) finish(ended ? null : new Error('connexion fermée')); };
      };
      start();
    });
  }

  window.EdgeTTS = { ok, synth, voiceFor, VOICES };
})();
