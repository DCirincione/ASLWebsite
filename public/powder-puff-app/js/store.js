/* Powder Puff + BEC — data layer.
   SupabaseStore = the real live database (supabase/schema.sql).
   DemoStore     = the same rules, stored in this browser only (no setup needed).
   Both expose exactly the same methods, so every page works with either. */
(function (root) {
  'use strict';
  const L = root.PPLogic;
  const JUDGE_GRACE_MS = 2000; // judges may finish a tap up to 2s after chewing time ends

  function message(err) {
    if (!err) return 'Something went wrong';
    const m = err.message || String(err);
    if (/not_authorized/.test(m)) return 'Wrong admin PIN';
    if (/function .*(pp_admin_set_password|pp_admin_set_judge_code|pp_admin_refs|pp_admin_set_ref|pp_ref_whoami|pp_ref_score).* does not exist|Could not find the function/i.test(m))
      return 'PINs need a one-time database update: run supabase/upgrade-pins.sql in Supabase.';
    if (/stale/.test(m)) return 'stale';
    if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return 'No connection. Check your signal and try again.';
    return m;
  }

  const timerFromRow = r => r && ({
    mode: r.mode, eat_ms: r.eat_ms, chew_ms: r.chew_ms, running: r.running, locked: r.locked,
    elapsed_ms: r.elapsed_ms, started_at: r.started_at ? (typeof r.started_at === 'number' ? r.started_at : Date.parse(r.started_at)) : null,
  });
  const contestantFromRow = r => ({ ...r, main: Number(r.main) || 0, eatoff: Number(r.eatoff) || 0 });

  /* ================================================================== */
  function SupabaseStore(url, key) {
    const client = root.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 20 } } });
    const listeners = new Set();
    const timers = {};
    const emit = part => listeners.forEach(fn => fn(part));
    const soon = (part, ms) => { clearTimeout(timers[part]); timers[part] = setTimeout(() => emit(part), ms); };

    let status = 'connecting';
    client.channel('pp-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pp_doc' }, () => soon('docs', 120))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pp_contestant' }, () => soon('contestants', 60))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pp_timer' }, () => soon('timer', 0))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pp_photo' }, () => soon('photos', 300))
      .subscribe(s => {
        const was = status; status = s;
        if (s === 'SUBSCRIBED' && was !== 'SUBSCRIBED' && was !== 'connecting') emit('all'); // catch up after a drop
        emit('status');
      });

    async function q(p) { const r = await p; if (r.error) throw new Error(message(r.error)); return r.data; }
    async function rpc(fn, args) { return q(client.rpc(fn, args)); }

    return {
      demo: false,
      connection: () => status === 'SUBSCRIBED' ? 'live' : status === 'connecting' ? 'connecting' : 'reconnecting',
      async load() {
        const [docs, cs, t] = await Promise.all([
          q(client.from('pp_doc').select('key,data,version')),
          q(client.from('pp_contestant').select('*').eq('removed', false).order('sort')),
          q(client.from('pp_timer').select('*').eq('id', 1).maybeSingle()),
        ]);
        const d = {}; docs.forEach(x => { d[x.key] = { data: x.data || {}, version: x.version }; });
        return { docs: d, contestants: cs.map(contestantFromRow), timer: timerFromRow(t) };
      },
      async loadPhotos() {
        const rows = await q(client.from('pp_photo').select('id,data'));
        const out = {}; rows.forEach(r => { if (r.data) out[r.id] = r.data; }); return out;
      },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      // Server clock minus this device's clock, measured over the fastest of 3 pings.
      async clockOffset() {
        let best = null;
        for (let i = 0; i < 3; i++) {
          const t0 = Date.now();
          const server = Number(await rpc('pp_now', {}));
          const t1 = Date.now();
          const rtt = t1 - t0, off = server - (t0 + rtt / 2);
          if (!best || rtt < best.rtt) best = { rtt, off };
        }
        return best.off;
      },
      judge: {
        whoami: code => rpc('pp_judge_whoami', { p_code: code }),
        bump: (code, id, delta) => rpc('pp_judge_bump', { p_code: code, p_contestant: id, p_delta: delta }),
      },
      admin: {
        login: pw => rpc('pp_admin_login', { p_password: pw }),
        save: (pw, who, k, data, version, note) => rpc('pp_admin_save', { p_password: pw, p_who: who, p_key: k, p_data: data, p_version: version, p_note: note }),
        undo: (pw, who, k) => rpc('pp_admin_undo', { p_password: pw, p_who: who, p_key: k }),
        log: pw => rpc('pp_admin_log', { p_password: pw }),
        setContestants: (pw, who, list) => rpc('pp_admin_set_contestants', { p_password: pw, p_who: who, p_list: list }),
        setPhoto: (pw, id, data) => rpc('pp_admin_set_photo', { p_password: pw, p_id: id, p_data: data }),
        setCount: (pw, who, id, main, eatoff) => rpc('pp_admin_set_count', { p_password: pw, p_who: who, p_id: id, p_main: main, p_eatoff: eatoff }),
        timer: (pw, who, action, o) => rpc('pp_admin_timer', { p_password: pw, p_who: who, p_action: action,
          p_eat_ms: (o && o.eat_ms) || null, p_chew_ms: (o && o.chew_ms) || null, p_ids: (o && o.ids) || [] }),
        judgeCodes: pw => rpc('pp_admin_judge_codes', { p_password: pw }),
        newJudgeCode: (pw, n) => rpc('pp_admin_new_judge_code', { p_password: pw, p_judge: n }),
        resetContest: (pw, who) => rpc('pp_admin_reset_contest', { p_password: pw, p_who: who }),
        setPin: (pw, pin) => rpc('pp_admin_set_password', { p_password: pw, p_new: pin }),
        setJudgeCode: (pw, n, code) => rpc('pp_admin_set_judge_code', { p_password: pw, p_judge: n, p_code: code }),
        refs: pw => rpc('pp_admin_refs', { p_password: pw }),
        setRef: (pw, n, name, pin) => rpc('pp_admin_set_ref', { p_password: pw, p_ref: n, p_name: name, p_pin: pin }),
      },
      ref: {
        whoami: pin => rpc('pp_ref_whoami', { p_pin: pin }),
        score: (pin, id, sa, sb) => rpc('pp_ref_score', { p_pin: pin, p_game: id, p_sa: sa, p_sb: sb }),
      },
    };
  }

  /* ================================================================== */
  const SAMPLE_EATERS = ['Big Mike', 'Hungry Hannah', 'Bacon Brian', 'Eggs Benedict Arnold', 'Cheesy Chris',
    'Lauren "The Locomotive"', 'Tony Two-Hands', 'Sandwich Sam', 'Dana the Destroyer', 'Kevin from Riverhead'];
  const SAMPLE_TEAMS = [
    ['Sound Avenue Sirens', 'North Fork Animal Welfare League'], ['Laurel Lightning', 'East End Food Pantry'],
    ['Peconic Panthers', 'Riverhead Fire Dept.'], ['Mattituck Mavericks', 'Breast Cancer Alliance'], ['Jamesport Jets', 'Kids Need More'],
  ];

  function emptyDb(seed) {
    const db = {
      docs: { tourney: { data: L.newTournament(), version: 1 }, bec: { data: { judges: { 1: '', 2: '', 3: '' }, results: { published: false } }, version: 1 } },
      contestants: [], photos: {},
      timer: { mode: 'main', eat_ms: 480000, chew_ms: 30000, started_at: null, elapsed_ms: 0, running: false, locked: false },
      judgeCodes: { 1: '1111', 2: '2222', 3: '3333' },
      refs: { 1: { name: 'Ref 1', pin: '5555' } },
      adminPin: 'demo',
      log: [], logId: 1,
    };
    if (seed) {
      db.contestants = SAMPLE_EATERS.map((name, i) => ({ id: 'c' + (i + 1), name, judge: (i % 3) + 1, sort: i, main: 0, eatoff: 0, in_eatoff: false }));
      db.docs.bec.data.judges = { 1: 'Judge Jen', 2: 'Judge Rob', 3: 'Judge Pat' };
      const t = db.docs.tourney.data;
      t.teams = SAMPLE_TEAMS.map(([name, charity], i) => ({ id: 't' + (i + 1), name, charity, roster: ['Player A', 'Player B', 'Player C', 'Player D', 'Player E', 'Player F', 'Player G'] }));
      L.generateGames(t);
    }
    return db;
  }

  function DemoStore(storageKey, opts) {
    opts = opts || {};
    const KEY = storageKey || 'ppDemo';
    const ADMIN = 'demo';
    const now = opts.now || (() => Date.now());
    const listeners = new Set();
    let memory = null;
    const channel = 'BroadcastChannel' in root ? new BroadcastChannel(KEY) : null;
    const clone = v => JSON.parse(JSON.stringify(v));

    function read() {
      if (!opts.memoryOnly) {
        try { const raw = root.localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
      }
      if (!memory) memory = emptyDb(opts.seed !== false);
      return clone(memory);
    }
    function write(db, part) {
      memory = db;
      if (!opts.memoryOnly) {
        try { root.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* memory only */ }
        if (channel) channel.postMessage(part || 'all');
      }
      setTimeout(() => listeners.forEach(fn => fn(part || 'all')), 0);
    }
    if (channel && !opts.memoryOnly) channel.onmessage = e => listeners.forEach(fn => fn(e.data));

    const adminPin = () => read().adminPin || ADMIN;
    const need = pw => { if (pw !== adminPin()) throw new Error('Wrong admin PIN'); };
    const pinTaken = (db, pin, except) => Object.entries(db.judgeCodes).some(([k, c]) => c === pin && except !== 'j' + k) ||
      Object.entries(db.refs || {}).some(([k, r]) => r.pin === pin && except !== 'r' + k);
    const wrap = fn => (...a) => { try { return Promise.resolve(fn(...a)); } catch (e) { return Promise.reject(e); } };
    const log = (db, who, area, note, extra) => { db.log.push({ id: db.logId++, at: new Date(now()).toISOString(), who, area, note, undone: false, ...(extra || {}) }); if (db.log.length > 2000) db.log.shift(); };
    const elapsed = t => Math.max(0, t.running ? now() - t.started_at : t.elapsed_ms);
    function judgesOpen(t) {
      if (t.locked) return false;
      const e = elapsed(t);
      if (!t.running && e === 0) return false;
      return e < t.eat_ms + t.chew_ms + JUDGE_GRACE_MS;
    }

    return {
      demo: true,
      connection: () => 'live',
      load: wrap(() => { const db = read(); return { docs: db.docs, contestants: db.contestants.slice().sort((a, b) => a.sort - b.sort), timer: db.timer }; }),
      loadPhotos: wrap(() => read().photos),
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      clockOffset: () => Promise.resolve(0),
      judge: {
        whoami: wrap(code => {
          const db = read();
          const n = Object.keys(db.judgeCodes).find(k => db.judgeCodes[k] === String(code || '').trim());
          return n ? { judge: Number(n) } : null;
        }),
        bump: wrap((code, id, delta) => {
          const db = read();
          const n = Number(Object.keys(db.judgeCodes).find(k => db.judgeCodes[k] === code));
          if (!n) return { ok: false, error: 'bad_code' };
          if (![0.5, -0.5, 1, -1].includes(Number(delta))) return { ok: false, error: 'invalid' };
          const c = db.contestants.find(x => x.id === id);
          if (!c) return { ok: false, error: 'invalid' };
          if (c.judge !== n) return { ok: false, error: 'not_yours' };
          if (!judgesOpen(db.timer)) return { ok: false, error: 'locked' };
          const field = db.timer.mode === 'eatoff' ? 'eatoff' : 'main';
          if (field === 'eatoff' && !c.in_eatoff) return { ok: false, error: 'not_in_eatoff' };
          const v = L.clampCount(c[field] + Number(delta));
          c[field] = v;
          log(db, 'Judge ' + n, 'contest', `${c.name}: ${delta > 0 ? '+' : ''}${delta} → ${v}${field === 'eatoff' ? ' (eat-off)' : ''}`);
          write(db, 'contestants');
          return { ok: true, value: v, field };
        }),
      },
      ref: {
        whoami: wrap(pin => {
          const r = read().refs || {}; const k = Object.keys(r).find(x => r[x].pin === String(pin || '').trim());
          return k ? { ref: Number(k), name: r[k].name } : null;
        }),
        score: wrap((pin, id, sa, sb) => {
          const db = read(), r = db.refs || {};
          const k = Object.keys(r).find(x => r[x].pin === String(pin || '').trim());
          if (!k) return { ok: false, error: 'bad_pin' };
          if (!(sa >= 0 && sb >= 0 && sa < 200 && sb < 200)) return { ok: false, error: 'invalid' };
          const doc = db.docs.tourney, g = doc.data.games.find(x => x.id === id);
          if (!g) return { ok: false, error: 'not_found' };
          if (!g.a || !g.b) return { ok: false, error: 'not_ready' };
          if (g.final) return { ok: false, error: 'already_final' };
          if (g.stage === 'br' && sa === sb) return { ok: false, error: 'tie' };
          log(db, (r[k].name || 'Ref ' + k) + ' (ref)', 'tournament', `Game ${g.n}: ${sa} – ${sb}`, { doc_key: 'tourney', prev: clone(doc.data), prev_version: doc.version });
          Object.assign(g, { sa, sb, final: true });
          doc.version++;
          write(db, 'docs');
          return { ok: true, version: doc.version };
        }),
      },
      admin: {
        login: wrap(pw => pw === adminPin()),
        save: wrap((pw, who, k, data, version, note) => {
          need(pw);
          const db = read();
          if (db.docs[k].version !== version) throw new Error('stale');
          log(db, who, k === 'tourney' ? 'tournament' : 'contest', note, { doc_key: k, prev: db.docs[k].data, prev_version: version });
          db.docs[k] = { data, version: version + 1 };
          write(db, 'docs');
          return version + 1;
        }),
        undo: wrap((pw, who, k) => {
          need(pw);
          const db = read();
          const cur = db.docs[k].version;
          const e = db.log.slice().reverse().find(x => x.doc_key === k && x.prev && !x.undone);
          if (!e || e.prev_version !== cur - 1) return null;
          e.undone = true;
          db.docs[k] = { data: e.prev, version: cur + 1 };
          log(db, who, 'tournament', 'Undo: ' + e.note);
          write(db, 'docs');
          return e.note;
        }),
        log: wrap(pw => { need(pw); return read().log.slice().reverse().slice(0, 500).map(({ prev, ...r }) => r); }),
        setContestants: wrap((pw, who, list) => {
          need(pw);
          const db = read();
          const old = Object.fromEntries(db.contestants.map(c => [c.id, c]));
          db.contestants = list.map((c, i) => ({ main: 0, eatoff: 0, in_eatoff: false, ...(old[c.id] || {}), id: c.id, name: c.name, judge: c.judge || null, sort: i }));
          Object.keys(db.photos).forEach(pid => { if (pid.startsWith('c') && !list.some(c => c.id === pid)) delete db.photos[pid]; });
          log(db, who, 'contest', `Saved ${list.length} contestants and judge assignments`);
          write(db, 'contestants');
        }),
        setPhoto: wrap((pw, id, data) => {
          need(pw);
          const db = read();
          if (data) db.photos[id] = data; else delete db.photos[id];
          write(db, 'photos');
        }),
        setCount: wrap((pw, who, id, main, eatoff) => {
          need(pw);
          const db = read();
          const c = db.contestants.find(x => x.id === id);
          if (!c) throw new Error('Contestant not found');
          const before = `${c.main}${c.in_eatoff ? '/' + c.eatoff : ''}`;
          if (main != null) c.main = L.clampCount(main);
          if (eatoff != null) c.eatoff = L.clampCount(eatoff);
          log(db, who, 'contest', `Admin set ${c.name}: ${before} → ${c.main}${c.in_eatoff ? '/' + c.eatoff : ''}`);
          write(db, 'contestants');
        }),
        timer: wrap((pw, who, action, o) => {
          need(pw);
          o = o || {};
          const db = read(), t = db.timer;
          if (action === 'start') { if (!t.running) { t.started_at = now() - t.elapsed_ms; t.running = true; } }
          else if (action === 'pause') { if (t.running) { t.elapsed_ms = elapsed(t); t.running = false; } }
          else if (action === 'reset') {
            Object.assign(t, { mode: 'main', eat_ms: o.eat_ms || 480000, chew_ms: o.chew_ms || 30000, started_at: null, elapsed_ms: 0, running: false, locked: false });
          } else if (action === 'eatoff') {
            Object.assign(t, { mode: 'eatoff', eat_ms: o.eat_ms || 60000, chew_ms: o.chew_ms || 30000, started_at: null, elapsed_ms: 0, running: false, locked: false });
            db.contestants.forEach(c => { c.in_eatoff = (o.ids || []).includes(c.id); c.eatoff = 0; });
          } else if (action === 'lock') t.locked = true;
          else if (action === 'unlock') t.locked = false;
          else throw new Error('Unknown timer action');
          log(db, who, 'contest', 'Timer: ' + action + (action === 'eatoff' ? ` (${(o.ids || []).length} eaters)` : ''));
          write(db, action === 'eatoff' ? 'all' : 'timer');
        }),
        judgeCodes: wrap(pw => { need(pw); const db = read(); return [1, 2, 3].map(n => ({ judge: n, code: db.judgeCodes[n] })); }),
        newJudgeCode: wrap((pw, n) => {
          need(pw);
          const db = read();
          db.judgeCodes[n] = 'demo-' + Math.random().toString(36).slice(2, 8);
          write(db, 'docs');
          return db.judgeCodes[n];
        }),
        setPin: wrap((pw, pin) => {
          need(pw); pin = String(pin || '').trim();
          if (pin.length < 4) throw new Error('PIN must be at least 4 characters');
          const db = read(); db.adminPin = pin; log(db, 'Admin', 'pins', 'Changed the admin PIN'); write(db, 'docs');
        }),
        setJudgeCode: wrap((pw, n, code) => {
          need(pw); code = String(code || '').trim();
          if (code.length < 4) throw new Error('PIN must be at least 4 characters');
          const db = read();
          if (pinTaken(db, code, 'j' + n)) throw new Error('That PIN is already used by someone else');
          db.judgeCodes[n] = code; log(db, 'Admin', 'pins', 'Set PIN for Judge ' + n); write(db, 'docs');
        }),
        refs: wrap(pw => { need(pw); const r = read().refs || {}; return Object.keys(r).sort((a, b) => a - b).map(k => ({ ref_no: Number(k), name: r[k].name, pin: r[k].pin })); }),
        setRef: wrap((pw, n, name, pin) => {
          need(pw); pin = String(pin || '').trim();
          const db = read(); db.refs = db.refs || {};
          if (!pin) { delete db.refs[n]; write(db, 'docs'); return; }
          if (pin.length < 4) throw new Error('PIN must be at least 4 characters');
          if (pinTaken(db, pin, 'r' + n)) throw new Error('That PIN is already used by someone else');
          db.refs[n] = { name: String(name || '').trim(), pin }; log(db, 'Admin', 'pins', 'Set PIN for ref ' + n); write(db, 'docs');
        }),
        resetContest: wrap((pw, who) => {
          need(pw);
          const db = read();
          db.contestants.forEach(c => { c.main = 0; c.eatoff = 0; c.in_eatoff = false; });
          Object.assign(db.timer, { mode: 'main', eat_ms: 480000, chew_ms: 30000, started_at: null, elapsed_ms: 0, running: false, locked: false });
          db.docs.bec.data.results = { published: false };
          db.docs.bec.version++;
          log(db, who, 'contest', 'Reset contest: all counts to 0, timer reset');
          write(db, 'all');
        }),
      },
    };
  }

  const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';

  function createStore() {
    const cfg = root.PP_CONFIG || {};
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return Promise.resolve(DemoStore('ppDemo', { seed: true }));
    if (root.supabase) return Promise.resolve(SupabaseStore(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY));
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SUPABASE_JS;
      s.onload = () => resolve(SupabaseStore(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY));
      s.onerror = () => reject(new Error('Could not load the live connection. Check your internet.'));
      document.head.appendChild(s);
    });
  }

  root.PPStore = { createStore, SupabaseStore, DemoStore, message, timerFromRow, JUDGE_GRACE_MS };
})(window);
