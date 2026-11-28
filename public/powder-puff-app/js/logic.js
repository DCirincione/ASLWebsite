/* Powder Puff + BEC — pure logic (no screen or database code).
   Everything here is tested by tests/run.html. */
(function (root) {
  'use strict';

  /* =================================================================
     EATING CONTEST
     ================================================================= */

  // Timer row → what every screen should show right now.
  // timer: { mode, eat_ms, chew_ms, started_at (ms), elapsed_ms, running, locked }
  function timerView(t, nowMs) {
    if (!t) return { phase: 'idle', remaining: 0, elapsed: 0, total: 0, paused: false, judgesOpen: false, mode: 'main' };
    const eat = t.eat_ms, chew = t.chew_ms;
    const elapsed = Math.max(0, t.running && t.started_at != null ? nowMs - t.started_at : (t.elapsed_ms || 0));
    let phase, remaining;
    if (!t.running && elapsed === 0) { phase = 'idle'; remaining = eat; }
    else if (elapsed < eat) { phase = 'eating'; remaining = eat - elapsed; }
    else if (elapsed < eat + chew) { phase = 'chewing'; remaining = eat + chew - elapsed; }
    else { phase = 'done'; remaining = 0; }
    const paused = !t.running && phase !== 'idle' && phase !== 'done';
    const judgesOpen = !t.locked && (phase === 'eating' || phase === 'chewing');
    return { phase, remaining, elapsed, total: eat + chew, paused, judgesOpen, mode: t.mode || 'main', locked: !!t.locked };
  }

  // 125000 → "2:05". Rounds up so the clock shows 8:00 at the start and 0:00 only at the end.
  function fmtClock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  // 3.5 → "3½", 0.5 → "½"
  function fmtCount(n) {
    n = Number(n) || 0;
    const whole = Math.floor(n), half = Math.round((n - whole) * 2) === 1;
    if (!half) return String(whole);
    return (whole ? whole : '') + '½';
  }

  // Valid counts are 0, 0.5, 1, ... 99
  function clampCount(n) {
    n = Math.round((Number(n) || 0) * 2) / 2;
    return Math.min(99, Math.max(0, n));
  }

  // Sort contestants for the leaderboard. Ties share a rank unless an
  // eat-off separated them. Returns new objects with .rank and .tied.
  function rankContestants(list) {
    const rows = list.map(c => ({ ...c, main: Number(c.main) || 0, eatoff: Number(c.eatoff) || 0 }));
    const key = c => [c.main, c.in_eatoff ? c.eatoff : -1];
    rows.sort((a, b) => b.main - a.main || (b.in_eatoff ? b.eatoff : -1) - (a.in_eatoff ? a.eatoff : -1) ||
      (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(String(b.name)));
    let prev = null;
    rows.forEach((r, i) => {
      const k = key(r).join('|');
      r.rank = prev && prev.k === k ? prev.rank : i + 1;
      prev = { k, rank: r.rank };
    });
    rows.forEach(r => { r.tied = rows.some(o => o !== r && o.rank === r.rank); });
    return rows;
  }

  // Contestants tied for first (needs an eat-off before results).
  function tiedForFirst(list) {
    const ranked = rankContestants(list);
    if (!ranked.length || ranked[0].main <= 0) return [];
    const top = ranked.filter(r => r.rank === 1);
    return top.length > 1 ? top : [];
  }

  /* =================================================================
     TOURNAMENT
     ================================================================= */

  const uid = (p) => p + Math.random().toString(36).slice(2, 8);

  // Circle method. Returns rounds: [[ [a,b], ... ], ...]. null = bye.
  function roundRobinRounds(ids) {
    const list = ids.slice();
    if (list.length < 2) return [];
    if (list.length % 2) list.push(null);
    const n = list.length, rounds = [];
    let arr = list.slice();
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        if (a !== null && b !== null) pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
    }
    return rounds;
  }

  // Split teams into pools, snake style (A B B A ...).
  function splitPools(ids, pools) {
    if (pools < 2) return { A: ids.slice() };
    const out = { A: [], B: [] };
    ids.forEach((id, i) => { (i % 4 === 0 || i % 4 === 3 ? out.A : out.B).push(id); });
    return out;
  }

  // Reorder games for one field so nobody plays twice in a row when it can be avoided.
  function restFriendlyOrder(games) {
    const left = games.slice(), out = [];
    while (left.length) {
      const last = out[out.length - 1];
      let idx = last ? left.findIndex(g => ![g.a, g.b].some(t => t === last.a || t === last.b)) : 0;
      if (idx < 0) idx = 0;
      // Among games that avoid back-to-back, prefer teams that have played the fewest so far.
      if (last && idx >= 0) {
        const played = {}; out.forEach(g => { played[g.a] = (played[g.a] || 0) + 1; played[g.b] = (played[g.b] || 0) + 1; });
        let best = idx, bestScore = Infinity;
        left.forEach((g, k) => {
          if ([g.a, g.b].some(t => t === last.a || t === last.b)) return;
          const sc = (played[g.a] || 0) + (played[g.b] || 0);
          if (sc < bestScore) { bestScore = sc; best = k; }
        });
        idx = best;
      }
      out.push(left.splice(idx, 1)[0]);
    }
    return out;
  }

  // "Each team plays k others" (k smaller than everyone-plays-everyone).
  // If n*k is odd, one team (the last one listed) plays one extra game
  // (oddFix 'extra') or one fewer (oddFix 'fewer'). Returns pairs [[a,b],...].
  function partialPairs(ids, k, oddFix) {
    const n = ids.length;
    if (n < 2) return [];
    k = Math.max(1, Math.min(n - 1, Math.round(k)));
    const target = ids.map(() => k);
    if ((n * k) % 2) target[n - 1] += oddFix === 'fewer' ? -1 : 1;
    if (target[n - 1] > n - 1) target[n - 1] = k - 1; // can't play more than everyone
    // Candidate pairs, nearest neighbours first (spreads games around the list).
    const cand = [];
    for (let d = 1; d <= Math.floor(n / 2); d++) for (let i = 0; i < n; i++) {
      const j = (i + d) % n, a = Math.min(i, j), b = Math.max(i, j);
      if (!cand.some(([x, y]) => x === a && y === b)) cand.push([a, b]);
    }
    const deg = ids.map(() => 0), pick = [];
    let steps = 0;
    const left = () => target.reduce((s, t, i) => s + t - deg[i], 0);
    function dfs(ci) {
      if (++steps > 200000) return false;
      if (left() === 0) return true;
      if (ci >= cand.length) return false;
      const [a, b] = cand[ci];
      if (deg[a] < target[a] && deg[b] < target[b]) {
        deg[a]++; deg[b]++; pick.push(cand[ci]);
        if (dfs(ci + 1)) return true;
        deg[a]--; deg[b]--; pick.pop();
      }
      return dfs(ci + 1);
    }
    if (!dfs(0)) { // fallback: greedy (should not happen for normal sizes)
      deg.fill(0); pick.length = 0;
      cand.forEach(([a, b]) => { if (deg[a] < target[a] && deg[b] < target[b]) { deg[a]++; deg[b]++; pick.push([a, b]); } });
    }
    return pick.map(([a, b]) => [ids[a], ids[b]]);
  }

  // Give games round numbers in playing order: a new round starts when a team would play twice in one round.
  function numberRounds(games) {
    let r = 1, seen = new Set();
    games.forEach(g => {
      if (seen.has(g.a) || seen.has(g.b)) { r++; seen = new Set(); }
      seen.add(g.a); seen.add(g.b); g.round = r;
    });
    return games;
  }

  function buildPoolGames(teamIds, pools, perTeam, oddFix) {
    const p = splitPools(teamIds, pools);
    if (perTeam) {
      let games = [];
      Object.entries(p).forEach(([pool, ids]) => {
        const pairs = perTeam >= ids.length - 1 ? roundRobinRounds(ids).flat() : partialPairs(ids, perTeam, oddFix);
        games = games.concat(pairs.map(([a, b]) => ({ id: uid('g'), stage: 'rr', pool: pools > 1 ? pool : null, round: 0, a, b })));
      });
      return { games: numberRounds(restFriendlyOrder(games)), pools: p };
    }
    const byPool = Object.entries(p).map(([pool, ids]) => roundRobinRounds(ids).map((pairs, ri) =>
      pairs.map(([a, b]) => ({ id: uid('g'), stage: 'rr', pool: pools > 1 ? pool : null, round: ri + 1, a, b }))));
    const maxR = Math.max(0, ...byPool.map(x => x.length));
    let games = [];
    for (let r = 0; r < maxR; r++) byPool.forEach(rounds => { if (rounds[r]) games = games.concat(rounds[r]); });
    return { games: restFriendlyOrder(games), pools: p };
  }

  // Standard bracket seed order: 4 → [1,4,2,3], 8 → [1,8,4,5,2,7,3,6]
  function seedOrder(size) {
    let order = [1, 2];
    while (order.length < size) {
      const n = order.length * 2 + 1;
      order = order.flatMap(s => [s, n - s]);
    }
    return order;
  }

  function roundName(roundsLeft) {
    return roundsLeft === 1 ? 'Final' : roundsLeft === 2 ? 'Semifinal' : roundsLeft === 3 ? 'Quarterfinal' : 'Round of ' + 2 ** roundsLeft;
  }

  // Bracket games for n seeded teams. Higher seeds get byes.
  // Each game has srcA/srcB: {seed:k} or {winner: gameId}.
  function buildBracketGames(n) {
    if (n < 2) return [];
    let size = 1; while (size < n) size *= 2;
    const totalRounds = Math.log2(size);
    const order = seedOrder(size);
    let sources = order.map(s => (s <= n ? { seed: s } : null));
    const games = [];
    for (let r = 1; r <= totalRounds; r++) {
      const next = [];
      for (let i = 0; i < sources.length; i += 2) {
        const A = sources[i], B = sources[i + 1];
        if (A && B) {
          const hasByes = r === 1 && n < size;
          const g = { id: uid('b'), stage: 'br', round: r, roundName: hasByes ? 'Play-in' : roundName(totalRounds - r + 1), srcA: A, srcB: B, a: null, b: null, k: games.length };
          games.push(g);
          next.push({ winner: g.id });
        } else next.push(A || B);
      }
      sources = next;
    }
    if (games.length) games[games.length - 1].champ = true;
    return games;
  }

  // Custom playoff, one game per line:  "Play-in: S4 v S5"  "Semifinal: S1 v W1"  "Final: W2 v W3"
  // S4 = seed 4, W1 = winner of playoff game 1 (line 1), L2 = loser of playoff game 2.
  // The game labelled "Final" (or the last line) decides the champion.
  // Returns { games, error }.
  function parsePlayoff(text) {
    const lines = String(text || '').split(/\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
    const games = [], labels = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(?:(.+?)\s*:\s*)?([SWL])\s*(\d+)\s*(?:v|vs\.?|-)\s*([SWL])\s*(\d+)\s*$/i);
      if (!m) return { games: [], error: `Line ${i + 1} ("${lines[i]}") should look like  Semifinal: S1 v W1` };
      const label = (m[1] || 'Game').trim();
      const src = (t, k) => {
        k = Number(k); t = t.toUpperCase();
        if (t === 'S') return k >= 1 ? { seed: k } : null;
        if (k < 1 || k > i) return null; // must point to an earlier line
        return t === 'W' ? { winner: games[k - 1].id } : { loser: games[k - 1].id };
      };
      const A = src(m[2], m[3]), B = src(m[4], m[5]);
      if (!A || !B) return { games: [], error: `Line ${i + 1}: W and L can only point to an earlier line (W1 = winner of line 1)` };
      if (!labels.includes(label)) labels.push(label);
      games.push({ id: uid('b'), stage: 'br', round: labels.indexOf(label) + 1, roundName: label, srcA: A, srcB: B, a: null, b: null, k: i });
    }
    if (!games.length) return { games: [], error: 'Add at least one playoff game' };
    const fin = games.slice().reverse().find(g => /^final$/i.test(g.roundName) || /championship/i.test(g.roundName)) || games[games.length - 1];
    fin.champ = true;
    return { games, error: null };
  }
  const maxSeed = games => Math.max(0, ...games.flatMap(g => [g.srcA, g.srcB]).map(s => (s && s.seed) || 0));

  function isFinal(g) { return g && g.final && g.sa != null && g.sb != null; }
  function winnerOf(g) {
    if (!isFinal(g) || !g.a || !g.b) return null;
    if (g.sa === g.sb) return null;
    return g.sa > g.sb ? g.a : g.b;
  }
  function loserOf(g) { const w = winnerOf(g); return w ? (w === g.a ? g.b : g.a) : null; }
  const brOrder = (x, y) => (x.k ?? x.round * 100) - (y.k ?? y.round * 100) || x.round - y.round;

  // ---------- Standings ----------
  function standings(teams, games, opts) {
    opts = opts || {};
    const manual = opts.manualOrder || {};
    const byeWins = opts.byeWins || {};
    const ids = opts.teamIds || teams.map(t => t.id);
    const rr = games.filter(g => g.stage === 'rr' && isFinal(g) && ids.includes(g.a) && ids.includes(g.b));
    const row = id => ({ id, name: (teams.find(t => t.id === id) || {}).name || '?', gp: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, byeWins: 0 });
    const tally = (set, gs, includeByes = false) => {
      const m = {}; set.forEach(id => { m[id] = row(id); });
      gs.forEach(g => {
        if (!m[g.a] || !m[g.b]) return;
        const A = m[g.a], B = m[g.b];
        A.gp++; B.gp++; A.pf += g.sa; A.pa += g.sb; B.pf += g.sb; B.pa += g.sa;
        if (g.sa > g.sb) { A.w++; B.l++; } else if (g.sb > g.sa) { B.w++; A.l++; } else { A.t++; B.t++; }
      });
      Object.values(m).forEach(r => {
        if (includeByes) {
          r.byeWins = Math.max(0, Number(byeWins[r.id]) || 0);
          r.w += r.byeWins;
        }
        const decisions = r.gp + r.byeWins;
        r.diff = r.pf - r.pa; r.pct = decisions ? (r.w + r.t / 2) / decisions : 0;
        // Per-game averages, so a team that played more games doesn't win tiebreakers just for that.
        r.avgDiff = r.gp ? r.diff / r.gp : 0; r.avgPf = r.gp ? r.pf / r.gp : 0;
      });
      return m;
    };
    const all = tally(ids, rr, true);
    const rows = Object.values(all);
    // Group by win %, break ties inside each group.
    rows.sort((a, b) => b.pct - a.pct);
    const out = [];
    for (let i = 0; i < rows.length;) {
      let j = i; while (j < rows.length && rows[j].pct === rows[i].pct) j++;
      const group = rows.slice(i, j);
      if (group.length > 1) {
        const gids = group.map(r => r.id);
        const h2h = tally(gids, rr.filter(g => gids.includes(g.a) && gids.includes(g.b)));
        group.forEach(r => { r.h2h = h2h[r.id].gp ? h2h[r.id].pct : 0.5; });
        group.sort((a, b) => b.h2h - a.h2h || b.avgDiff - a.avgDiff || b.avgPf - a.avgPf ||
          (manual[a.id] ?? 99) - (manual[b.id] ?? 99) || a.name.localeCompare(b.name));
        // Flag teams that are still dead even after every tiebreaker (needs coin flip).
        group.forEach(r => {
          r.coinFlip = group.some(o => o !== r && o.h2h === r.h2h && o.avgDiff === r.avgDiff && o.avgPf === r.avgPf &&
            (manual[o.id] == null || manual[r.id] == null || manual[o.id] === manual[r.id]) && (r.gp > 0));
        });
      }
      out.push(...group);
      i = j;
    }
    out.forEach((r, i) => { r.rank = i + 1; });
    return out;
  }

  // ---------- Whole-tournament helpers ----------
  // Default: Aldrich Assessment Rounds with open matchups (admin adds games on the day),
  // ranked by win %, then a 5-team playoff: 4 vs 5 play-in, semis 1 v 4 and 2 v 3, final.
  function defaultFormat() {
    return { v: 2, type: 'rr_bracket', pools: 1, matchups: 'manual', perTeam: 3, oddFix: 'extra',
      advance: 5, playoff: 'standard', playoffText: DEFAULT_PLAYOFF_TEXT, rrName: 'Aldrich Assessment' };
  }
  const DEFAULT_PLAYOFF_TEXT = 'Play-in: S4 v S5\nSemifinal: S1 v W1\nSemifinal: S2 v S3\nFinal: W2 v W3';
  const isManual = f => f && f.matchups === 'manual';
  function newTournament() {
    return {
      teams: [],
      format: defaultFormat(),
      schedule: { start: '10:00', gameMin: 25, gapMin: 5, breakStart: '14:00', breakMin: 30 },
      games: [],
      bracket: { started: false, seeds: [] },
      manualOrder: {},
      champion: null,
    };
  }

  function teamName(doc, id) { const t = (doc.teams || []).find(x => x.id === id); return t ? t.name : null; }

  function hasAnyScore(doc) { return (doc.games || []).some(g => g.sa != null || g.sb != null); }

  // Build (or rebuild) all games for the chosen format. Only before any score.
  function generateGames(doc) {
    const ids = doc.teams.map(t => t.id);
    const f = doc.format;
    let games = [];
    if (f.type === 'rr' || f.type === 'rr_bracket') {
      if (isManual(f)) {
        // Open matchups: keep games already added whose teams still exist.
        games = (doc.games || []).filter(g => g.stage === 'rr' && ids.includes(g.a) && ids.includes(g.b));
      } else games = buildPoolGames(ids, f.pools || 1, f.matchups === 'auto' ? f.perTeam : null, f.oddFix).games;
    }
    if (f.type === 'se') games = buildBracketGames(ids.length);
    if (f.type === 'rr_bracket') games = games.concat(playoffGames(doc).games);
    games.forEach((g, i) => { g.n = i + 1; g.sa = null; g.sb = null; g.final = false; });
    if (f.matchups) numberRounds(games.filter(g => g.stage === 'rr'));
    doc.games = games;
    doc.bracket = { started: false, seeds: f.type === 'se' ? ids.slice() : [] };
    doc.champion = null;
    return doc;
  }

  function playoffGames(doc) {
    const f = doc.format;
    if (f.playoff === 'custom') return parsePlayoff(f.playoffText);
    return { games: buildBracketGames(bracketSize(doc)), error: null };
  }

  // How many teams go to the bracket.
  function bracketSize(doc) {
    const n = doc.teams.length, f = doc.format;
    if (f.type === 'se') return n;
    if (f.type !== 'rr_bracket') return 0;
    if (f.playoff === 'custom') {
      const br = (doc.games || []).filter(g => g.stage === 'br');
      return Math.min(n, maxSeed(br.length ? br : parsePlayoff(f.playoffText).games));
    }
    if ((f.pools || 1) > 1) return Math.min(n, (f.advance || 4));
    return Math.min(n, Math.max(2, f.advance || 4));
  }

  // Bracket seeds from the round robin, in seed order.
  function seedsFromStandings(doc) {
    const size = bracketSize(doc);
    const f = doc.format;
    if ((f.pools || 1) > 1) {
      const pools = poolsOf(doc);
      const tables = Object.keys(pools).sort().map(p => standings(doc.teams, doc.games, { teamIds: pools[p], manualOrder: doc.manualOrder, byeWins: doc.byeWins }));
      const seeds = [];
      for (let r = 0; seeds.length < size && r < 8; r++) tables.forEach(t => { if (t[r] && seeds.length < size) seeds.push(t[r].id); });
      return seeds;
    }
    return standings(doc.teams, doc.games, { manualOrder: doc.manualOrder, byeWins: doc.byeWins }).slice(0, size).map(r => r.id);
  }

  function poolsOf(doc) {
    if ((doc.format.pools || 1) < 2 || doc.format.type === 'se') return { A: doc.teams.map(t => t.id) };
    if (!doc.games.some(g => g.stage === 'rr' && g.pool)) return splitPools(doc.teams.map(t => t.id), 2);
    const out = {};
    doc.games.filter(g => g.stage === 'rr').forEach(g => {
      const p = g.pool || 'A';
      out[p] = out[p] || [];
      [g.a, g.b].forEach(id => { if (!out[p].includes(id)) out[p].push(id); });
    });
    // keep team list order
    Object.keys(out).forEach(p => { out[p] = doc.teams.map(t => t.id).filter(id => out[p].includes(id)); });
    return out;
  }

  // Who *should* be in a bracket slot given current seeds + results (null if not decided yet).
  function resolveSource(doc, src) {
    if (!src) return null;
    if (src.seed) return doc.bracket.started ? doc.bracket.seeds[src.seed - 1] || null : null;
    if (src.winner) return winnerOf(doc.games.find(g => g.id === src.winner));
    if (src.loser) return loserOf(doc.games.find(g => g.id === src.loser));
    return null;
  }

  // Bracket games that are ready to be filled in (admin taps "Advance").
  function readyToAdvance(doc) {
    if (!doc.bracket.started) return [];
    return doc.games.filter(g => g.stage === 'br' && (!g.a || !g.b) &&
      resolveSource(doc, g.srcA) && resolveSource(doc, g.srcB));
  }

  function advance(doc) {
    readyToAdvance(doc).forEach(g => { g.a = resolveSource(doc, g.srcA); g.b = resolveSource(doc, g.srcB); });
    return doc;
  }

  function rrComplete(doc) { const rr = doc.games.filter(g => g.stage === 'rr'); return rr.length > 0 && rr.every(isFinal); }

  // ---------- Open matchups (admin builds the assessment rounds by hand) ----------
  function renumber(doc) { doc.games.forEach((g, k) => { g.n = k + 1; }); numberRounds(doc.games.filter(g => g.stage === 'rr')); return doc; }
  function poolOfTeam(doc, id) {
    if ((doc.format.pools || 1) < 2) return null;
    const p = splitPools(doc.teams.map(t => t.id), 2);
    return p.A.includes(id) ? 'A' : 'B';
  }
  // Add one game after the last assessment game (before the playoffs).
  function addGame(doc, a, b) {
    if (!a || !b || a === b) return null;
    const g = { id: uid('g'), stage: 'rr', pool: poolOfTeam(doc, a) === poolOfTeam(doc, b) ? poolOfTeam(doc, a) : null, round: 0, a, b, sa: null, sb: null, final: false };
    let at = -1; doc.games.forEach((x, i) => { if (x.stage === 'rr') at = i; });
    if (at < 0) at = doc.games.findIndex(x => x.stage === 'br') - 1;
    if (at < -1) at = doc.games.length - 1;
    doc.games.splice(at + 1, 0, g);
    renumber(doc);
    return g;
  }
  function removeGame(doc, id) {
    const g = doc.games.find(x => x.id === id);
    if (!g || g.stage !== 'rr' || g.sa != null || g.sb != null) return false;
    doc.games = doc.games.filter(x => x.id !== id);
    renumber(doc);
    return true;
  }
  function setGameTeams(doc, id, a, b) {
    const g = doc.games.find(x => x.id === id);
    if (!g || g.stage !== 'rr' || g.sa != null || g.sb != null || !a || !b || a === b) return false;
    g.a = a; g.b = b;
    const pa = poolOfTeam(doc, a); g.pool = pa === poolOfTeam(doc, b) ? pa : null;
    return true;
  }
  // Auto-fill: replaces every unscored assessment game so each team plays about perTeam games.
  function autoMatchups(doc, perTeam, oddFix) {
    if (doc.games.some(g => g.stage === 'rr' && (g.sa != null || g.sb != null))) return false;
    const fresh = buildPoolGames(doc.teams.map(t => t.id), doc.format.pools || 1, perTeam, oddFix).games;
    fresh.forEach(g => { g.sa = null; g.sb = null; g.final = false; });
    doc.games = fresh.concat(doc.games.filter(g => g.stage === 'br'));
    renumber(doc);
    return true;
  }
  // Rebuild only the playoff games (allowed until the playoffs start), keeping every assessment game and score.
  function rebuildPlayoff(doc) {
    if (doc.bracket.started || doc.games.some(g => g.stage === 'br' && (g.sa != null || g.sb != null))) return false;
    const pg = doc.format.type === 'rr_bracket' ? playoffGames(doc) : { games: [] };
    if (pg.error) return false;
    pg.games.forEach(g => { g.sa = null; g.sb = null; g.final = false; });
    doc.games = doc.games.filter(g => g.stage === 'rr').concat(pg.games);
    doc.bracket = { started: false, seeds: [] };
    doc.champion = null;
    renumber(doc);
    return true;
  }
  function gamesPerTeam(doc) {
    const c = {}; doc.teams.forEach(t => { c[t.id] = 0; });
    doc.games.filter(g => g.stage === 'rr').forEach(g => { if (g.a in c) c[g.a]++; if (g.b in c) c[g.b]++; });
    return c;
  }
  function pairKey(a, b) { return [a, b].sort().join('|'); }
  function duplicateGames(doc) {
    const seen = {}, d = [];
    doc.games.filter(g => g.stage === 'rr').forEach(g => { const k = pairKey(g.a, g.b); if (seen[k]) d.push(g); seen[k] = true; });
    return d;
  }

  function startBracket(doc) {
    doc.bracket.started = true;
    if (doc.format.type === 'rr_bracket') doc.bracket.seeds = seedsFromStandings(doc);
    doc.bracket.seedsFromRR = doc.format.type === 'rr_bracket';
    return advance(doc);
  }

  // Compare what has already advanced with what the results now say.
  // Returns a list of plain-English changes (empty = nothing changes).
  function advancementChanges(doc) {
    const changes = [];
    if (!doc.bracket.started) return changes;
    if (doc.bracket.seedsFromRR) {
      const now = seedsFromStandings(doc);
      now.forEach((id, i) => {
        if (doc.bracket.seeds[i] !== id) changes.push(`Seed ${i + 1} would become ${teamName(doc, id)} (was ${teamName(doc, doc.bracket.seeds[i]) || 'nobody'})`);
      });
    }
    // Simulate with new seeds, then walk the bracket in order.
    const sim = JSON.parse(JSON.stringify(doc));
    if (sim.bracket.seedsFromRR) sim.bracket.seeds = seedsFromStandings(sim);
    sim.games.filter(g => g.stage === 'br').sort(brOrder).forEach(g => {
      if (!g.a && !g.b) return;
      const A = resolveSource(sim, g.srcA), B = resolveSource(sim, g.srcB);
      if (A !== g.a || B !== g.b) {
        const label = `${g.roundName} (Game ${g.n})`;
        changes.push(`${label} would be ${teamName(sim, A) || 'TBD'} vs ${teamName(sim, B) || 'TBD'} instead of ${teamName(sim, g.a) || 'TBD'} vs ${teamName(sim, g.b) || 'TBD'}` +
          (g.sa != null ? ' — its score will be cleared' : ''));
        g.a = A; g.b = B;
        if (g.sa != null) { g.sa = null; g.sb = null; g.final = false; }
      }
    });
    if (doc.champion) {
      const fin = finalGame(sim);
      if (winnerOf(fin) !== doc.champion) changes.push(`Champion ${teamName(doc, doc.champion)} would be un-crowned`);
    }
    return changes;
  }

  // Apply the corrected advancement (after the admin confirmed the warning).
  function reconcile(doc) {
    if (!doc.bracket.started) return doc;
    if (doc.bracket.seedsFromRR) doc.bracket.seeds = seedsFromStandings(doc);
    doc.games.filter(g => g.stage === 'br').sort(brOrder).forEach(g => {
      if (!g.a && !g.b) return;
      const A = resolveSource(doc, g.srcA), B = resolveSource(doc, g.srcB);
      if (A !== g.a || B !== g.b) {
        g.a = A; g.b = B;
        g.sa = null; g.sb = null; g.final = false;
      }
    });
    if (doc.champion && winnerOf(finalGame(doc)) !== doc.champion) doc.champion = null;
    return doc;
  }

  function finalGame(doc) {
    const br = doc.games.filter(g => g.stage === 'br');
    if (!br.length) return null;
    const c = br.find(g => g.champ); if (c) return c;
    const maxR = Math.max(...br.map(g => g.round));
    return br.find(g => g.round === maxR);
  }

  // Who would be champion right now (null if not decided).
  function computedChampion(doc) {
    const t = doc.format.type;
    if (t === 'rr') {
      if (!doc.games.length || !rrComplete(doc)) return null;
      const s = standings(doc.teams, doc.games, { manualOrder: doc.manualOrder, byeWins: doc.byeWins });
      return s[0] && !s[0].coinFlip ? s[0].id : null;
    }
    return winnerOf(finalGame(doc));
  }

  // Next unplayed games in schedule order (both teams known).
  function upcoming(doc) {
    return doc.games.filter(g => !isFinal(g) && g.a && g.b);
  }

  // Game start times on one field. Skips the break window (eating contest).
  function scheduleTimes(doc) {
    const s = doc.schedule || {};
    const toMin = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
    let t = toMin(s.start || '10:00');
    const len = Number(s.gameMin) || 30, gap = Number(s.gapMin) || 0;
    const bS = s.breakStart ? toMin(s.breakStart) : null, bL = Number(s.breakMin) || 0;
    const times = {};
    doc.games.forEach(g => {
      if (bS != null && bL > 0 && t < bS + bL && t + len > bS) t = bS + bL;
      times[g.id] = t;
      t += len + gap;
    });
    return times;
  }
  function fmtTime(min) {
    if (min == null) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h >= 12 ? ' PM' : ' AM');
  }

  // Label for a slot that isn't filled yet ("Winner of Game 6", "Seed 2").
  function sourceLabel(doc, src) {
    if (!src) return 'TBD';
    if (src.seed) return teamName(doc, (doc.bracket.seeds || [])[src.seed - 1]) || `Seed ${src.seed}`;
    const g = doc.games.find(x => x.id === (src.winner || src.loser));
    return g ? `${src.loser ? 'Loser' : 'Winner'} of Game ${g.n}` : 'TBD';
  }

  function moveGame(doc, id, dir) {
    const i = doc.games.findIndex(g => g.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= doc.games.length) return doc;
    // A bracket game can't move before the games it depends on.
    const a = doc.games[i], b = doc.games[j];
    const dependsOn = (x, y) => [x.srcA, x.srcB].some(s => s && (s.winner === y.id || s.loser === y.id));
    if ((dir < 0 && dependsOn(a, b)) || (dir > 0 && dependsOn(b, a))) return doc;
    doc.games[i] = b; doc.games[j] = a;
    doc.games.forEach((g, k) => { g.n = k + 1; });
    if (a.stage === 'rr' || b.stage === 'rr') numberRounds(doc.games.filter(g => g.stage === 'rr'));
    return doc;
  }

  root.PPLogic = {
    // contest
    timerView, fmtClock, fmtCount, clampCount, rankContestants, tiedForFirst,
    // tournament
    roundRobinRounds, splitPools, buildPoolGames, seedOrder, buildBracketGames, standings,
    newTournament, generateGames, bracketSize, seedsFromStandings, poolsOf, resolveSource,
    readyToAdvance, advance, rrComplete, startBracket, advancementChanges, reconcile,
    finalGame, computedChampion, upcoming, scheduleTimes, fmtTime, sourceLabel, teamName,
    isFinal, winnerOf, loserOf, hasAnyScore, moveGame, uid,
    // open-ended format
    defaultFormat, DEFAULT_PLAYOFF_TEXT, isManual, partialPairs, parsePlayoff, playoffGames,
    addGame, removeGame, setGameTeams, rebuildPlayoff, autoMatchups, gamesPerTeam, duplicateGames, renumber,
  };
})(typeof window !== 'undefined' ? window : globalThis);
