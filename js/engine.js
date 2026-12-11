/* Present — moteur embarqué.
   Remplace server.py + coach.py DANS l'application : la base db.json, le coach IA, la voix et le
   planificateur tournent dans la page, sans serveur ni Python. Activé uniquement dans la coque Android
   (window.PresentShell), sinon l'app continue de parler au vrai serveur.
   Stockage : localStorage (interne à l'application). Appels réseau et synthèse vocale : pont natif. */
(function () {
  'use strict';

  const K = { db: 'present_srv_db', coach: 'present_srv_coach', secret: 'present_srv_secret' };

  /* ------------------------------------------------------------------ utilitaires */
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const addD = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const fromIso = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const wd = (d) => (d.getDay() + 6) % 7;                       // 0 = lundi (comme Python)
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = (p, n) => p + Math.random().toString(16).slice(2, 2 + n);
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const squash = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const mins = (hm) => parseInt(hm.slice(0, 2), 10) * 60 + parseInt(hm.slice(3), 10);
  const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

  class Err extends Error { constructor(code, msg) { super(msg); this.code = code; this.msg = msg; } }

  /* ------------------------------------------------------------------ stockage */
  function read(key, def) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function write(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; } }

  /* ------------------------------------------------------------------ pont natif */
  const Bridge = {
    seq: 0, pending: {},
    get ok() { return !!(window.PresentNative && window.PresentNative.request); },
    call(kind, payload, timeout = 20000) {
      return new Promise((resolve, reject) => {
        if (!Bridge.ok) return reject(new Err('no_bridge', 'Pont natif indisponible'));
        const id = 'b' + (++Bridge.seq);
        Bridge.pending[id] = resolve;
        try { window.PresentNative.request(id, kind, JSON.stringify(payload || {})); }
        catch (e) { delete Bridge.pending[id]; return reject(new Err('bridge', String(e && e.message || e))); }
        setTimeout(() => { if (Bridge.pending[id]) { delete Bridge.pending[id]; reject(new Err('timeout', 'Délai dépassé')); } }, timeout);
      });
    }
  };
  window.__presentBridge = (id, res) => {
    const fn = Bridge.pending[id]; if (!fn) return; delete Bridge.pending[id];
    let obj = res; if (typeof res === 'string') { try { obj = JSON.parse(res); } catch (e) { obj = {}; } }
    fn(obj || {});
  };

  /* ------------------------------------------------------------------ réglages du coach */
  const VOICES_REMOTE = [
    { id: 'en-US-AvaMultilingualNeural', label: 'Ava', lang: 'en', multi: true, note: 'US · chaleureuse' },
    { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew', lang: 'en', multi: true, note: 'US · posé' },
    { id: 'en-US-EmmaMultilingualNeural', label: 'Emma', lang: 'en', multi: true, note: 'US · douce' },
    { id: 'en-US-BrianMultilingualNeural', label: 'Brian', lang: 'en', multi: true, note: 'US · direct' },
    { id: 'fr-FR-VivienneMultilingualNeural', label: 'Vivienne', lang: 'fr', multi: true, note: 'FR · chaleureuse' },
    { id: 'fr-FR-RemyMultilingualNeural', label: 'Rémy', lang: 'fr', multi: true, note: 'FR · posé' }
  ];

  const DEFAULTS = () => ({
    llm: { base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', temperature: 0.8 },
    tts: {
      provider: 'edge', voice: '', rate: 0, talk_voice: '', talk_rate: 0, fallback: true,
      base_url: '', openai_model: 'gpt-4o-mini-tts', openai_voice: 'onyx',
      eleven_voice: '21m00Tcm4TlvDq8ikWAM', eleven_model: 'eleven_multilingual_v2', eleven_base: 'https://api.elevenlabs.io'
    },
    coach: { style: 'sermon', length: 'medium', lang: 'auto', name: '', role: 'coach', instruction: '' },
    auto: {
      enabled: true, audio: true, max_per_day: 5,
      morning: { on: true, time: '06:30' }, evening: { on: true, time: '21:00' },
      weekly: { on: true, day: 6, time: '19:00' }, monthly: { on: true, day: 1, time: '09:00' },
      examen: { on: true, time: '' }, nudges: { on: true, grace: 45 },
      quiet: { from: '22:30', to: '05:00' }
    }
  });
  const WORDS = { short: 140, medium: 350, long: 700 };
  const STYLES = ['sermon', 'coach', 'gentle', 'strict'];
  const ROLES = ['coach', 'planner', 'analyst', 'confidant', 'architect', 'free'];
  const ACCENTS = ['coral', 'blue', 'green', 'purple', 'orange', 'teal', 'pink', 'indigo'];
  const HOME_SECTIONS = ['hero', 'coach', 'autopilot', 'next', 'habits', 'tasks', 'goal', 'challenges', 'journal', 'quote'];
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const LEITNER = [1, 2, 4, 7, 14, 30];

  let S = DEFAULTS();                    // réglages
  let ST = null;                         // état du coach
  let DEVICE = [];                       // voix de l'appareil
  let voicesReady = null;

  function stBlank() {
    return { messages: [], seq: 0, epoch: 1, runs: {}, lang: 'fr', verses: [], last_sermon: '', memory: [], backlog: [], settings: null };
  }
  function merge(base, patch) {
    for (const k in patch) {
      if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k]) && base[k] && typeof base[k] === 'object') merge(base[k], patch[k]);
      else base[k] = patch[k];
    }
    return base;
  }
  function load() {
    if (ST) return;
    const raw = read(K.coach, {}) || {};
    const d = DEFAULTS();
    S = merge(d, raw.settings || {});
    ST = Object.assign(stBlank(), raw);
    ST.settings = null;
    for (const m of ST.messages) if (m.status === 'generating' || m.status === 'tts') { m.status = 'error'; m.error = 'Interrompu (application fermée)'; }
    if (!S.tts.voice) S.tts.voice = defaultVoice();
  }
  function save() { const c = clone(ST); delete c.settings; write(K.coach, Object.assign({ settings: S }, c)); }
  function secret() { return read(K.secret, {}) || {}; }
  function setSecret(patch) { const s = Object.assign(secret(), patch); write(K.secret, s); }
  function configured() { return !!secret().api_key; }

  function defaultVoice() {
    if (!DEVICE.length) return 'device';
    const lang = (S && S.coach && S.coach.lang) || 'fr';
    const want = lang === 'en' ? 'en' : 'fr';
    const v = DEVICE.filter((x) => x.lang === want)[0] || DEVICE[0];
    return v.id;
  }
  function voiceList() {
    if (DEVICE.length) return DEVICE;
    return [{ id: 'device', label: 'Voix de l’appareil', lang: 'fr', gender: 'F', multi: true, note: 'Synthèse du téléphone · gratuite, hors ligne' }];
  }
  function loadVoices() {
    if (voicesReady) return voicesReady;
    voicesReady = (async () => {
      if (!Bridge.ok) { DEVICE = []; return; }
      try {
        const r = await Bridge.call('voices', {}, 5000);
        DEVICE = Array.isArray(r.voices) && r.voices.length ? r.voices : [];
      } catch (e) { DEVICE = []; }
      if (S && !DEVICE.some((v) => v.id === S.tts.voice)) S.tts.voice = defaultVoice();
    })();
    return voicesReady;
  }

  function publicSettings() {
    const sec = secret();
    const hint = (k) => (sec[k] ? '…' + String(sec[k]).slice(-4) : '');
    return {
      settings: clone(S), configured: configured(), key_hint: hint('api_key'),
      tts_key_hint: hint('tts_api_key'), eleven_key_hint: hint('eleven_api_key'),
      tts_available: true, voices: voiceList(), push_available: false, push_subs: 0
    };
  }

  function updateSettings(patch) {
    patch = clone(patch || {});
    const keys = ['api_key', 'tts_api_key', 'eleven_api_key'];
    const sec = {};
    for (const k of keys) { if (typeof patch[k] === 'string' && patch[k].trim()) sec[k] = patch[k].trim(); delete patch[k]; }
    if (Object.keys(sec).length) setSecret(sec);
    const clean = {};
    const l = patch.llm || {};
    if (typeof l.base_url === 'string' && /^https?:\/\//.test(l.base_url)) clean.llm = Object.assign(clean.llm || {}, { base_url: l.base_url.trim().replace(/\/+$/, '') });
    if (typeof l.model === 'string' && l.model.trim()) clean.llm = Object.assign(clean.llm || {}, { model: l.model.trim() });
    const tt = patch.tts || {};
    const tset = (k, v) => { clean.tts = Object.assign(clean.tts || {}, { [k]: v }); };
    if (['device', 'edge', 'openai', 'eleven', 'off'].includes(tt.provider)) tset('provider', tt.provider === 'device' ? 'edge' : tt.provider);
    if (typeof tt.voice === 'string') tset('voice', tt.voice);
    if (tt.talk_voice === '' || typeof tt.talk_voice === 'string') tset('talk_voice', tt.talk_voice);
    for (const k of ['rate', 'talk_rate']) if (typeof tt[k] === 'number' && isFinite(tt[k])) tset(k, clamp(Math.round(tt[k]), -30, 30));
    for (const k of ['openai_model', 'openai_voice', 'eleven_voice', 'eleven_model']) if (typeof tt[k] === 'string' && tt[k].trim()) tset(k, tt[k].trim().slice(0, 80));
    for (const k of ['base_url', 'eleven_base']) if (typeof tt[k] === 'string' && (!tt[k].trim() || /^https?:\/\//.test(tt[k]))) tset(k, tt[k].trim().replace(/\/+$/, ''));
    if (typeof tt.fallback === 'boolean') tset('fallback', tt.fallback);
    const c = patch.coach || {};
    const cset = (k, v) => { clean.coach = Object.assign(clean.coach || {}, { [k]: v }); };
    if (STYLES.includes(c.style)) cset('style', c.style);
    if (ROLES.includes(c.role)) cset('role', c.role);
    if (WORDS[c.length]) cset('length', c.length);
    if (['auto', 'fr', 'en'].includes(c.lang)) cset('lang', c.lang);
    if (typeof c.name === 'string') cset('name', c.name.trim().slice(0, 24));
    if (typeof c.instruction === 'string') cset('instruction', c.instruction.trim().slice(0, 2000));
    const a = patch.auto || {};
    const ca = clean.auto = clean.auto || {};
    for (const k of ['enabled', 'audio']) if (typeof a[k] === 'boolean') ca[k] = a[k];
    if (typeof a.max_per_day === 'number') ca.max_per_day = clamp(Math.round(a.max_per_day), 1, 12);
    for (const k of ['morning', 'evening', 'weekly', 'monthly']) {
      const v = a[k];
      if (!v || typeof v !== 'object') continue;
      ca[k] = {};
      if (typeof v.on === 'boolean') ca[k].on = v.on;
      if (isTime(v.time)) ca[k].time = v.time;
      if (k === 'weekly' && typeof v.day === 'number' && v.day >= 0 && v.day <= 6) ca[k].day = Math.round(v.day);
      if (k === 'monthly' && typeof v.day === 'number' && v.day >= 1 && v.day <= 28) ca[k].day = Math.round(v.day);
    }
    if (a.examen && typeof a.examen === 'object') {
      ca.examen = {};
      if (typeof a.examen.on === 'boolean') ca.examen.on = a.examen.on;
      if (a.examen.time === '' || isTime(a.examen.time)) ca.examen.time = a.examen.time || '';
    }
    if (a.nudges && typeof a.nudges === 'object') {
      ca.nudges = {};
      if (typeof a.nudges.on === 'boolean') ca.nudges.on = a.nudges.on;
      if (typeof a.nudges.grace === 'number') ca.nudges.grace = clamp(Math.round(a.nudges.grace), 10, 240);
    }
    if (a.quiet && typeof a.quiet === 'object') {
      ca.quiet = {};
      for (const k of ['from', 'to']) if (isTime(a.quiet[k])) ca.quiet[k] = a.quiet[k];
    }
    merge(S, clean); save();
    return publicSettings();
  }

  /* ------------------------------------------------------------------ base db.json */
  let DB = { exists: false, etag: 'none', data: null };
  function loadDb() {
    const raw = read(K.db, null);
    if (!raw || typeof raw !== 'object' || !raw.data) { DB = { exists: false, etag: 'none', data: null, loaded: true }; return; }
    DB = { exists: true, etag: raw.etag || hash(JSON.stringify(raw.data)), data: raw.data, loaded: true };
  }
  function data() { if (!DB.loaded) loadDb(); return DB.data; }
  function writeDb(obj) {
    const next = Object.assign({}, obj);
    const old = data() || {};
    next.rev = (parseInt(old.rev, 10) || 0) + 1;
    next.updatedAt = new Date().toISOString().slice(0, 19);
    DB = { exists: true, etag: hash(JSON.stringify(next)), data: next, loaded: true };
    write(K.db, { etag: DB.etag, data: next });
    return DB.etag;
  }

  /* ------------------------------------------------------------------ lecture du suivi */
  function Db(raw) {
    raw = raw || {};
    this.habits = raw.habits || [];
    this.done = {};
    for (const c of raw.completions || []) {
      if (!c || !c.date) continue;
      (this.done[c.date] = this.done[c.date] || []).push(c.habitId);
    }
    this.vals = {}; this.notes = {};
    for (const e of raw.entries || []) {
      if (!e || !e.date) continue;
      if (e.value != null && isFinite(e.value)) (this.vals[e.date] = this.vals[e.date] || {})[e.habitId] = Number(e.value);
      if (e.note) (this.notes[e.date] = this.notes[e.date] || {})[e.habitId] = String(e.note);
    }
    this.spent = {};
    for (const e of raw.spent || []) {
      if (!e || !e.date || e.id == null) continue;
      (this.spent[e.date] = this.spent[e.date] || {})[`${e.kind}:${e.id}`] = Number(e.minutes) || 0;
    }
    this.tasks = raw.tasks || [];
    this.tdone = {};
    for (const k in raw.taskDone || {}) this.tdone[k] = raw.taskDone[k] || [];
    this.skip = raw.skip || {};
    const st = raw.settings || {};
    this.journal = (st.journal && typeof st.journal === 'object') ? st.journal : {};
    this.journal_share = st.journalShare !== false;
    this.grace = clamp(parseInt(st.grace, 10) || 0, 0, 2);
  }
  Db.meas = (h) => (h.type === 'count' || h.type === 'time') && (h.target || 0) > 0;
  Db.prototype.prog = function (h, d) {
    const ds = iso(d);
    if (Db.meas(h) && this.vals[ds] && this.vals[ds][h.id] != null) return this.vals[ds][h.id] / h.target;
    return (this.done[ds] || []).includes(h.id) ? 1 : 0;
  };
  Db.prototype.ok = function (h, d) {
    const p = this.prog(h, d);
    return Db.meas(h) ? p >= (h.threshold || 100) / 100 - 1e-9 : p >= 1;
  };
  Db.prototype.sched = function (h, d) {
    const days = h.days || [], ds = iso(d);
    if (days.length && !days.includes(wd(d))) return false;
    if (ds < (h.start || '0000')) return false;
    return !(h.archived && ds > (h.archivedAt || '9999'));
  };
  Db.prototype.on = function (d) {
    const ds = iso(d);
    return this.habits.filter((h) => this.sched(h, d) || (this.done[ds] || []).includes(h.id));
  };
  Db.prototype.day = function (d) {
    const hs = this.on(d);
    return [hs.filter((h) => this.prog(h, d) >= 1 - 1e-9).length, hs.length,
      hs.reduce((s, h) => s + Math.min(1, this.prog(h, d)), 0), hs.filter((h) => this.ok(h, d)).length];
  };
  Db.prototype.first = function (t) {
    const ds = this.habits.map((h) => h.start).filter(Boolean).concat(Object.keys(this.done));
    if (!ds.length) return t;
    ds.sort();
    return fromIso(ds[0]);
  };
  Db.prototype.streak = function (t) {
    let n = 0, d = new Date(t.getTime()), first = this.first(t);
    const misses = [];
    while (d >= first) {
      const [, total, , ok] = this.day(d);
      if (total) {
        if (ok === total) n++;
        else if (iso(d) !== iso(t)) {
          if (this.grace && misses.filter((m) => (m - d) / 864e5 < 7).length < this.grace) misses.push(new Date(d.getTime()));
          else break;
        }
      }
      d = addD(d, -1);
    }
    return n;
  };
  Db.prototype.correlations = function (t, days = 90) {
    const out = [];
    for (const h of this.habits) {
      if (h.archived) continue;
      const yes = [], no = [];
      for (let i = 0; i < days; i++) {
        const d = addD(t, -i);
        if (!this.sched(h, d) || iso(d) === iso(t)) continue;
        const hs = this.on(d);
        if (hs.length < 2) continue;
        const others = (hs.reduce((s, x) => s + Math.min(1, this.prog(x, d)), 0) - Math.min(1, this.prog(h, d))) / (hs.length - 1);
        (this.ok(h, d) ? yes : no).push(others);
      }
      if (yes.length >= 5 && no.length >= 5) {
        const a = yes.reduce((s, x) => s + x, 0) / yes.length, b = no.reduce((s, x) => s + x, 0) / no.length;
        out.push({ habit: h.name, when_done: Math.round(100 * a), when_missed: Math.round(100 * b), lift: Math.round(100 * (a - b)), days_done: yes.length, days_missed: no.length });
      }
    }
    return out.sort((x, y) => Math.abs(y.lift) - Math.abs(x.lift)).slice(0, 3);
  };
  Db.prototype.rate = function (from, to) {
    let sc = 0, tt = 0, d = new Date(from.getTime());
    while (d <= to) { const [, b, s] = this.day(d); sc += s; tt += b; d = addD(d, 1); }
    return tt ? Math.round(100 * sc / tt) : 0;
  };
  Db.prototype.habit = function (h, t) {
    let streak = 0, d = new Date(t.getTime()), start = h.start ? fromIso(h.start) : t;
    while (d >= start) {
      if (this.ok(h, d)) streak++;
      else if (this.sched(h, d) && iso(d) !== iso(t)) break;
      d = addD(d, -1);
    }
    let sch = 0, sc = 0;
    for (let i = 0; i < 30; i++) {
      const dd = addD(t, -i), p = this.prog(h, dd);
      if (this.sched(h, dd) || p > 0) { sch++; sc += Math.min(1, p); }
    }
    return [streak, sch ? Math.round(100 * sc / sch) : 0];
  };
  Db.prototype.occurs = function (t, d) {
    const ds = iso(d), r = t.repeat || { type: 'none' };
    if (!t.date || ds < t.date || (this.skip[t.id] || []).includes(ds)) return false;
    if (r.until && ds > r.until) return false;
    const ty = r.type || 'none', a = fromIso(t.date);
    if (ty === 'none') return ds === t.date;
    if (ty === 'daily') return true;
    if (ty === 'weekdays') return wd(d) < 5;
    if (ty === 'weekly') return wd(d) === wd(a);
    if (ty === 'custom') return (r.days || []).includes(wd(d));
    return false;
  };

  function freeSlots(db, t, now) {
    const busy = [];
    for (const k of db.tasks) if (db.occurs(k, t) && k.start != null && (k.dur || 0) > 0) busy.push([k.start, k.start + k.dur]);
    for (const h of db.on(t)) if (h.time && (h.dur || 0) > 0) { const m = mins(h.time); busy.push([m, m + h.dur]); }
    let cur = Math.max(360, Math.floor((now.getHours() * 60 + now.getMinutes() + 14) / 15) * 15);
    const free = [];
    busy.sort((a, b) => a[0] - b[0]).forEach(([a, b]) => {
      if (b <= cur) return;
      if (a - cur >= 30) free.push([cur, a]);
      cur = Math.max(cur, b);
    });
    if (1320 - cur >= 30) free.push([cur, 1320]);
    return free.slice(0, 4).map(([a, b]) => `${hm(a)}-${hm(b)}`);
  }

  function vdue(vs, t) {
    const due = vs.filter((v) => !v.mastered && v.due <= t).sort((a, b) => (a.due === b.due ? String(a.added).localeCompare(String(b.added)) : a.due.localeCompare(b.due)));
    return due[0] || null;
  }
  function verseCtx() {
    const d = vdue(ST.verses, today());
    return { due: d ? { ref: d.ref, text: d.text } : null, learning: ST.verses.filter((v) => !v.mastered).length };
  }

  function snapshot(now) {
    now = now || new Date();
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const raw = data();
    if (!raw) return null;
    const db = new Db(raw);
    if (!db.habits.length && !db.tasks.length) return null;
    const tds = iso(t), items = [];
    for (const h of db.on(t)) {
      const [hs, hr] = db.habit(h, t);
      const it = { id: h.id, name: h.name, time: h.time || '', minutes: h.dur || 0, goal: h.goal || '', done: db.prog(h, t) >= 1 - 1e-9, streak: hs, rate30: hr };
      if (Db.meas(h)) {
        const vals = [];
        for (let i = 6; i >= 0; i--) { const dd = iso(addD(t, -i)); vals.push((db.vals[dd] || {})[h.id] || 0); }
        it.type = h.type; it.unit = h.type === 'time' ? 'min' : (h.unit || ''); it.target = h.target;
        it.value = Math.round(((db.vals[tds] || {})[h.id] || 0) * 100) / 100;
        it.progress_pct = Math.round(100 * db.prog(h, t)); it.streak_threshold_pct = h.threshold || 100;
        it.last7_values = vals.map((v) => Math.round(v * 100) / 100);
      }
      const sp = (db.spent[tds] || {})['habit:' + h.id];
      if (sp) it.spent_minutes = Math.round(sp);
      if (h.why) it.why = String(h.why).slice(0, 200);
      if (h.share !== false) {
        const ns = [];
        for (let i = 0; i < 14 && ns.length < 5; i++) {
          const dd = iso(addD(t, -i));
          const n = (db.notes[dd] || {})[h.id];
          if (n) ns.push({ date: dd, note: n.slice(0, 300) });
        }
        if (ns.length) it.recent_notes = ns;
      }
      items.push(it);
    }
    const tasks = [];
    for (const k of db.tasks) {
      if (!db.occurs(k, t)) continue;
      const o = { id: k.id, title: k.title, time: k.start != null ? hm(k.start) : '', minutes: k.dur || 0, done: (db.tdone[tds] || []).includes(k.id) };
      const sp = (db.spent[tds] || {})['task:' + k.id];
      if (sp) o.spent_minutes = Math.round(sp);
      tasks.push(o);
    }
    const [done, total, score] = db.day(t);
    const y = addD(t, -1), [yd, yt] = db.day(y);
    const missed_y = db.on(y).filter((h) => !db.ok(h, y)).map((h) => h.name);
    let zero = 0, d = new Date(y.getTime()), first = db.first(t);
    while (d >= first) {
      const [, b, sc] = db.day(d);
      if (b && sc === 0) zero++;
      else if (b) break;
      d = addD(d, -1);
    }
    const r7 = db.rate(addD(t, -6), t), p7 = db.rate(addD(t, -13), addD(t, -7));
    const hab = items.slice().sort((a, b) => a.rate30 - b.rate30);
    const streak = db.streak(t);
    const MIL = [3, 7, 14, 21, 30, 60, 100, 180, 365];
    const jr = []; let budget = 2400;
    if (db.journal_share) {
      for (const k of Object.keys(db.journal).sort().reverse()) {
        if (k > tds || k < iso(addD(t, -14)) || !String(db.journal[k]).trim() || budget <= 0) continue;
        const txt = String(db.journal[k]).trim().replace(/\n{2,}/g, '\n').slice(0, Math.min(700, budget));
        budget -= txt.length; jr.push({ date: k, text: txt });
      }
    }
    const snap = {
      now: `${now.toDateString()} ${pad(now.getHours())}:${pad(now.getMinutes())}`, hour: now.getHours(),
      weekday: now.toDateString().slice(0, 3),
      today: { done, total, pct: total ? Math.round(100 * score / total) : 0, habits: items, tasks, free_slots: freeSlots(db, t, now) },
      all_habits: db.habits.filter((h) => !h.archived).map((h) => ({ id: h.id, name: h.name, time: h.time || '', minutes: h.dur || 0 })),
      verse: verseCtx(),
      rules: ((raw.settings && raw.settings.rules) || []).filter((r) => r && r.text).map((r) => ({ text: String(r.text).slice(0, 160), period: r.period || 'perm', since: r.start || '' })),
      yesterday: { done: yd, total: yt, missed: missed_y },
      streak, milestone_today: MIL.includes(streak) && done === total && total > 0, zero_days_in_a_row: zero,
      note_to_coach: 'recent_notes and journal are the user\'s own words',
      rate7: r7, rate7_previous_week: p7, rate30: db.rate(addD(t, -29), t), rate30_previous: db.rate(addD(t, -59), addD(t, -30)),
      correlations: db.correlations(t),
      weakest: hab.slice(0, 3).filter((h) => h.rate30 < 100).map((h) => h.name),
      strongest: hab.slice().reverse().slice(0, 3).map((h) => h.name),
      _items: items
    };
    if (jr.length) snap.journal = jr;
    return snap;
  }

  function dataBlock(snap) {
    const d = {};
    for (const k in snap) if (k[0] !== '_') d[k] = snap[k];
    d.streak_at_risk = !!(d.streak && d.today.done < d.today.total);
    if (ST.memory.length) d.coach_memory = ST.memory.slice(-25).map((m) => m.text);
    return 'DATA (JSON):\n' + JSON.stringify(d);
  }

  /* ------------------------------------------------------------------ prompts */
  const STYLE_TXT = {
    sermon: 'a warm, grounded pastoral preacher: speak with conviction and tenderness, structure the message in three movements (see where I am, hear the truth, act today). When the user\'s habits are faith-related (prayer, Bible reading, scripture memorization) you may quote Scripture: only verses you are certain of, short, with the reference, otherwise paraphrase and never invent a quotation. If the habits are not faith-related, keep a strong motivational tone without religious content.',
    coach: 'a direct, energetic performance coach: concrete, no fluff, celebrate wins, call out gaps clearly and assign one precise action.',
    gentle: 'a gentle, compassionate mentor: patient, affirming, small steps, never pressuring.',
    strict: 'a firm, disciplined mentor: high standards, honest and unsparing about gaps, but always respectful and aiming at the person\'s good.'
  };
  const KIND_TXT = {
    morning: 'MORNING message: greet, name today\'s plan (timed items first), pick ONE priority and one concrete challenge, mention the streak and what is at stake. If DATA.verse.due exists, invite the user to review that verse today (you may quote its text exactly as given in DATA).',
    evening: 'EVENING review: celebrate what was done (by name), correct what was missed with grace and truth, give one adjustment for tomorrow. If streak_at_risk or zero_days_in_a_row>=2 treat it as a gentle but serious wake-up and a comeback plan. If milestone_today is true, celebrate the milestone.',
    weekly: 'WEEKLY sermon: compare this week to the previous week (rate7 vs rate7_previous_week), name the strongest and weakest habits, give a commitment for the coming week.',
    monthly: 'MONTHLY retrospective: compare rate30 to rate30_previous, name what improved and what slipped, use DATA.correlations if present (always as correlation, never as proof of cause), recall DATA.coach_memory goals, and set ONE theme and ONE concrete commitment for the new month.',
    daily: 'A general sermon for today, adapted to where the user stands right now.',
    review: 'An honest progress review of right now, using the numbers.',
    encourage: 'Pure encouragement: the user needs courage today. Be specific about real progress in the data.',
    correct: 'Loving correction: name precisely what is slipping (use the data), without shame, and give a clear way back.',
    topic: 'A sermon on the topic requested by the user, tied to their real situation in the data.',
    nudge: 'A very short nudge (max 35 words) about a planned habit that has not been done yet. Warm, firm, specific.',
    examen: 'GUIDED EVENING EXAMEN (a prayerful/reflective review of the day, read aloud with silences). Five steps in this order: 1 Settle (breathing, presence), 2 Gratitude (name concrete good things found in DATA), 3 Review of the day (walk through what was done and missed, factual, no shame), 4 Grace and correction (own failings honestly and receive grace; invite prayer if the habits are faith-related), 5 Tomorrow (one concrete resolution tied to DATA).'
  };
  const PROPOSALS_TXT = ' Optionally include a "proposals" array (max 2) of concrete schedule changes, ONLY when clearly useful and grounded in DATA (a habit missed repeatedly -> move it to a free slot; a free slot + a stated goal -> create a task). Each item is one of: {"type":"create_task","title":str,"date":"YYYY-MM-DD","time":"HH:MM","dur":minutes,"why":short reason} | {"type":"move_task","task_id":<id from DATA>,"time":"HH:MM","date":"YYYY-MM-DD" (optional),"why":...} | {"type":"move_habit","habit_id":<id from DATA>,"time":"HH:MM","why":...} | {"type":"remember","text":str (max 140 chars: a durable goal, life context or lesson the user just told you; never health or sensitive details),"why":...} | {"type":"autopilot","date":"YYYY-MM-DD" (optional),"why":...} = a button that opens the automatic day planner; use it when the user asks to organize, plan, rearrange or catch up on their day, instead of listing many moves yourself. Use only ids that exist in DATA, prefer times inside today.free_slots, never invent ids. Use [] when nothing is needed.';
  const ROLE_TXT = {
    coach: '',
    planner: 'ROLE: Day Planner. Focus on time: free slots, overload, ordering of tasks, realistic durations. When the user wants to organize, catch up or rearrange, prefer the autopilot proposal; otherwise propose precise moves inside today.free_slots. Be brief and operational.',
    analyst: 'ROLE: Analyst. Focus on numbers and patterns: rates, trends, weakest/strongest habits, DATA.correlations (always say it is a correlation, mention sample sizes). Be precise, curious, never judgmental; suggest one experiment to test.',
    confidant: 'ROLE: Confidant. Listen first: reflect what you hear in one sentence, ask at most one open question, offer a small next step only if the user wants one. Do not push productivity. Offer to remember important goals or context with a remember proposal.',
    free: 'ROLE: Free mode. Ignore the habit-coach framing: be a normal, helpful, knowledgeable conversational assistant who can discuss anything (everyday questions, ideas, writing, learning, code, advice, small talk, philosophy, faith...). Answer the question that was asked, with as much depth as it deserves; you may use short paragraphs, lists and light markdown. Only mention the user\'s habits, tasks or DATA when the user brings them up or when it clearly helps. Do not steer the conversation back to productivity. Still never invent facts about the user\'s tracking, and keep the safety rules above.',
    architect: 'ROLE: Architect of the app. You help the user improve Present itself. You cannot change the app\'s code. You may only propose, as proposals the user must tap to accept: {"type":"ui_tweak","key":"accent"|"theme"|"density"|"grace"|"home_hide"|"home_show","value":str,"why":str} with accent in [coral,blue,green,purple,orange,teal,pink,indigo], theme in [auto,light,dark], density in [comfortable,compact], grace in [0,1,2], home_hide/home_show with a home section in [hero,coach,autopilot,next,habits,tasks,goal,challenges,journal,quote]; and {"type":"feature_request","title":str (max 70),"spec":str (a clear 2-5 sentence specification: problem, behavior, acceptance criteria),"why":str} which is saved to the user\'s improvement backlog for a developer. Ask one clarifying question when the idea is vague; be honest that new features need a developer.'
  };

  function langName(l) { return l === 'fr' ? 'French' : 'English'; }
  function resolveLang(lang) {
    const c = (S.coach && S.coach.lang) || 'auto';
    let l = c === 'fr' || c === 'en' ? c : (lang === 'fr' || lang === 'en' ? lang : 'fr');
    return l;
  }

  function systemPrompt(lang, kind, extra) {
    const c = S.coach, n = WORDS[c.length] || 350;
    let head = 'You are the personal habit coach inside the app "Present" (habit tracker + time blocker). You can see the user\'s tracking data in the DATA block; use only facts from it, never invent numbers or events. Persona: ' + (STYLE_TXT[c.style] || STYLE_TXT.sermon) + '\n'
      + 'Language: write in ' + langName(lang) + '. ' + (c.name ? 'Address the user as ' + c.name + '.' : '') + '\n'
      + 'Quote Scripture only from DATA.verse text or verses you are certain of, always with the reference. '
      + 'For measured habits (type count/time) DATA gives value, target, unit (time is in minutes), progress_pct and last7_values: be concrete (e.g. 5 of 10 pages, 45 of 120 minutes) and notice trends. '
      + 'spent_minutes is the real time measured by the user\'s timer: compare it with the planned minutes and encourage honest tracking. '
      + 'journal (when present in DATA) holds the user\'s own private journal entries of the last days, newest first: it is what they wrote about their day, so use it to understand context and mood, refer to it gently and briefly, never quote at length, never be judgmental. '
      + 'recent_notes are the user\'s own words about a habit: use them to personalize and show you listened, never expose them elsewhere, and do not repeat sensitive details unless they help. '
      + 'Never shame or insult. Correct with truth and grace. You are not a doctor or therapist: for health or mental-health topics give only general encouragement; '
      + 'if the user expresses despair or thoughts of self-harm, drop coaching, respond with compassion, and encourage reaching out to a trusted person or local emergency/crisis service.\n'
      + (kind && KIND_TXT[kind] ? KIND_TXT[kind] + '\n' : '')
      + (c.instruction ? 'Custom instruction: ' + c.instruction + '\n' : '');
    if ((kind === 'chat' || kind === 'plan') && ROLE_TXT[c.role]) head += '\n' + ROLE_TXT[c.role] + '\n';
    if (lang !== 'fr') head += 'Write clock times in 12-hour format with AM/PM (for example 9:30 PM), never in 24-hour format.\n';
    let tail;
    if (kind === 'plan') {
      tail = 'You review a day plan that the app already computed with a deterministic scheduler (PLAN block). You never invent tasks, ids or times of your own. Return ONLY a JSON object: {"summary": at most 45 words explaining the plan and what matters most today, grounded in DATA and PLAN, "notes": [{"id": <move id>, "note": max 14 words, why this block fits here}], "defer": [<move ids>] (tasks worth postponing to another day), "after": [{"id": <move id>, "time": "HH:MM"}]}. Use only ids present in PLAN.moves.';
    } else if (kind === 'chat') {
      const free = S.coach.role === 'free';
      tail = 'Return ONLY a JSON object: {"reply": conversational answer in ' + (free ? 'as many words as the question deserves (usually under 350), markdown allowed' : 'at most 120 words, plain text (light **bold** allowed)') + ', "proposals": []}.' + PROPOSALS_TXT;
    } else if (kind === 'nudge') {
      tail = 'Return ONLY a JSON object: {"notification": max 110 chars, "message": the nudge text}.';
    } else if (kind === 'examen') {
      tail = 'Return ONLY a JSON object: {"title": short title, "notification": push text max 110 chars, "message": 2 sentence chat intro, "steps": [{"title": max 5 words, "script": spoken text of this step (about ' + Math.max(50, Math.round(n / 5)) + ' words), "pause": seconds of silence after the step (10-60)}] (exactly 5 steps), "proposals": []}. Each script is read aloud by a text-to-speech voice: plain sentences, no markdown, no emojis, no lists, no URLs, second person, gentle pacing, invite silence ("take a moment...").' + PROPOSALS_TXT;
    } else {
      tail = 'Return ONLY a JSON object: {"title": short title (max 6 words), "notification": push text max 110 chars, "message": 2-3 sentence chat summary, "script": the full spoken text (about ' + n + ' words), "proposals": []}. The script is read aloud by a text-to-speech voice: plain sentences, no markdown, no emojis, no lists, no stage directions, no URLs, natural spoken rhythm with occasional short pauses ("..."), start by greeting, end with a clear closing line.' + PROPOSALS_TXT;
    }
    return head + tail + (extra || '');
  }

  /* ------------------------------------------------------------------ LLM */
  async function post(url, body, headers, timeout) {
    if (Bridge.ok) {
      const r = await Bridge.call('http', { url, method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body), timeout: timeout || 60000 }, (timeout || 60000) + 8000);
      return { status: r.status || 0, text: r.body || '', bin: r.base64 || '' };
    }
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout || 60000);
    try {
      const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body), signal: ctl.signal });
      return { status: r.status, text: await r.text(), bin: '' };
    } catch (e) {
      throw new Err('net', 'Fournisseur injoignable : ' + (e && e.message || e));
    } finally { clearTimeout(t); }
  }

  function statusErr(code, txt) {
    const m = { 401: 'Clé API refusée (401)', 403: 'Accès refusé (403)', 404: 'URL ou modèle introuvable (404)', 429: 'Limite ou quota atteint (429)' };
    return new Err('http_' + code, (m[code] || 'Erreur du fournisseur (' + code + ')') + ' — ' + String(txt || '').slice(0, 200));
  }

  /* Lit une réponse de chat : texte final, réflexion éventuelle, raison d'arrêt. */
  function readCompletion(j) {
    const ch = (j && j.choices && j.choices[0]) || {};
    const m = ch.message || {};
    let t = m.content;
    if (Array.isArray(t)) t = t.map((p) => (p && p.text) || '').join('');
    t = String(t == null ? '' : t).replace(/<think[\s\S]*?<\/think>/gi, '').replace(/<\/think>/gi, '').trim();
    return { text: t, think: String(m.reasoning_content || m.reasoning || '').trim(), fin: String(ch.finish_reason || '') };
  }

  async function llm(messages, maxTokens, timeout) {
    const key = secret().api_key;
    if (!key) throw new Err('no_key', 'Aucune clé API configurée');
    const base = String(S.llm.base_url || '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new Err('bad_url', 'URL de l\'API invalide');
    const budget = Math.max(1, maxTokens || 900);
    const body = { model: S.llm.model, messages, temperature: S.llm.temperature == null ? 0.8 : S.llm.temperature, max_tokens: budget };

    const call = async () => {
      let r = await post(base + '/chat/completions', body, { Authorization: 'Bearer ' + key }, timeout || 60000);
      if (r.status === 400) {                                 // modèles récents : max_completion_tokens, pas de temperature, pas de chat_template_kwargs
        let changed = false;
        if (/max_completion_tokens/.test(r.text) && body.max_tokens != null) { body.max_completion_tokens = body.max_tokens; delete body.max_tokens; changed = true; }
        if (/temperature/.test(r.text) && body.temperature != null) { delete body.temperature; changed = true; }
        if (/chat_template_kwargs/.test(r.text) && body.chat_template_kwargs != null) { delete body.chat_template_kwargs; changed = true; }
        if (changed) r = await post(base + '/chat/completions', body, { Authorization: 'Bearer ' + key }, timeout || 60000);
      }
      if (r.status < 200 || r.status >= 300) throw statusErr(r.status, r.text);
      let j;
      try { j = JSON.parse(r.text); } catch (e) { throw new Err('bad_json', 'Réponse du fournisseur illisible'); }
      return readCompletion(j);
    };

    let o = await call();
    /* Modèles de raisonnement (NVIDIA minimax, DeepSeek…) : la réflexion compte dans max_tokens et peut
       vider le contenu. On réessaie une fois avec plus de place et la réflexion coupée. */
    if (!o.text && (o.think || o.fin === 'length')) {
      const bigger = Math.max(budget * 4, 2048);
      if (body.max_completion_tokens != null && body.max_tokens == null) body.max_completion_tokens = bigger;
      else body.max_tokens = bigger;
      body.chat_template_kwargs = { thinking: false };
      o = await call();
    }
    if (!o.text) throw new Err('empty', 'Réponse vide du modèle' + (o.think ? ' (budget épuisé par la réflexion)' : (o.fin ? ' (' + o.fin + ')' : '')));
    return o.text;
  }

  function jsonFrom(text) {
    const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; } }
    return null;
  }

  /* ------------------------------------------------------------------ messages */
  function touch(m) { ST.seq++; m.seq = ST.seq; }
  function addMessage(kw) {
    const m = Object.assign({
      id: uid('m_', 10), ts: Date.now(), role: 'coach', type: 'chat', kind: '', title: '', text: '', script: '',
      status: 'ready', error: '', audio: null, steps: [], proposals: [], auto: false, read: false, notification: ''
    }, kw || {});
    touch(m); ST.messages.push(m);
    if (ST.messages.length > 300) ST.messages = ST.messages.slice(-300);
    save();
    return m;
  }
  function updateMessage(id, kw) {
    const m = ST.messages.find((x) => x.id === id);
    if (!m) return null;
    Object.assign(m, kw || {}); touch(m); save();
    return m;
  }
  function getMessages(after) {
    return { messages: clone(ST.messages.filter((m) => (m.seq || 0) > (after || 0))), seq: ST.seq, epoch: ST.epoch };
  }
  function markRead() {
    let n = 0;
    for (const m of ST.messages) if (m.role === 'coach' && !m.read) { m.read = true; touch(m); n++; }
    if (n) save();
  }
  function clearHistory() { ST.messages = []; ST.epoch++; save(); }

  function stateInfo() {
    const unread = ST.messages.filter((m) => m.role === 'coach' && !m.read && m.status !== 'generating').length;
    const busy = ST.messages.some((m) => m.status === 'generating' || m.status === 'tts');
    const last = ST.messages.slice().reverse().find((m) => m.role === 'coach' && m.status !== 'generating') || null;
    const vd = vdue(ST.verses, today());
    const info = publicSettings();
    return Object.assign(info, {
      memory: clone(ST.memory), backlog: clone(ST.backlog),
      verse_due: vd ? { id: vd.id, ref: vd.ref } : null,
      available: true, unread, busy, seq: ST.seq, epoch: ST.epoch,
      last: last ? { id: last.id, title: last.title, text: String(last.text || '').slice(0, 160), type: last.type, ts: last.ts, audio: !!last.audio } : null
    });
  }

  /* ------------------------------------------------------------------ propositions */
  const t12 = (tm) => { const h = parseInt(tm.slice(0, 2), 10); return `${h % 12 || 12}:${tm.slice(3)} ${h < 12 ? 'AM' : 'PM'}`; };
  const dayWord = (d, lang) => { const t = today(); if (d === t) return lang === 'fr' ? "aujourd'hui" : 'today'; if (d === iso(addD(new Date(), 1))) return lang === 'fr' ? 'demain' : 'tomorrow'; return d; };

  function cleanProposals(raw, lang) {
    if (!Array.isArray(raw)) return [];
    const db = new Db(data() || {});
    if (!db.habits.length && !db.tasks.length) return [];
    const hab = {}, tsk = {}, t0 = new Date(), tds = iso(t0), out = [];
    db.habits.forEach((h) => { hab[h.id] = h; });
    db.tasks.forEach((k) => { tsk[k.id] = k; });
    const vdate = (v) => { if (!isDate(String(v))) return null; const d = fromIso(String(v)); return d >= t0 && d <= addD(t0, 60) ? iso(d) : null; };
    const fr = lang === 'fr';
    for (const p of raw.slice(0, 2)) {
      if (!p || typeof p !== 'object') continue;
      const ty = p.type, tm = String(p.time || ''), why = String(p.why || '').slice(0, 140);
      if (ty === 'remember') {
        const txt = squash(p.text, 160);
        if (txt) out.push({ id: uid('p_', 6), type: ty, args: { text: txt }, label: (fr ? 'Retenir : %s' : 'Remember: %s').replace('%s', txt), why, status: 'pending' });
        continue;
      }
      if (ty === 'ui_tweak' && S.coach.role === 'architect') {
        const key = String(p.key || ''), val = String(p.value || '');
        const ok = { accent: ACCENTS, theme: ['auto', 'light', 'dark'], density: ['comfortable', 'compact'], grace: ['0', '1', '2'], home_hide: HOME_SECTIONS, home_show: HOME_SECTIONS };
        if ((ok[key] || []).includes(val)) out.push({ id: uid('p_', 6), type: ty, args: { key, value: val }, label: (fr ? 'Réglage : %s → %s' : 'Setting: %s → %s').replace('%s', key).replace('%s', val), why, status: 'pending' });
        continue;
      }
      if (ty === 'feature_request' && S.coach.role === 'architect') {
        const title = squash(p.title, 70), spec = String(p.spec || '').trim().slice(0, 900);
        if (title && spec) out.push({ id: uid('p_', 6), type: ty, args: { title, spec }, label: (fr ? 'Idée : %s' : 'Idea: %s').replace('%s', title), why, status: 'pending' });
        continue;
      }
      if (ty === 'autopilot') {
        const d = vdate(p.date) || tds;
        out.push({ id: uid('p_', 6), type: ty, args: { date: d }, label: (fr ? "Ouvrir l'autopilote — %s" : 'Open autopilot — %s').replace('%s', dayWord(d, lang)), why, status: 'pending' });
        continue;
      }
      if (!TIME_RE.test(tm)) continue;
      let args, label;
      if (ty === 'create_task') {
        const title = squash(p.title, 80);
        if (!title) continue;
        const d = vdate(p.date) || tds, dur = clamp(Math.round(Number(p.dur) || 30), 5, 720);
        args = { title, date: d, time: tm, dur };
        label = (fr ? 'Créer « %s » %s à %s (%s min)' : 'Create “%s” %s at %s (%s min)').replace('%s', title).replace('%s', dayWord(d, lang)).replace('%s', fr ? tm : t12(tm)).replace('%s', dur);
      } else if (ty === 'move_task' && tsk[p.task_id]) {
        const k = tsk[p.task_id];
        args = { task_id: k.id, time: tm };
        const d = vdate(p.date);
        if (d && ((k.repeat || {}).type || 'none') === 'none') args.date = d;
        label = (fr ? 'Déplacer « %s » à %s' : 'Move “%s” to %s').replace('%s', k.title).replace('%s', fr ? tm : t12(tm)) + (args.date ? ' (' + dayWord(args.date, lang) + ')' : '');
      } else if (ty === 'move_habit' && hab[p.habit_id]) {
        const h = hab[p.habit_id];
        args = { habit_id: h.id, time: tm };
        label = (fr ? "Déplacer l'habitude « %s » à %s" : 'Move habit “%s” to %s').replace('%s', h.name).replace('%s', fr ? tm : t12(tm));
      } else continue;
      out.push({ id: uid('p_', 6), type: ty, args, label, why, status: 'pending' });
    }
    return out;
  }

  function cleanSteps(raw) {
    const out = [];
    for (const s of (Array.isArray(raw) ? raw : []).slice(0, 7)) {
      if (!s || typeof s !== 'object' || !String(s.script || '').trim()) continue;
      let pause = parseInt(s.pause, 10); if (!isFinite(pause)) pause = 20;
      out.push({ title: String(s.title || '').slice(0, 60), script: String(s.script).trim().slice(0, 3000), pause: clamp(pause, 0, 90), audio: null });
    }
    return out;
  }

  /* ------------------------------------------------------------------ voix / audio */
  function cleanTts(t) {
    return String(t || '')
      .replace(/https?:\/\/\S+/g, '').replace(/[*_#`>~|]+/g, '')
      .replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F\u200D]/gu, '')
      .replace(/\s*\n\s*/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 7000);
  }
  function chunks(text, n) {
    n = n || 3500;
    const out = []; let cur = '';
    for (let sent of String(text).split(/(?<=[.!?…])\s+|\n+/)) {
      if (cur && cur.length + sent.length + 1 > n) { out.push(cur); cur = ''; }
      while (sent.length > n) { out.push(sent.slice(0, n)); sent = sent.slice(n); }
      cur = (cur + ' ' + sent).trim();
    }
    if (cur) out.push(cur);
    return out;
  }
  function voiceMeta(id) { return voiceList().find((v) => v.id === id) || null; }
  function talkVoice(lang, voice) {
    if (voice && voiceMeta(voice)) return voice;
    if (S.tts.talk_voice && voiceMeta(S.tts.talk_voice)) return S.tts.talk_voice;
    const l = lang === 'en' ? 'en' : 'fr';
    const v = voiceList().filter((x) => x.lang === l)[0];
    return v ? v.id : S.tts.voice || 'device';
  }
  function provider() { const p = S.tts.provider || 'device'; return p === 'edge' ? 'edge' : p; }

  /* Voix Google (gratuite, sans clé) : 200 caractères par requête au maximum. */
  const GTTS = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=';

  function voiceLang() {
    const c = (S.coach && S.coach.lang) || 'auto';
    if (c === 'fr' || c === 'en') return c;
    return ST.lang === 'en' ? 'en' : 'fr';
  }

  async function googleTts(text, lang) {
    const l = String(lang || 'fr').slice(0, 2) === 'en' ? 'en' : 'fr';
    const list = chunks(text, 180);
    if (!list.length) throw new Err('tts_fail', 'Texte vide');
    const urls = list.map((c) => GTTS + l + '&q=' + encodeURIComponent(c));
    const r = await Bridge.call('mp3join', { urls }, 120000);
    if (r && r.error) throw new Err('tts_fail', String(r.error));
    if (!r || !r.url) throw new Err('tts_fail', 'Audio vide');
    return { file: r.file || '', url: r.url, dur: Math.round(r.dur || 0), voice: 'google:' + l };
  }

  /* Mes voix ElevenLabs : liste du compte (GET /v1/voices). */
  async function elevenVoices() {
    const key = secret().eleven_api_key;
    if (!key) throw new Err('no_key', 'Clé ElevenLabs manquante');
    const r = await Bridge.call('http', {
      url: (S.tts.eleven_base || 'https://api.elevenlabs.io').replace(/\/+$/, '') + '/v1/voices',
      method: 'GET', headers: { 'xi-api-key': key }, timeout: 20000
    }, 30000);
    if (r && r.error) throw new Err('tts_fail', String(r.error));
    if (!r || r.status !== 200) throw new Err('tts_fail', 'ElevenLabs (' + (r && r.status) + ')');
    let j = {};
    try { j = JSON.parse(r.body || '{}'); } catch (e) { j = {}; }
    return (Array.isArray(j.voices) ? j.voices : []).slice(0, 40).map((v) => ({
      id: String(v.voice_id || '').slice(0, 60),
      name: String(v.name || 'Voix').slice(0, 60),
      lang: String(((v.labels || {}).language) || '').slice(0, 20)
    })).filter((v) => v.id);
  }

  async function synth(text, voice, opts) {
    opts = opts || {};
    const prov = opts.provider || provider();
    const clean = cleanTts(text);
    if (!clean) throw new Err('empty', 'Texte vide');
    if (prov === 'off') throw new Err('tts_fail', 'Audio désactivé');
    const rate = opts.rate == null ? S.tts.rate : opts.rate;
    if (prov === 'edge') {
      // 1. voix Google : gratuite, sans clé, marche sans moteur vocal sur le téléphone
      let why;
      try { return await googleTts(clean, voiceLang()); } catch (e) { why = e.msg || e.message || String(e); }
      // 2. voix neuronales Edge directement depuis la page (si le service l'accepte encore)
      const E = window.EdgeTTS;
      try {
        if (!E || !E.ok()) throw new Err('tts_fail', 'Edge indisponible');
        const url = await E.synth({ text: clean.slice(0, 3000), voice: voice || S.tts.voice, lang: (S.coach && S.coach.lang === 'fr') ? 'fr-FR' : (S.coach && S.coach.lang === 'en' ? 'en-US' : ''), rate });
        return { file: '', url, dur: 0, voice: voice || S.tts.voice };
      } catch (e) { /* on tente la voix du téléphone */ }
      // 3. voix du téléphone
      const r = await Bridge.call('tts', { text: clean, voice: voice || S.tts.voice, rate }, 120000);
      if (r.error) throw new Err('tts_fail', why + ' / ' + r.error);
      if (!r.url) throw new Err('tts_fail', 'Audio indisponible');
      return { file: r.file, url: r.url, dur: Math.round(r.dur || 0), voice: voice || S.tts.voice };
    }
    if (prov === 'device') {
      try {
        const r = await Bridge.call('tts', { text: clean, voice: voice || S.tts.voice, rate }, 120000);
        if (r.error) throw new Err('tts_fail', r.error);
        if (!r.url) throw new Err('tts_fail', 'Audio indisponible');
        return { file: r.file, url: r.url, dur: Math.round(r.dur || 0), voice: voice || S.tts.voice };
      } catch (e) {
        if (!S.tts.fallback) throw e;
        return await googleTts(clean, voiceLang());
      }
    }
    const sec = secret();
    const ext = 'mp3';
    let url, headers, body;
    if (prov === 'openai') {
      const key = sec.tts_api_key || sec.api_key;
      if (!key) throw new Err('no_key', 'Clé API TTS manquante');
      url = (S.tts.base_url || S.llm.base_url).replace(/\/+$/, '') + '/audio/speech';
      headers = { Authorization: 'Bearer ' + key };
      body = { model: S.tts.openai_model, voice: S.tts.openai_voice, input: clean, response_format: 'mp3' };
    } else {
      const key = sec.eleven_api_key;
      if (!key) throw new Err('no_key', 'Clé ElevenLabs manquante');
      url = S.tts.eleven_base.replace(/\/+$/, '') + '/v1/text-to-speech/' + encodeURIComponent(S.tts.eleven_voice) + '?output_format=mp3_44100_64';
      headers = { 'xi-api-key': key, Accept: 'audio/mpeg' };
      body = { text: clean, model_id: S.tts.eleven_model, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3 } };
    }
    const r = await Bridge.call('netfile', { url, method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) }, 150000);
    if (r.error) throw new Err('tts_fail', r.error);
    if (!r.url) throw new Err('tts_fail', 'Audio vide');
    return { file: r.file, url: r.url, dur: 0, voice: prov + ':' + (prov === 'openai' ? S.tts.openai_voice : S.tts.eleven_voice) };
  }

  async function makeAudio(base, script, lang, rate) {
    if (!script) return null;
    const prov = provider();
    if (prov === 'off') return null;
    const voice = S.tts.voice || defaultVoice();
    try {
      return await synth(script, voice, { rate });
    } catch (e) {
      if (!S.tts.fallback) throw e;
      return await synth(script, voice, { rate, provider: 'device' });
    }
  }

  async function preview(voice, lang) {
    const v = voiceMeta(voice) || voiceMeta(S.tts.voice) || { lang: 'fr' };
    const l = lang === 'en' || lang === 'fr' ? lang : (v.lang || 'fr');
    const txt = l === 'fr' ? 'Bonjour. Je suis ton coach. Ensemble, nous allons rester fidèles, un jour à la fois.' : 'Hello. I am your coach. Together, we will stay faithful, one day at a time.';
    const a = await synth(txt, v.id, { rate: 0 });
    return a.url;
  }

  async function speak(text, lang, voice) {
    const clean = cleanTts(text).slice(0, 1200);
    if (!clean) throw new Err('empty', 'Texte vide');
    const a = await synth(clean, talkVoice(lang, voice), { rate: S.tts.talk_rate || 0 });
    return a.url;
  }

  function notify(title, body) {
    if (!Bridge.ok) return;
    Bridge.call('notify', { title: String(title || 'Coach').slice(0, 80), body: String(body || '').slice(0, 200) }, 5000).catch(() => {});
  }

  /* ------------------------------------------------------------------ chat */
  function replyContext(user) {
    const idx = ST.messages.findIndex((m) => m.id === user.id);
    const before = idx < 0 ? ST.messages.slice() : ST.messages.slice(0, idx);
    const free = S.coach.role === 'free';
    return before.filter((m) => (m.type === 'chat' || m.type === 'sermon') && m.status === 'ready').slice(-(free ? 30 : 12));
  }

  async function replyTo(user, lang, voice) {
    lang = resolveLang(lang);
    const snap = snapshot();
    let sys = systemPrompt(lang, 'chat', voice ? ' VOICE CONVERSATION: the reply is spoken aloud. At most 2 short sentences (3 in free mode), no markdown, no lists, no emojis, no digits-with-colons clock times (say them in words). If you propose a change, name it in the sentence and ask for a yes/no.' : '');
    sys += '\n' + (snap && snap.today ? dataBlock(snap) : 'DATA: no tracking data yet');
    const msgs = [{ role: 'system', content: sys }];
    for (const m of replyContext(user)) msgs.push({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.text || m.title || '').slice(0, 1200) });
    msgs.push({ role: 'user', content: String(user.text || '') });
    const free = S.coach.role === 'free';
    let out;
    try { out = await llm(msgs, free && !voice ? 1100 : 700); }
    catch (e) { updateMessage(user.id, { error: e.msg || String(e) }); throw e; }
    updateMessage(user.id, { error: '' });
    const j = jsonFrom(out);
    let reply;
    if (j && typeof j.reply === 'string') reply = addMessage({ role: 'coach', type: 'chat', text: j.reply.trim(), proposals: cleanProposals(j.proposals, lang) });
    else reply = addMessage({ role: 'coach', type: 'chat', text: out });
    if (voice) { try { reply.audio = await makeAudio(reply.id, reply.text, lang, S.tts.talk_rate || 0); updateMessage(reply.id, { audio: reply.audio }); } catch (e) { /* texte seul */ } }
    return placeReply(user.id, reply);
  }

  function placeReply(uidIn, reply) {
    const ms = ST.messages;
    const ui = ms.findIndex((m) => m.id === uidIn), ri = ms.findIndex((m) => m.id === reply.id);
    if (ui < 0 || ri < 0 || ri === ui + 1) return reply;
    const [m] = ms.splice(ri, 1);
    m.ts = ms[ui].ts + 1;
    ms.splice(ui + 1, 0, m);
    touch(m); save();
    return m;
  }

  async function chat(text, lang, voice) {
    text = String(text || '').trim().slice(0, 2000);
    if (!text) throw new Err('empty', 'Message vide');
    if (!configured()) throw new Err('no_key', 'Aucune clé API configurée');
    const user = addMessage({ role: 'user', type: 'chat', text, read: true });
    return replyTo(user, lang, !!voice);
  }

  function replyIds(idx) {
    const out = [];
    for (let j = idx + 1; j < ST.messages.length; j++) {
      const m = ST.messages[j];
      if (m.role === 'user') break;
      if (m.role === 'coach' && m.type === 'chat') out.push(j);
    }
    return out;
  }
  function dropIdx(list) {
    for (const j of [...new Set(list)].sort((a, b) => b - a)) ST.messages.splice(j, 1);
  }
  function bumpEpoch() { ST.epoch++; ST.seq++; }

  async function editMessage(id, text, lang) {
    text = String(text || '').trim().slice(0, 2000);
    if (!text) throw new Err('empty', 'Message vide');
    if (!configured()) throw new Err('no_key', 'Aucune clé API configurée');
    const idx = ST.messages.findIndex((m) => m.id === id && m.role === 'user');
    if (idx < 0) throw new Err('not_found', 'Message introuvable');
    dropIdx(replyIds(idx));
    const user = ST.messages[idx];
    user.text = text; user.error = ''; user.updatedAt = new Date().toISOString().slice(0, 19);
    bumpEpoch(); touch(user); save();
    return replyTo(clone(user), lang || 'fr');
  }

  function deleteMessage(id) {
    const idx = ST.messages.findIndex((m) => m.id === id);
    if (idx < 0) return false;
    const drop = ST.messages[idx].role === 'user' ? [idx].concat(replyIds(idx)) : [idx];
    dropIdx(drop); bumpEpoch(); save();
    return true;
  }

  async function rerunMessage(id, lang) {
    if (!configured()) throw new Err('no_key', 'Aucune clé API configurée');
    let idx = ST.messages.findIndex((m) => m.id === id);
    if (idx < 0) throw new Err('not_found', 'Message introuvable');
    if (ST.messages[idx].role !== 'user') {
      let found = -1;
      for (let j = idx - 1; j >= 0; j--) if (ST.messages[j].role === 'user' && ST.messages[j].type === 'chat') { found = j; break; }
      if (found < 0) throw new Err('not_found', 'Message utilisateur associé introuvable');
      idx = found;
    }
    dropIdx(replyIds(idx)); bumpEpoch(); save();
    return replyTo(clone(ST.messages[idx]), lang || 'fr');
  }

  /* ------------------------------------------------------------------ sermons */
  async function runSermon(mid, kind, lang, topic, auto, audio) {
    try {
      lang = resolveLang(lang);
      const snap = snapshot();
      if (!snap) throw new Err('nodata', 'Pas encore de données de suivi');
      const extra = topic ? '\nTopic requested by the user: ' + topic.slice(0, 200) : '';
      const out = await llm([{ role: 'system', content: systemPrompt(lang, kind || 'daily', extra) }, { role: 'user', content: dataBlock(snap) }], kind === 'examen' ? 2800 : 1800, 120000);
      const j = jsonFrom(out) || { script: out, message: String(out).slice(0, 240), title: '' };
      const props = cleanProposals(j.proposals, lang);
      let steps = kind === 'examen' ? cleanSteps(j.steps) : [];
      if (kind === 'examen' && !steps.length) steps = cleanSteps([{ title: 'Examen', script: j.script || out, pause: 20 }]);
      const script = steps.length ? steps.map((x) => x.script).join('\n\n') : String(j.script || j.message || out).trim();
      updateMessage(mid, {
        title: String(j.title || '').slice(0, 60), text: String(j.message || script.slice(0, 240)).trim(),
        script, steps, proposals: props, notification: String(j.notification || '').slice(0, 140),
        status: audio ? 'tts' : 'ready'
      });
      if (audio && provider() !== 'off') {
        try {
          if (steps.length) {
            for (let i = 0; i < steps.length; i++) {
              steps[i].audio = await makeAudio(`${mid}-${i}`, steps[i].script, lang);
              updateMessage(mid, { steps: clone(steps) });
            }
            updateMessage(mid, { status: 'ready' });
          } else {
            const a = await makeAudio(mid, script, lang);
            updateMessage(mid, { audio: a, status: 'ready' });
          }
        } catch (e) {
          updateMessage(mid, { status: 'ready', error: 'Audio indisponible : ' + (e.msg || e), steps: clone(steps) });
        }
      } else updateMessage(mid, { status: 'ready' });
      if (auto) {
        const m = ST.messages.find((x) => x.id === mid);
        if (m) notify(m.title || 'Coach', m.notification || String(m.text || '').slice(0, 110));
      }
    } catch (e) {
      updateMessage(mid, { status: 'error', error: e.msg || String(e) });
    }
  }

  function createSermon(kind, lang, topic, auto, audio) {
    if (!configured()) throw new Err('no_key', 'Aucune clé API configurée');
    const m = addMessage({ type: 'sermon', kind: kind || 'daily', status: 'generating', auto: !!auto, title: '', text: '' });
    runSermon(m.id, kind, lang, topic, auto, audio !== false);
    return m;
  }

  async function regenAudio(mid) {
    const m = ST.messages.find((x) => x.id === mid);
    if (!m || !m.script) throw new Err('nodata', 'Rien à lire pour ce message');
    updateMessage(mid, { status: 'tts', error: '' });
    const lang = /[éèàçêôû]/.test(m.script) ? 'fr' : 'en';
    try {
      const steps = clone(m.steps || []);
      if (steps.length) {
        for (let i = 0; i < steps.length; i++) {
          if (!steps[i].audio || !steps[i].audio.file) { steps[i].audio = await makeAudio(`${mid}-${i}`, steps[i].script, lang); updateMessage(mid, { steps: clone(steps) }); }
        }
        updateMessage(mid, { status: 'ready', error: '' });
      } else {
        const a = await makeAudio(mid, m.script, lang);
        updateMessage(mid, { audio: a, status: 'ready', error: '' });
      }
    } catch (e) {
      updateMessage(mid, { status: 'ready', error: 'Audio indisponible : ' + (e.msg || e) });
    }
  }

  async function runNudge(lang, names) {
    let j;
    try {
      const snap = snapshot();
      const out = await llm([{ role: 'system', content: systemPrompt(resolveLang(lang), 'nudge') },
        { role: 'user', content: (snap && snap.today ? dataBlock(snap) : 'DATA: no tracking data yet') + '\nPending timed habits now: ' + names.join(', ') }], 200, 45000);
      j = jsonFrom(out) || { message: out, notification: String(out).slice(0, 110) };
    } catch (e) {
      j = { message: (lang === 'fr' ? 'Il est temps : ' : 'Time for: ') + names.join(', ') };
    }
    const msg = addMessage({ type: 'nudge', kind: 'nudge', text: String(j.message || '').slice(0, 300), auto: true });
    notify('Coach', String(j.notification || j.message || '').slice(0, 110));
    return msg;
  }

  /* ------------------------------------------------------------------ planificateur */
  function inQuiet(now) {
    const q = S.auto.quiet, a = mins(q.from), b = mins(q.to), n = now.getHours() * 60 + now.getMinutes();
    return a <= b ? (n >= a && n < b) : (n >= a || n < b);
  }
  function examenTime() {
    const t = S.auto.examen.time;
    if (t) return t;
    const raw = data();
    const hs = (raw && raw.habits) || [];
    const h = hs.find((x) => !x.archived && (x.pillar === 'examen_obedient' || /exam/i.test(x.name || '')));
    return h ? (h.time || '21:30') : null;
  }

  let ticking = false;
  async function tick(now) {
    if (ticking) return null;
    now = now || new Date();
    const a = S.auto;
    if (!a.enabled || !configured() || inQuiet(now)) return null;
    ticking = true;
    try {
      const tds = iso(now), n = now.getHours() * 60 + now.getMinutes();
      const runs = (ST.runs[tds] = ST.runs[tds] || []);
      for (const k of Object.keys(ST.runs)) if (k < iso(addD(now, -3))) delete ST.runs[k];
      if (runs.filter((r) => !r.startsWith('nudge:')).length >= a.max_per_day) return null;
      let recent = false;
      if (ST.last_sermon) { try { recent = (now - new Date(ST.last_sermon)) < 45 * 60000; } catch (e) { recent = false; } }
      const sched = [
        ['morning', a.morning.on, a.morning.time], ['evening', a.evening.on, a.evening.time],
        ['examen', a.examen.on, examenTime()],
        ['weekly', a.weekly.on && wd(now) === a.weekly.day, a.weekly.time],
        ['monthly', a.monthly.on && now.getDate() === a.monthly.day, a.monthly.time]
      ];
      let todo = null;
      if (!recent) for (const [kind, on, tm] of sched) {
        if (!on || !tm || runs.includes(kind)) continue;
        const t = mins(tm);
        if (n >= t && n < t + 120) { todo = kind; break; }
      }
      if (todo) {
        runs.push(todo); ST.last_sermon = now.toISOString(); save();
        createSermon(todo, ST.lang || 'fr', '', true, a.audio);
        return todo;
      }
      const nd = a.nudges;
      if (nd.on) {
        const snap = snapshot(now);
        if (snap && snap._items) {
          const pending = snap._items.filter((i) => i.time && !i.done && n >= mins(i.time) + nd.grace && !runs.includes('nudge:' + i.name));
          const last = Math.max(0, ...ST.messages.filter((m) => m.type === 'nudge').map((m) => m.ts));
          if (pending.length && Date.now() - last > 90 * 60000 && n - mins(pending[0].time) < 360) {
            const names = pending.slice(0, 3).map((p) => p.name);
            ST.runs[tds] = runs.concat(pending.map((p) => 'nudge:' + p.name), ['nudge']);
            save();
            await runNudge(ST.lang || 'fr', names);
            return 'nudge';
          }
        }
      }
      return null;
    } finally { ticking = false; }
  }

  /* ------------------------------------------------------------------ versets */
  const VERSE_BANK = [
    { id: 'jn3-16', ref: { fr: 'Jean 3:16', en: 'John 3:16' }, fr: "Car Dieu a tant aimé le monde qu'il a donné son Fils unique, afin que quiconque croit en lui ne périsse point, mais qu'il ait la vie éternelle.", en: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.' },
    { id: 'ps23-1', ref: { fr: 'Psaume 23:1', en: 'Psalm 23:1' }, fr: "L'Éternel est mon berger: je ne manquerai de rien.", en: 'The LORD is my shepherd; I shall not want.' },
    { id: 'php4-13', ref: { fr: 'Philippiens 4:13', en: 'Philippians 4:13' }, fr: 'Je puis tout par celui qui me fortifie.', en: 'I can do all things through Christ which strengtheneth me.' },
    { id: 'pr3-5', ref: { fr: 'Proverbes 3:5-6', en: 'Proverbs 3:5-6' }, fr: "Confie-toi en l'Éternel de tout ton cœur, et ne t'appuie pas sur ta sagesse; reconnais-le dans toutes tes voies, et il aplanira tes sentiers.", en: 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.' },
    { id: 'jos1-9', ref: { fr: 'Josué 1:9', en: 'Joshua 1:9' }, fr: "Ne t'ai-je pas donné cet ordre: Fortifie-toi et prends courage? Ne t'effraie point et ne t'épouvante point, car l'Éternel, ton Dieu, est avec toi dans tout ce que tu entreprendras.", en: 'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.' },
    { id: 'is41-10', ref: { fr: 'Ésaïe 41:10', en: 'Isaiah 41:10' }, fr: 'Ne crains rien, car je suis avec toi; ne promène pas des regards inquiets, car je suis ton Dieu; je te fortifie, je viens à ton secours, je te soutiens de ma droite triomphante.', en: 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.' },
    { id: 'rm8-28', ref: { fr: 'Romains 8:28', en: 'Romans 8:28' }, fr: 'Nous savons, du reste, que toutes choses concourent au bien de ceux qui aiment Dieu, de ceux qui sont appelés selon son dessein.', en: 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.' },
    { id: 'mt6-33', ref: { fr: 'Matthieu 6:33', en: 'Matthew 6:33' }, fr: 'Cherchez premièrement le royaume et la justice de Dieu; et toutes ces choses vous seront données par-dessus.', en: 'But seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.' },
    { id: 'ga6-9', ref: { fr: 'Galates 6:9', en: 'Galatians 6:9' }, fr: 'Ne nous lassons pas de faire le bien; car nous moissonnerons au temps convenable, si nous ne nous relâchons pas.', en: 'And let us not be weary in well doing: for in due season we shall reap, if we faint not.' },
    { id: '2ti1-7', ref: { fr: '2 Timothée 1:7', en: '2 Timothy 1:7' }, fr: "Car ce n'est pas un esprit de timidité que Dieu nous a donné, mais un esprit de force, d'amour et de sagesse.", en: 'For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.' },
    { id: 'ps46-1', ref: { fr: 'Psaume 46:2', en: 'Psalm 46:1' }, fr: 'Dieu est pour nous un refuge et un appui, un secours qui ne manque jamais dans les détresses.', en: 'God is our refuge and strength, a very present help in trouble.' },
    { id: 'ps119-105', ref: { fr: 'Psaume 119:105', en: 'Psalm 119:105' }, fr: 'Ta parole est une lampe à mes pieds, et une lumière sur mon sentier.', en: 'Thy word is a lamp unto my feet, and a light unto my path.' },
    { id: 'heb11-1', ref: { fr: 'Hébreux 11:1', en: 'Hebrews 11:1' }, fr: "Or la foi est une ferme assurance des choses qu'on espère, une démonstration de celles qu'on ne voit pas.", en: 'Now faith is the substance of things hoped for, the evidence of things not seen.' }
  ];

  function versesInfo() {
    const vs = clone(ST.verses), t = today();
    const have = vs.filter((v) => v.bank).map((v) => v.bank);
    return {
      verses: vs, due: vdue(vs, t), today: t, intervals: LEITNER.slice(),
      bank: VERSE_BANK.map((b) => Object.assign({}, b, { added: have.includes(b.id) }))
    };
  }
  function verseAdd(ref, text, lang, bank) {
    lang = lang === 'en' ? 'en' : 'fr';
    if (bank) {
      const b = VERSE_BANK.find((x) => x.id === bank);
      if (!b) throw new Err('nodata', 'Verset inconnu');
      ref = b.ref[lang]; text = b[lang];
    }
    ref = String(ref || '').trim().slice(0, 60);
    text = squash(text, 1200);
    if (!ref || text.length < 5) throw new Err('bad_verse', 'Référence et texte requis');
    const ex = ST.verses.find((v) => v.ref === ref && v.lang === lang);
    if (ex) return ex;
    const v = { id: uid('v_', 8), ref, text, lang, bank: bank || null, added: today(), box: 0, due: today(), reviews: 0, last: '', mastered: false };
    ST.verses.push(v); save();
    return v;
  }
  function verseReview(id, result) {
    if (!['ok', 'hard', 'fail'].includes(result)) throw new Err('bad_status', 'Résultat invalide');
    const v = ST.verses.find((x) => x.id === id);
    if (!v) throw new Err('nodata', 'Verset introuvable');
    const t = new Date();
    v.box = result === 'ok' ? Math.min(5, v.box + 1) : (result === 'hard' ? v.box : 0);
    v.due = iso(addD(t, result === 'fail' ? 1 : LEITNER[Math.min(v.box, 5)]));
    v.reviews++; v.last = iso(t);
    v.mastered = v.box >= 5 && result === 'ok' && v.reviews >= 6;
    save();
    return clone(v);
  }
  function verseDelete(id) { ST.verses = ST.verses.filter((v) => v.id !== id); save(); }
  async function verseAudio(id) {
    const v = ST.verses.find((x) => x.id === id);
    if (!v) throw new Err('nodata', 'Verset introuvable');
    if (provider() === 'off') throw new Err('tts_fail', 'Audio désactivé');
    const a = await synth(`${v.ref}. ... ${v.text}`, S.tts.voice, { rate: -10 });
    return a.url;
  }

  /* ------------------------------------------------------------------ autopilote (revue du plan) */
  async function reviewPlan(pl, lang) {
    if (!configured()) throw new Err('no_key', 'Aucune clé API configurée');
    lang = resolveLang(lang || 'fr');
    const moves = (pl.moves || []).filter((m) => m && typeof m === 'object' && m.id).slice(0, 12);
    if (!moves.length) throw new Err('empty', 'Plan vide');
    const ids = moves.map((m) => String(m.id));
    const plan = {
      date: String(pl.date || '').slice(0, 10), now: String(pl.now || '').slice(0, 5), day_window: pl.window, free_minutes_after: pl.free_after,
      moves: moves.map((m) => ({ id: String(m.id), title: String(m.title || '').slice(0, 80), reason: String(m.reason || '').slice(0, 20), from: String(m.from || '').slice(0, 5), to: String(m.to || '').slice(0, 5), minutes: m.dur })),
      could_not_place: (pl.unplaced || []).slice(0, 6).map((u) => String(u).slice(0, 80))
    };
    const note = squash(pl.note, 300);
    const snap = snapshot();
    const out = await llm([
      { role: 'system', content: systemPrompt(lang, 'plan') + '\n' + (snap && snap.today ? dataBlock(snap) : 'DATA: no tracking data yet') },
      { role: 'user', content: 'PLAN (JSON):\n' + JSON.stringify(plan) + (note ? '\nUSER NOTE (their own words about today): ' + note : '') }
    ], 700, 90000);
    const j = jsonFrom(out);
    if (!j || typeof j !== 'object') throw new Err('bad_json', 'Réponse du coach illisible');
    const notes = {}, after = {}, defer = [];
    for (const n of (j.notes || []).slice(0, 12)) if (n && ids.includes(String(n.id)) && typeof n.note === 'string') notes[String(n.id)] = n.note.trim().slice(0, 120);
    for (const i of (j.defer || []).slice(0, 6)) if (ids.includes(String(i))) defer.push(String(i));
    for (const a of (j.after || []).slice(0, 12)) if (a && ids.includes(String(a.id)) && TIME_RE.test(String(a.time || ''))) after[String(a.id)] = String(a.time);
    return { summary: String(j.summary || '').trim().slice(0, 400), notes, defer, after };
  }

  /* ------------------------------------------------------------------ test de connexion */
  async function selftest() {
    const res = { llm: { ok: false, msg: '' }, tts: { ok: false, msg: '' } };
    try {
      const out = await llm([{ role: 'user', content: 'Reply with the single word: OK' }], 800, 60000);
      res.llm = { ok: true, msg: out.slice(0, 40) };
    } catch (e) { res.llm.msg = e.msg || String(e); }
    if (provider() === 'off') res.tts = { ok: true, msg: 'audio désactivé' };
    else {
      try { await synth('Test.', S.tts.voice, { rate: 0 }); res.tts = { ok: true, msg: provider() === 'device' ? 'voix de l’appareil : OK' : provider() === 'edge' ? 'voix en ligne : OK' : 'voix du fournisseur : OK' }; }
      catch (e) { res.tts.msg = e.msg || String(e); }
    }
    return res;
  }

  /* ------------------------------------------------------------------ API */
  function parse(url) {
    const q = {};
    const p = String(url).split('#')[0];
    const i = p.indexOf('?');
    const path = i < 0 ? p : p.slice(0, i);
    if (i >= 0) for (const kv of p.slice(i + 1).split('&')) {
      if (!kv) continue;
      const [k, v] = kv.split('=');
      q[decodeURIComponent(k)] = decodeURIComponent(v || '');
    }
    return { path: path.replace(/^\.?\//, '/').replace(/^\/+/, '/'), q };
  }

  async function handle(method, rawUrl, body) {
    const { path, q } = parse(rawUrl);
    load();
    if (q.lang === 'fr' || q.lang === 'en') ST.lang = q.lang;
    if (path === '/api/db' || path === '/api/etag') {
      if (!DB.loaded) loadDb();
      if (method === 'GET') {
        if (path === '/api/etag') return { status: 200, json: { etag: DB.etag } };
        return { status: 200, json: { exists: DB.exists, etag: DB.etag, db: DB.exists ? DB.data : null } };
      }
      if (method === 'PUT') {
        const d = body && body.data;
        if (!d || typeof d !== 'object' || !Array.isArray(d.habits)) return { status: 400, json: { error: 'corps invalide' } };
        const ifMatch = (body && body.__ifMatch) || 'none';
        if (ifMatch !== DB.etag) return { status: 409, json: { error: 'db.json a changé', etag: DB.etag, db: DB.data } };
        const etag = writeDb(d);
        return { status: 200, json: { etag, rev: DB.data.rev, updatedAt: DB.data.updatedAt } };
      }
      return { status: 405, json: { error: 'méthode' } };
    }
    if (!path.startsWith('/api/coach/')) return { status: 404, json: { error: 'inconnu' } };

    const sub = path.slice('/api/coach/'.length);
    try {
      if (method === 'GET') {
        if (sub === 'state') { await loadVoices(); return { status: 200, json: stateInfo() }; }
        if (sub === 'messages') return { status: 200, json: getMessages(parseInt(q.after, 10) || 0) };
        if (sub === 'verses') return { status: 200, json: versesInfo() };
        if (sub === 'push/key') return { status: 200, json: { available: false } };
        if (sub === 'voices') return { status: 200, json: { voices: await elevenVoices() } };
        if (sub.startsWith('audio/')) return { status: 404, json: { error: 'audio' } };
        return { status: 404, json: { error: 'inconnu' } };
      }
      const b = body || {};
      if (method === 'PUT' && sub === 'settings') { await loadVoices(); const r = updateSettings(b); return { status: 200, json: r }; }
      if (sub === 'chat') return { status: 200, json: { message: await chat(b.text, b.lang, b.voice) } };
      if (sub === 'sermon') {
        const kind = ['daily', 'review', 'encourage', 'correct', 'topic', 'morning', 'evening', 'weekly', 'monthly', 'examen'].includes(b.kind) ? b.kind : 'daily';
        return { status: 200, json: { message: createSermon(kind, b.lang === 'en' ? 'en' : (b.lang || 'fr'), String(b.topic || ''), false, true) } };
      }
      if (sub === 'read') { markRead(); return { status: 200, json: { ok: true } }; }
      if (sub === 'preview') return { status: 200, json: { url: await preview(b.voice, b.lang) } };
      if (sub === 'speak') return { status: 200, json: { url: await speak(b.text, b.lang, b.voice) } };
      if (sub === 'proposal') {
        if (!['pending', 'accepted', 'dismissed'].includes(b.status)) throw new Err('bad_status', 'Statut invalide');
        const m = ST.messages.find((x) => x.id === b.id);
        const p = m && (m.proposals || []).find((x) => x.id === b.pid);
        if (!p) throw new Err('nodata', 'Proposition introuvable');
        p.status = b.status; touch(m); save();
        return { status: 200, json: { message: clone(m) } };
      }
      if (sub === 'verses') return { status: 200, json: versesInfo() };
      if (sub === 'verse') {
        if (b.action === 'add') return { status: 200, json: { verse: verseAdd(b.ref, b.text, b.lang, b.bank) } };
        if (b.action === 'review') return { status: 200, json: { verse: verseReview(String(b.id), String(b.result)) } };
        if (b.action === 'delete') { verseDelete(String(b.id)); return { status: 200, json: { ok: true } }; }
        if (b.action === 'audio') return { status: 200, json: { url: await verseAudio(String(b.id)) } };
        return { status: 400, json: { error: 'action inconnue' } };
      }
      if (sub === 'memory') {
        if (b.action === 'add') { memoryAdd(b.text); return { status: 200, json: { memory: clone(ST.memory) } }; }
        if (b.action === 'delete') { memoryDelete(String(b.id)); return { status: 200, json: { memory: clone(ST.memory) } }; }
        return { status: 400, json: { error: 'inconnu' } };
      }
      if (sub === 'backlog') {
        if (b.action === 'add') { backlogAdd(b.title, b.spec); return { status: 200, json: { backlog: clone(ST.backlog) } }; }
        if (b.action === 'delete') { backlogDelete(String(b.id)); return { status: 200, json: { backlog: clone(ST.backlog) } }; }
        return { status: 400, json: { error: 'inconnu' } };
      }
      if (sub === 'history/edit') {
        if (!b.id || !b.text) return { status: 400, json: { error: 'id et text requis' } };
        return { status: 200, json: { message: await editMessage(String(b.id), String(b.text), b.lang) } };
      }
      if (sub === 'history/delete') {
        if (!b.id) return { status: 400, json: { error: 'id requis' } };
        if (!deleteMessage(String(b.id))) return { status: 404, json: { error: 'message non trouvé' } };
        return { status: 200, json: { ok: true } };
      }
      if (sub === 'history/rerun') {
        if (!b.id) return { status: 400, json: { error: 'id requis' } };
        return { status: 200, json: { message: await rerunMessage(String(b.id), b.lang) } };
      }
      if (sub === 'plan') return { status: 200, json: await reviewPlan(b, b.lang) };
      if (sub === 'regen') { regenAudio(String(b.id)); return { status: 200, json: { ok: true } }; }
      if (sub === 'test') return { status: 200, json: await selftest() };
      if (sub === 'clear') { clearHistory(); return { status: 200, json: { ok: true } }; }
      if (sub === 'push/subscribe') return { status: 200, json: { subs: 0 } };
      if (sub === 'push/unsubscribe') return { status: 200, json: { ok: true } };
      return { status: 404, json: { error: 'inconnu' } };
    } catch (e) {
      if (e instanceof Err) {
        const code = e.code === 'no_key' ? 409 : e.code === 'not_found' ? 404 : /^(http_|net|bad_json|tts|empty)/.test(e.code) ? 502 : 400;
        return { status: code, json: { error: e.msg, code: e.code } };
      }
      return { status: 500, json: { error: 'erreur interne : ' + (e && e.message || e) } };
    }
  }

  function memoryAdd(text) {
    text = squash(text, 160);
    if (!text) throw new Err('empty', 'Texte vide');
    if (ST.memory.some((m) => m.text.toLowerCase() === text.toLowerCase())) return;
    ST.memory.push({ id: uid('m_', 6), text, ts: Date.now() });
    if (ST.memory.length > 40) ST.memory = ST.memory.slice(-40);
    save();
  }
  function memoryDelete(id) { ST.memory = ST.memory.filter((m) => m.id !== id); save(); }
  function backlogAdd(title, spec) {
    title = squash(title, 70); spec = String(spec || '').trim().slice(0, 900);
    if (!title) throw new Err('empty', 'Titre vide');
    ST.backlog.push({ id: uid('b_', 6), title, spec, ts: Date.now() });
    if (ST.backlog.length > 60) ST.backlog = ST.backlog.slice(-60);
    save();
  }
  function backlogDelete(id) { ST.backlog = ST.backlog.filter((b) => b.id !== id); save(); }

  /* ------------------------------------------------------------------ interception réseau */
  function install() {
    load();
    const native = window.fetch.bind(window);
    window.fetch = function (input, init) {
      let url = typeof input === 'string' ? input : (input && input.url);
      if (!url) return native(input, init);
      if (!/(^\.?\/api\/)|(\/api\/)/.test(url)) return native(input, init);
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      let body = init && init.body;
      let ifMatch = null;
      const hdr = (init && init.headers) || {};
      for (const k in hdr) if (String(k).toLowerCase() === 'if-match') ifMatch = hdr[k];
      const run = async () => {
        let parsed = null;
        if (typeof body === 'string' && body) { try { parsed = JSON.parse(body); } catch (e) { parsed = null; } }
        if (method === 'PUT' && ifMatch != null) { parsed = parsed || {}; parsed.__ifMatch = ifMatch; }
        const r = await handle(method, url, parsed);
        const text = JSON.stringify(r.json);
        return {
          ok: r.status >= 200 && r.status < 300, status: r.status, statusText: '',
          headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'application/json' : null) },
          json: async () => r.json, text: async () => text, clone() { return this; }
        };
      };
      return run();
    };
    loadDb(); DB.loaded = true;
    // planificateur : une passe au démarrage puis toutes les 2 minutes tant que l'app tourne
    const poke = () => { if (!document.hidden) tick().catch(() => {}); };
    setTimeout(poke, 12000);
    setInterval(poke, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); });
  }

  window.PresentEngine = {
    handle, tick, install, load, save, loadVoices,
    get settings() { return S; }, get state() { return ST; },
    _internal: { snapshot, Db, loadDb, writeDb, data, cleanProposals, updateSettings, versesInfo, stateInfo }
  };

  if (window.PresentShell) {
    try { install(); } catch (e) { /* l'app reste utilisable sans moteur */ }
  }
})();
