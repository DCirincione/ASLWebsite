export function createChristmasPickleballEngine() {
  const E = {};
  E.SCHEMA = 'aldrich.program/v1';
  E.DIVS = ['comp', 'casual'];
  E.DIVNAME = { comp: 'Competitive', casual: 'Casual' };
  E.LETTERS = 'ABCDEFGHIJKLMNOP';

  E.rng = seed => { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };
  E.clone = o => JSON.parse(JSON.stringify(o));
  E.clock = m => { m = Math.round(m); let h = Math.floor(m / 60) % 24, mm = ((m % 60) + 60) % 60; const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return h + ':' + String(mm).padStart(2, '0') + ap; };
  E.uid = p => (p || 'x') + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

  /* ---------- team helpers ---------- */
  E.team = (st, id) => st.teams.find(t => t.id === id);
  E.active = t => t && t.status !== 'dropped' && t.status !== 'waiting';
  E.divTeams = (st, div) => st.teams.filter(t => t.div === div && E.active(t));
  E.isPlayoff = g => g.phase === 'qf' || g.phase === 'sf' || g.phase === 'f';
  E.isPool = g => g.phase === 'pool' || g.phase === 'xover';
  E.done = g => g.status === 'locked' || g.status === 'forfeit';
  E.unplayed = g => !E.done(g) && g.status !== 'void';

  /* ---------- PINs ---------- */
  E.newPin = (taken, r) => { r = r || Math.random; let p; do { p = String(Math.floor(r() * 9000) + 1000); } while (taken.has(p) || /^(\d)\1{3}$/.test(p) || p === '1234'); taken.add(p); return p; };

  /* ---------- pools (snake seeding by rating) ---------- */
  E.poolCount = n => { if (n < 3) return 1; let p = Math.max(1, Math.floor(n / 4)); if (n % 4 > p) p = Math.ceil(n / 4); return p; };
  E.makePools = (teams) => {
    const sorted = [...teams].sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
    const p = E.poolCount(sorted.length);
    const pools = Array.from({ length: p }, () => []);
    sorted.forEach((t, i) => { const r = Math.floor(i / p), pos = i % p; pools[r % 2 ? p - 1 - pos : pos].push(t.id); });
    return pools;
  };
  // pairs inside a pool (indexes into seed order); every team gets up to 3 games
  E.poolPairs = k => {
    if (k === 4) return [[0, 3], [1, 2], [0, 2], [1, 3], [0, 1], [2, 3]];
    if (k === 5) return [[0, 4], [1, 3], [2, 4], [0, 3], [1, 2], [3, 4], [0, 2]]; // seeds 1-4 play 3, seed 5 plays 2 -> crossover
    if (k === 3) return [[0, 2], [1, 2], [0, 1]];
    if (k === 2) return [[0, 1]];
    if (k < 2) return [];
    const out = [], ids = [...Array(k).keys()]; if (k % 2) ids.push(-1);
    for (let r = 0; r < 3; r++) { const m = ids.length; for (let i = 0; i < m / 2; i++) { const a = ids[i], b = ids[m - 1 - i]; if (a >= 0 && b >= 0) out.push([a, b]); } ids.splice(1, 0, ids.pop()); }
    return out;
  };

  /* Build all pool + crossover games for one division (no times yet). */
  E.buildPoolGames = (st, div) => {
    const teams = E.divTeams(st, div);
    const pools = E.makePools(teams);
    const games = [];
    const seedOf = {}; [...teams].sort((a, b) => b.rating - a.rating).forEach((t, i) => seedOf[t.id] = i);
    const deg = {};
    pools.forEach((ids, pi) => {
      const letter = E.LETTERS[pi];
      ids.forEach((id, si) => { const t = E.team(st, id); t.pool = letter; t.poolSeed = si + 1; deg[id] = 0; });
      E.poolPairs(ids.length).forEach(([x, y]) => {
        games.push({ id: `${div}-${letter}${x + 1}${y + 1}`, div, phase: 'pool', pool: letter, a: ids[x], b: ids[y] });
        deg[ids[x]]++; deg[ids[y]]++;
      });
    });
    // crossovers so nobody plays fewer than 3
    const needy = [];
    teams.forEach(t => { for (let i = deg[t.id]; i < 3 && i < teams.length - 1; i++) needy.push(t.id); });
    needy.sort((a, b) => seedOf[a] - seedOf[b]);
    const played = (a, b) => games.some(g => (g.a === a && g.b === b) || (g.a === b && g.b === a));
    let xn = 1, stall = 0;
    // pair teams that still need games; stop once a full pass finds no new pairing
    while (needy.length > 1 && stall <= needy.length) {
      const a = needy.shift();
      let j = needy.findIndex(b => b !== a && E.team(st, b).pool !== E.team(st, a).pool && !played(a, b));
      if (j < 0) j = needy.findIndex(b => b !== a && !played(a, b));
      if (j < 0) { needy.push(a); stall++; continue; }
      stall = 0;
      const b = needy.splice(j, 1)[0];
      games.push({ id: `${div}-X${xn++}`, div, phase: 'xover', pool: 'X', a, b });
    }
    // anyone still short: a bonus game that only counts for them, against a nearby seed they haven't played
    const load = id => games.filter(g => g.a === id || g.b === id).length;
    needy.forEach(a => {
      const ta = E.team(st, a);
      const opp = teams.filter(t => t.id !== a && !played(a, t.id))
        .sort((x, y) => (x.pool === ta.pool) - (y.pool === ta.pool) || load(x.id) - load(y.id) || Math.abs(seedOf[x.id] - seedOf[a]) - Math.abs(seedOf[y.id] - seedOf[a]))[0];
      if (opp) games.push({ id: `${div}-X${xn++}`, div, phase: 'xover', pool: 'X', a, b: opp.id, countsFor: a });
    });
    return games;
  };

  /* ---------- scheduler ----------
     Packs games into rounds (time slots) on the courts, fewest rounds first,
     then fewest back-to-back games. Seeded, so the same teams give the same schedule. */
  E.packRounds = (games, nCourts, tries, seed, strict, caps) => {
    const lb = caps ? Math.max(Math.ceil(games.length / nCourts), ...['comp', 'casual'].map(dv => Math.ceil(games.filter(g => g.div === dv).length / Math.max(1, (caps[dv] || 0) + caps.flex)))) : Math.ceil(games.length / nCourts);
    const r0 = E.rng(seed || 7);
    let best = null;
    for (let t = 0; t < (tries || 400); t++) {
      const rnd = E.rng(Math.floor(r0() * 1e9));
      const left = games.map(g => ({ g, k: rnd() }));
      const last = {}, rounds = [];
      let b2b = 0;
      while (left.length) {
        const ri = rounds.length, used = new Set(), pick = [], cnt = { comp: 0, casual: 0, flex: 0 };
        const remain = {}; left.forEach(({ g }) => { remain[g.a] = (remain[g.a] || 0) + 1; remain[g.b] = (remain[g.b] || 0) + 1; });
        left.sort((x, y) => {
          const bx = (last[x.g.a] === ri - 1) + (last[x.g.b] === ri - 1), by = (last[y.g.a] === ri - 1) + (last[y.g.b] === ri - 1);
          if (bx !== by) return bx - by;
          const ux = remain[x.g.a] + remain[x.g.b], uy = remain[y.g.a] + remain[y.g.b];
          if (ux !== uy) return uy - ux;
          return x.k - y.k;
        });
        for (let i = 0; i < left.length && pick.length < nCourts; i++) {
          const g = left[i].g;
          if (used.has(g.a) || used.has(g.b)) continue;
          if (strict && (last[g.a] === ri - 1 || last[g.b] === ri - 1)) continue;
          if (caps) { if (cnt[g.div] < (caps[g.div] || 0)) cnt[g.div]++; else if (cnt.flex < caps.flex) cnt.flex++; else continue; }
          used.add(g.a); used.add(g.b); pick.push(i);
        }
        const roundGames = pick.map(i => left[i].g);
        pick.sort((a, b) => b - a).forEach(i => left.splice(i, 1));
        roundGames.forEach(g => { if (last[g.a] === ri - 1) b2b++; if (last[g.b] === ri - 1) b2b++; last[g.a] = ri; last[g.b] = ri; });
        rounds.push(roundGames);
      }
      const score = rounds.length * 1000 + b2b;
      if (!best || score < best.score) best = { score, rounds: rounds.map(r => r.map(g => g.id)), b2b };
      if (best.rounds.length === lb && best.b2b === 0) break;
      if (t >= 600 && best.rounds.length <= lb + 1) break;
    }
    return best;
  };

  E.courtsFor = (st) => st.settings.courts.filter(c => !st.settings.courtsDown.includes(c));

  /* Court plan: Competitive owns courts 1-4, Casual owns 5-8, everything else (court 9,
     or any added court) is shared spill-over. A court that's down just drops out. */
  E.DEFAULT_HOME = { comp: [1, 2, 3, 4], casual: [5, 6, 7, 8] };
  E.splitCourts = (st) => {
    const courts = E.courtsFor(st).slice(0, st.settings.poolCourts || 99);
    const home = st.settings.courtHome || E.DEFAULT_HOME;
    const nc = E.divTeams(st, 'comp').length, nk = E.divTeams(st, 'casual').length;
    const comp = nc ? courts.filter(c => home.comp.includes(c)) : [], casual = nk ? courts.filter(c => home.casual.includes(c)) : [];
    const flex = courts.filter(c => !comp.includes(c) && !casual.includes(c));
    return { comp, casual, flex, all: courts };
  };
  E.courtDiv = (st, c) => { const h = st.settings.courtHome || E.DEFAULT_HOME; return h.comp.includes(c) ? 'comp' : h.casual.includes(c) ? 'casual' : 'flex'; };

  E.generateSchedule = (st, divs) => {
    divs = divs || E.DIVS;
    st.games = st.games.filter(g => !divs.includes(g.div) || E.isPlayoff(g) && false);
    st.games = st.games.filter(g => !divs.includes(g.div));
    const fresh = [];
    divs.forEach(d => fresh.push(...E.buildPoolGames(st, d)));
    const keep = st.games.filter(E.isPool);
    const all = [...keep.filter(E.unplayed), ...fresh];
    const split = E.splitCourts(st);
    const S = st.settings;
    const caps = { comp: split.comp.length, casual: split.casual.length, flex: split.flex.length };
    let packed = E.packRounds(fresh, split.all.length, 2000, 11, false, caps);
    if (packed.b2b > 0) { // a layout where nobody plays back-to-back, if it costs at most one extra round
      let strict = null;
      for (let seed = 13; seed < 13 + 12; seed++) { const r = E.packRounds(fresh, split.all.length, 700, seed, true, caps); if (!strict || r.rounds.length < strict.rounds.length) strict = r; if (strict.rounds.length <= packed.rounds.length) break; }
      if (strict.rounds.length <= packed.rounds.length || (strict.rounds.length === packed.rounds.length + 1 && S.startMin + strict.rounds.length * S.slotMin <= S.latestPoolEnd)) packed = strict;
    }
    packed.rounds.forEach((ids, ri) => {
      const roundGames = ids.map(id => fresh.find(g => g.id === id));
      const free = new Set(split.all);
      const place = (g, pref) => { const c = pref.find(c => free.has(c)) ?? [...free][0]; free.delete(c); g.court = c; };
      roundGames.filter(g => g.div === 'comp').forEach(g => place(g, [...split.comp, ...split.flex]));
      roundGames.filter(g => g.div === 'casual').forEach(g => place(g, [...split.casual, ...split.flex]));
      roundGames.forEach(g => { g.round = ri + 1; g.time = S.startMin + ri * S.slotMin; });
    });
    fresh.forEach(g => Object.assign(g, { status: 'scheduled', reports: [], score: null, rules: E.clone(S.rules.pool), bestOf: 1 }));
    st.games.push(...fresh);
    st.games.sort((a, b) => a.time - b.time || a.court - b.court);
    E.assignRefs(st);
    E.buildPlayoffs(st, divs);
    return packed;
  };

  /* Ref duty: a team sitting out that round refs a court (same division first, fewest duties, not a pool-mate). */
  E.assignRefs = (st, onlyUnplayed) => {
    const games = st.games.filter(g => E.isPool(g) && (!onlyUnplayed || E.unplayed(g)));
    const duty = {}; st.teams.forEach(t => duty[t.id] = 0);
    st.games.filter(g => g.ref && onlyUnplayed && !E.unplayed(g)).forEach(g => duty[g.ref]++);
    const times = [...new Set(games.map(g => g.time))].sort((a, b) => a - b);
    times.forEach(tm => {
      const slot = games.filter(g => g.time === tm);
      const busy = new Set(); st.games.filter(g => g.time === tm).forEach(g => { busy.add(g.a); busy.add(g.b); if (g.ref && !slot.includes(g)) busy.add(g.ref); });
      const near = new Set(); st.games.filter(g => Math.abs(g.time - tm) === st.settings.slotMin).forEach(g => { near.add(g.a); near.add(g.b); });
      slot.forEach(g => {
        const pa = E.team(st, g.a), pb = E.team(st, g.b);
        const cand = st.teams.filter(t => E.active(t) && !busy.has(t.id))
          .map(t => ({ t, s: duty[t.id] * 10 + (t.div !== g.div ? 50 : 0) + ((pa && t.pool === pa.pool && t.div === pa.div) || (pb && t.pool === pb.pool && t.div === pb.div) ? 4 : 0) + (near.has(t.id) ? 0 : 2) + (t.id.charCodeAt(t.id.length - 1) % 3) * 0.1 }))
          .sort((x, y) => x.s - y.s);
        g.ref = cand.length ? cand[0].t.id : null;
        if (g.ref) { duty[g.ref]++; busy.add(g.ref); }
      });
    });
  };

  /* ---------- playoffs ---------- */
  E.BRACKET = [['qf1', 1, 8], ['qf2', 4, 5], ['qf3', 2, 7], ['qf4', 3, 6]];
  E.poolEnd = st => { const p = st.games.filter(E.isPool); return p.length ? Math.max(...p.map(g => g.time)) + st.settings.slotMin : st.settings.startMin; };
  E.gameLen = (st, g) => { const S = st.settings; const base = g.phase === 'f' ? S.finalMin : S.slotMin; return g.bestOf === 3 ? Math.round(base * 2.1) : base; };

  E.buildPlayoffs = (st, divs) => {
    divs = divs || E.DIVS;
    const S = st.settings;
    st.games = st.games.filter(g => !(E.isPlayoff(g) && divs.includes(g.div)));
    const t0 = E.poolEnd(st) + S.transitionMin;
    divs.forEach(d => {
      const courts = (S.playoffCourts[d] || [1]).filter(c => !S.courtsDown.includes(c));
      const mk = (id, phase, srcA, srcB) => ({ id: `${d}-${id}`, div: d, phase, srcA, srcB, a: null, b: null, ref: null, status: 'scheduled', reports: [], score: null, bestOf: 1, rules: E.clone(phase === 'f' ? S.rules.final : S.rules.playoff) });
      const qf = E.BRACKET.map(([id, x, y]) => mk(id, 'qf', 'S' + x, 'S' + y));
      const sf = [mk('sf1', 'sf', 'W:' + d + '-qf1', 'W:' + d + '-qf2'), mk('sf2', 'sf', 'W:' + d + '-qf3', 'W:' + d + '-qf4')];
      const f = mk('f', 'f', 'W:' + d + '-sf1', 'W:' + d + '-sf2');
      let t = t0;
      [qf, sf].forEach(round => {
        for (let i = 0; i < round.length; i += courts.length) {
          round.slice(i, i + courts.length).forEach((g, j) => { g.time = t; g.court = courts[j]; });
          t += S.slotMin;
        }
      });
      f.court = S.finalCourt[d] || courts[0];
      f._after = t;
      st.games.push(...qf, ...sf, f);
    });
    const finals = st.games.filter(g => g.phase === 'f');
    const ft = Math.max(...st.games.filter(g => g.phase === 'f').map(g => g._after || 0)) + S.preFinalBreak;
    finals.forEach(g => { g.time = ft; delete g._after; });
    E.labelRounds(st);
    E.resolveBracket(st);
  };

  E.labelRounds = st => {
    const poolTimes = [...new Set(st.games.filter(E.isPool).map(g => g.time))].sort((a, b) => a - b);
    st.games.filter(E.isPool).forEach(g => g.round = poolTimes.indexOf(g.time) + 1);
    st.games.filter(E.isPlayoff).forEach(g => {
      const same = [...new Set(st.games.filter(x => x.phase === g.phase && x.div === g.div).map(x => x.time))].sort((a, b) => a - b);
      g.roundLabel = g.phase === 'qf' ? 'Quarterfinals' + (same.length > 1 ? ' ' + 'AB'[same.indexOf(g.time)] : '') : g.phase === 'sf' ? 'Semifinals' : 'Final';
    });
  };
  E.roundName = g => g ? (E.isPool(g) ? 'Round ' + g.round : g.roundLabel || g.phase) : '';

  E.winner = g => {
    if (!g || !E.done(g) || !g.score) return null;
    if (g.score.sets) { let wa = 0, wb = 0; g.score.sets.forEach(([x, y]) => { if (x > y) wa++; else if (y > x) wb++; }); return wa > wb ? g.a : wb > wa ? g.b : null; }
    return g.score.a > g.score.b ? g.a : g.score.b > g.score.a ? g.b : null;
  };
  E.loser = g => { const w = E.winner(g); return w ? (w === g.a ? g.b : g.a) : null; };

  E.srcTeam = (st, src, div) => {
    if (!src) return null;
    if (src[0] === 'S') { const p = st.playoffs[div]; if (!p || !p.advanced) return null; return p.seeds[+src.slice(1) - 1] || 'BYE'; }
    if (src.startsWith('W:')) { const g = st.games.find(x => x.id === src.slice(2)); if (!g) return null; if (g.a === 'BYE') return g.b; if (g.b === 'BYE') return g.a; return E.winner(g); }
    return null;
  };
  E.srcLabel = (src, div) => src ? (src[0] === 'S' ? 'Seed ' + src.slice(1) : 'Winner ' + src.slice(2).replace(div + '-', '').toUpperCase()) : 'TBD';

  // fills playoff teams from results; returns list of games whose result was wiped because an upstream result changed
  E.resolveBracket = st => {
    const wiped = [];
    st.games.filter(E.isPlayoff).sort((x, y) => 'qsf'.indexOf(x.phase[0]) - 'qsf'.indexOf(y.phase[0]) || (x.phase === 'qf' ? 0 : x.phase === 'sf' ? 1 : 2) - (y.phase === 'qf' ? 0 : y.phase === 'sf' ? 1 : 2)).forEach(g => {
      const a = E.srcTeam(st, g.srcA, g.div), b = E.srcTeam(st, g.srcB, g.div);
      if (a !== g.a || b !== g.b) {
        if ((g.score || g.reports.length) && g.status !== 'void') { wiped.push(g.id); g.score = null; g.reports = []; g.status = 'scheduled'; g.enteredBy = g.confirmedBy = null; }
        g.a = a; g.b = b;
      }
    });
    return wiped;
  };

  /* ---------- scores ---------- */
  E.validScore = (rules, a, b) => {
    a = +a; b = +b;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return 'Scores must be whole numbers.';
    if (a === b) return 'A game can\'t end in a tie.';
    const w = Math.max(a, b), l = Math.min(a, b);
    if (w < rules.to) return `The winner needs at least ${rules.to}.`;
    if (rules.cap && w > rules.cap) return `Games stop at ${rules.cap} (hard cap).`;
    if (rules.cap && w === rules.cap) return null;
    if (w === rules.to && w - l < rules.winBy) return `Win by ${rules.winBy}: at ${rules.to}-${l} the game keeps going.`;
    if (w > rules.to && w - l !== rules.winBy) return `Past ${rules.to}, the game ends as soon as someone leads by ${rules.winBy}.`;
    return null;
  };
  E.validReport = (g, rep) => {
    if (g.bestOf === 3) {
      const sets = rep.sets.filter(s => s[0] !== '' && s[1] !== '' && s[0] != null && s[1] != null);
      if (sets.length < 2) return 'Enter at least two games.';
      let wa = 0, wb = 0;
      for (const [x, y] of sets) { const e = E.validScore(g.rules, x, y); if (e) return e; if (+x > +y) wa++; else wb++; if (wa === 2 || wb === 2) break; }
      if (wa < 2 && wb < 2) return 'Someone has to win two games.';
      return null;
    }
    return E.validScore(g.rules, rep.a, rep.b);
  };
  E.sameReport = (x, y) => JSON.stringify(x.sets || [x.a, x.b].map(Number)) === JSON.stringify(y.sets || [y.a, y.b].map(Number));
  E.scoreText = (g, flip) => {
    if (!g.score) return '';
    if (g.score.sets) return g.score.sets.map(([x, y]) => flip ? `${y}-${x}` : `${x}-${y}`).join(', ');
    return flip ? `${g.score.b}-${g.score.a}` : `${g.score.a}-${g.score.b}`;
  };
  E.pts = g => { // points for a / b
    if (!g.score) return [0, 0];
    if (g.score.sets) return g.score.sets.reduce((s, [x, y]) => [s[0] + +x, s[1] + +y], [0, 0]);
    return [+g.score.a, +g.score.b];
  };

  /* ---------- standings & tiebreaks ---------- */
  E.counts = (g, id) => E.isPool(g) && E.done(g) && g.status !== 'void' && (!g.countsFor || g.countsFor === id);
  E.statsFor = (st, ids, onlyAmong) => {
    const S = {}; ids.forEach(id => S[id] = { w: 0, l: 0, pf: 0, pa: 0, pd: 0, gp: 0 });
    const cap = st.settings.pdCap;
    st.games.forEach(g => {
      if (!E.isPool(g) || !E.done(g)) return;
      if (onlyAmong && !(onlyAmong.has(g.a) && onlyAmong.has(g.b))) return;
      const [pa, pb] = E.pts(g), w = E.winner(g);
      [[g.a, pa, pb], [g.b, pb, pa]].forEach(([id, f, a]) => {
        if (!S[id] || !E.counts(g, id)) return;
        const s = S[id]; s.gp++; s.pf += f; s.pa += a; s.pd += Math.max(-cap, Math.min(cap, f - a));
        if (w === id) s.w++; else s.l++;
      });
    });
    return S;
  };
  E.standings = (st, div) => {
    const teams = E.divTeams(st, div);
    const ids = teams.map(t => t.id);
    const S = E.statsFor(st, ids);
    const rating = id => E.team(st, id).rating;
    const fallback = (x, y) => S[y].pd - S[x].pd || S[x].pa - S[y].pa || rating(y) - rating(x) || E.team(st, x).name.localeCompare(E.team(st, y).name);
    const why = {};
    const resolve = (group) => {
      if (group.length < 2) return group;
      if (group.length === 2) {
        const [x, y] = group;
        const h = st.games.filter(g => E.done(g) && E.isPool(g) && E.counts(g, x) && E.counts(g, y) && ((g.a === x && g.b === y) || (g.a === y && g.b === x)));
        let hx = 0, hy = 0; h.forEach(g => { const w = E.winner(g); if (w === x) hx++; if (w === y) hy++; });
        if (hx !== hy) { why[hx > hy ? x : y] = 'head-to-head'; return hx > hy ? [x, y] : [y, x]; }
        const r = [x, y].sort(fallback); why[r[0]] = 'point differential'; return r;
      }
      const M = E.statsFor(st, group, new Set(group));
      const byW = {}; group.forEach(id => (byW[M[id].w] = byW[M[id].w] || []).push(id));
      const keys = Object.keys(byW).map(Number).sort((a, b) => b - a);
      if (keys.length > 1) { group.forEach(id => why[id] = 'tied-group mini table'); return keys.flatMap(k => resolve(byW[k])); }
      group.forEach(id => why[id] = 'tied-group point differential');
      return [...group].sort((x, y) => M[y].pd - M[x].pd || M[x].pa - M[y].pa || fallback(x, y));
    };
    const byWins = {}; ids.forEach(id => (byWins[S[id].w] = byWins[S[id].w] || []).push(id));
    let order = Object.keys(byWins).map(Number).sort((a, b) => b - a).flatMap(w => resolve(byWins[w]));
    const ov = st.overrides && st.overrides[div];
    let manual = false;
    if (ov && ov.length) { manual = true; const set = new Set(ov.filter(id => ids.includes(id))); order = [...ov.filter(id => set.has(id)), ...order.filter(id => !set.has(id))]; }
    return order.map((id, i) => ({ id, rank: i + 1, team: E.team(st, id), ...S[id], tb: why[id] || '', manual, inTop: i < st.settings.advanceCount }));
  };
  E.topIds = (st, div) => E.standings(st, div).filter(r => r.inTop).map(r => r.id);

  /* ---------- time check ---------- */
  E.timeline = st => {
    const S = st.settings;
    const pool = st.games.filter(E.isPool), po = st.games.filter(E.isPlayoff);
    const items = [];
    const nRounds = new Set(pool.map(g => g.time)).size;
    const poolStart = pool.length ? Math.min(...pool.map(g => g.time)) : S.startMin;
    const pEnd = E.poolEnd(st);
    items.push({ label: `Pool play: ${nRounds} rounds, ${pool.length} games`, start: poolStart, end: pEnd });
    items.push({ label: 'Standings lock, you tap Advance, first gift card drawing', start: pEnd, end: pEnd + S.transitionMin });
    const phases = [['qf', 'Quarterfinals'], ['sf', 'Semifinals'], ['f', 'Finals (to 15)']];
    let lastEnd = pEnd + S.transitionMin;
    phases.forEach(([ph, label]) => {
      const gs = po.filter(g => g.phase === ph); if (!gs.length) return;
      const st0 = Math.min(...gs.map(g => g.time)), en = Math.max(...gs.map(g => g.time + E.gameLen(st, g)));
      if (ph === 'f' && st0 > lastEnd) items.push({ label: 'Break + gift card drawing', start: lastEnd, end: st0 });
      items.push({ label, start: st0, end: en }); lastEnd = en;
    });
    items.push({ label: 'Closing ceremony, champions, final drawing', start: lastEnd, end: lastEnd + S.ceremonyMin });
    const end = lastEnd + S.ceremonyMin;
    return { items, end, spare: S.hardStop - end, fits: end <= S.hardStop };
  };

  /* how far behind: the oldest unfinished game that should already be over */
  E.behind = (st, now) => {
    const late = st.games.filter(g => E.unplayed(g) && g.a && g.b && g.time != null && g.time + E.gameLen(st, g) <= now && g.a !== 'BYE' && g.b !== 'BYE');
    if (!late.length) return 0;
    return Math.round(now - Math.min(...late.map(g => g.time + E.gameLen(st, g))));
  };
  E.pushBack = (st, mins, now) => { st.games.forEach(g => { if (E.unplayed(g) && g.time != null && (now == null || g.time + E.gameLen(st, g) > now - 60)) g.time += mins; }); };

  /* games currently on court / next up (uses the live clock, but players only ever see the round names) */
  E.inCourtSlot = (st, g, now) => E.unplayed(g) && g.time != null &&
    g.a && g.b && g.a !== 'BYE' && g.b !== 'BYE' &&
    g.time <= now && now < g.time + E.gameLen(st, g);
  E.courtState = (st, court, now) => {
    const gs = st.games.filter(g => g.court === court && g.time != null && E.unplayed(g) &&
      g.a !== 'BYE' && g.b !== 'BYE').sort((a, b) => a.time - b.time);
    const cur = gs.filter(g => E.inCourtSlot(st, g, now)).at(-1) || null;
    const next = gs.find(g => g.time > now) || null;
    return { cur, next };
  };
  E.currentRound = (st, now) => {
    const pool = st.games.filter(E.isPool);
    const open = pool.filter(g => !E.done(g) && g.status !== 'void').sort((a, b) => a.time - b.time);
    const started = pool.filter(g => g.time <= now + 2);
    if (!started.length) return { label: 'Starting soon', phase: 'pre' };
    if (open.length) return { label: 'Round ' + open[0].round + ' of ' + Math.max(...pool.map(g => g.round)), phase: 'pool', round: open[0].round };
    const po = st.games.filter(E.isPlayoff).filter(g => !E.done(g)).sort((a, b) => a.time - b.time);
    if (po.length) return { label: E.roundName(po[0]), phase: 'playoffs' };
    return { label: 'Champions crowned', phase: 'done' };
  };

  /* the next thing for a team: game or ref duty */
  E.teamGames = (st, id) => st.games.filter(g => g.a === id || g.b === id).sort((a, b) => (a.time ?? 9e9) - (b.time ?? 9e9));
  E.teamNext = (st, id) => {
    const items = st.games.filter(g => g.status !== 'void' && !E.done(g) && (g.a === id || g.b === id || g.ref === id)).sort((a, b) => a.time - b.time);
    const g = items[0]; if (!g) return null;
    return { g, reffing: g.ref === id && g.a !== id && g.b !== id };
  };
  E.opp = (g, id) => g.a === id ? g.b : g.a;

  function report(d, id, rep, actor) {
    const g = d.games.find(x => x.id === id);
    if (!g) throw new Error('That game no longer exists.');
    if (!g.a || !g.b || g.a === 'BYE' || g.b === 'BYE') throw new Error('Both teams aren\'t known yet.');
    const err = E.validReport(g, rep); if (err) throw new Error(err);
    const clean = g.bestOf === 3 ? { sets: rep.sets.filter(s => s[0] !== '' && s[1] !== '').map(s => [+s[0], +s[1]]) } : { a: +rep.a, b: +rep.b };
    if (clean.sets) { let wa = 0, wb = 0; clean.sets = clean.sets.filter(s => { if (wa === 2 || wb === 2) return false; s[0] > s[1] ? wa++ : wb++; return true; }); }
    if (actor.kind === 'admin' || actor.kind === 'staff') {
      if (actor.kind === 'staff' && E.done(g)) throw new Error('This score is locked. Only the admin can change it.');
      g.score = clean; g.status = 'locked'; g.enteredBy = g.enteredBy && actor.kind === 'staff' && g.reports.length ? g.enteredBy : (actor.kind === 'admin' ? 'Admin' : 'Staff'); g.confirmedBy = actor.kind === 'admin' ? 'Admin' : 'Staff'; g.lockedAt = Date.now(); g.reports = []; d.lastLocked = { id: g.id, at: Date.now() };
      return true;
    }
    if (d.settings.frozen) throw new Error('Scoring is paused by the tournament desk. Hold on to your score and try again shortly.');
    if (E.done(g)) throw new Error('This score is already locked. Ask the front desk if it\'s wrong.');
    const me = actor.teamId, role = g.ref === me && g.a !== me && g.b !== me ? 'ref' : (g.a === me || g.b === me ? 'team' : null);
    if (!role) throw new Error('You can only report your own games, or the court you are reffing.');
    const others = g.reports.filter(r => r.by !== me);
    const mine = { by: me, role, ...clean, at: Date.now() };
    g.reports = [...others, mine];
    const nm = id => (E.team(d, id) || {}).name;
    const match = others.find(r => E.sameReport(r, clean) && (r.role === 'team' || role === 'team'));
    if (match) {
      g.score = clean; g.status = 'locked'; g.lockedAt = Date.now(); d.lastLocked = { id: g.id, at: Date.now() };
      g.enteredBy = (match.role === 'ref' ? 'Ref: ' : 'Team ') + nm(match.by); g.confirmedBy = (role === 'ref' ? 'Ref: ' : 'Team ') + nm(me);
      return 'locked';
    }
    g.status = others.length ? 'disputed' : 'reported';
    return g.status;
  }

  return { E, report };
}
