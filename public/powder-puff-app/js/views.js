/* Powder Puff + BEC — shared building blocks for public, TV, admin and print pages. */
(function (root) {
  'use strict';
  const { h, avatar, phaseLabel } = root.PP;
  const L = root.PPLogic;

  /* ---------------- Contest ---------------- */
  function contestHero(v, extra) {
    const pct = v.total ? Math.min(100, (v.elapsed / v.total) * 100) : 0;
    return `<div class="contest-hero ${v.phase}${v.paused ? ' paused' : ''}">
      <div class="label">${h(phaseLabel(v))}</div>
      <div class="clock">${L.fmtClock(v.remaining)}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      ${extra || ''}
    </div>`;
  }

  function leaderboard(state, opts) {
    opts = opts || {};
    const ranked = L.rankContestants(state.contestants);
    if (!ranked.length) return `<p class="muted">Contestants will appear here.</p>`;
    const eo = state.timer && state.timer.mode === 'eatoff' || ranked.some(c => c.in_eatoff);
    const judges = (state.bec().judges) || {};
    return `<ol class="lb">${ranked.map(c => `
      <li class="lb-row${c.rank === 1 && c.main > 0 ? ' first' : ''}" data-key="${h(c.id)}">
        <span class="rank">${c.rank}</span>
        ${avatar(state.photos[c.id], c.name)}
        <span class="name">${h(c.name)}${c.tied && c.main > 0 && !(eo && c.in_eatoff) ? '<span class="tag">Tied</span>' : ''}${eo && c.in_eatoff ? `<span class="tag red">Eat-off ${L.fmtCount(c.eatoff)}</span>` : ''}
          ${opts.showJudge ? `<small>Judge ${c.judge || '–'}${judges[c.judge] ? ' · ' + h(judges[c.judge]) : ''}</small>` : ''}</span>
        <span class="count" data-count="${c.main}">${L.fmtCount(c.main)}</span>
      </li>`).join('')}</ol>`;
  }

  function winnerCard(state) {
    const ranked = L.rankContestants(state.contestants);
    const w = ranked[0];
    if (!w) return '';
    return `<div class="winner-card" id="winner-card">
      <div class="crown">🏆 BEC Eating Champion</div>
      ${avatar(state.photos[w.id], w.name)}
      <div class="wname">${h(w.name)}</div>
      <div class="wcount">${L.fmtCount(w.main)} sandwiches${w.in_eatoff ? ` · won the eat-off with ${L.fmtCount(w.eatoff)}` : ''}</div>
    </div>`;
  }

  /* ---------------- Tournament ---------------- */
  const tlogo = (photos, id) => photos && photos['team-' + id] ? `<img class="team-logo" src="${photos['team-' + id]}" alt="">` : '';
  const tname = (doc, id) => L.teamName(doc, id) || '';
  const charity = (doc, id) => ((doc.teams || []).find(t => t.id === id) || {}).charity || '';

  function standingsTables(doc, photos) {
    const f = doc.format || {};
    setRrLabel(doc);
    if (!doc.teams.length) return '<p class="muted">Teams will appear here.</p>';
    if (f.type === 'se') return '<p class="muted">Straight single elimination: see the bracket.</p>';
    const pools = L.poolsOf(doc);
    const keys = Object.keys(pools).sort();
    const adv = L.bracketSize(doc);
    const perPool = keys.length > 1 ? Math.ceil(adv / keys.length) : adv;
    return keys.map(p => {
      const rows = L.standings(doc.teams, doc.games, { teamIds: pools[p], manualOrder: doc.manualOrder, byeWins: doc.byeWins });
      return `${keys.length > 1 ? `<h3>Pool ${h(p)}</h3>` : ''}
      <table class="tbl"><thead><tr><th>#</th><th>Team</th><th class="num">GP</th><th class="num">W</th><th class="num">L</th><th class="num">T</th><th class="num hide-sm">PF</th><th class="num hide-sm">PA</th><th class="num">+/-</th></tr></thead>
      <tbody>${rows.map(r => `<tr class="${f.type === 'rr_bracket' && r.rank <= perPool ? 'adv' : ''}">
        <td>${r.rank}</td>
        <td class="team-cell">${tlogo(photos, r.id)}${h(r.name)}${r.coinFlip ? ' <span class="tag">Tie</span>' : ''}${r.byeWins ? ` <span class="tag">${r.byeWins} BYE ${r.byeWins === 1 ? 'WIN' : 'WINS'}</span>` : ''}${charity(doc, r.id) ? `<small>for ${h(charity(doc, r.id))}</small>` : ''}</td>
        <td class="num">${r.gp}</td><td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num">${r.t}</td>
        <td class="num hide-sm">${r.pf}</td><td class="num hide-sm">${r.pa}</td><td class="num">${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}</tbody></table>`;
    }).join('') + (f.type === 'rr_bracket' ? `<p class="muted" style="font-size:12px;margin:8px 0 0">Orange bar = currently in the playoff spots. Ranked by win %. Tiebreakers: head-to-head, point difference per game, points scored per game, then coin flip.${Object.values(doc.byeWins || {}).some(Boolean) ? ' A bye win counts in win percentage; GP shows games actually played.' : ''}</p>` : '');
  }

  function side(doc, g, which) {
    const id = which === 'a' ? g.a : g.b;
    const sc = which === 'a' ? g.sa : g.sb;
    const w = L.winnerOf(g);
    const name = id ? tname(doc, id) : L.sourceLabel(doc, which === 'a' ? g.srcA : g.srcB);
    const cls = L.isFinal(g) && w ? (w === id ? 'win' : 'lose') : '';
    return `<div class="side ${cls}"><span>${h(name)}</span><span class="sc">${L.isFinal(g) ? sc : ''}</span></div>`;
  }

  function gameLabel(g) {
    return g.stage === 'br' ? g.roundName : (g.pool ? `Pool ${g.pool} · ` : '') + (rrLabel ? rrLabel + ' · ' : '') + `Round ${g.round}`;
  }
  // Set by pages from the tournament's format (e.g. "Aldrich Assessment").
  let rrLabel = '';
  function setRrLabel(doc) { rrLabel = ((doc && doc.format) || {}).rrName || ''; }

  function scheduleList(doc, opts) {
    opts = opts || {};
    setRrLabel(doc);
    const times = L.scheduleTimes(doc);
    const next = L.upcoming(doc)[0];
    let games = doc.games;
    if (opts.limit) {
      const i = Math.max(0, games.findIndex(g => !L.isFinal(g)));
      games = games.slice(i, i + opts.limit);
    }
    if (!games.length) return '<p class="muted">The schedule will appear once teams are entered.</p>';
    return `<ul class="games">${games.map(g => `
      <li class="game${next && next.id === g.id ? ' next' : ''}${L.isFinal(g) ? ' done' : ''}">
        <div class="when"><b>${L.fmtTime(times[g.id]).replace(/ (AM|PM)/, '')}</b>${L.fmtTime(times[g.id]).slice(-2)}<br>G${g.n}</div>
        <div class="vs"><div class="label">${h(gameLabel(g))}${next && next.id === g.id ? ' · Up next' : ''}${L.isFinal(g) ? ' · Final' : ''}</div>${side(doc, g, 'a')}${side(doc, g, 'b')}</div>
      </li>`).join('')}</ul>`;
  }

  function bracket(doc) {
    const br = doc.games.filter(g => g.stage === 'br');
    if (!br.length) return '<p class="muted">This format has no bracket.</p>';
    const rounds = [...new Set(br.map(g => g.round))].sort((a, b) => a - b);
    return `<div class="bracket-scroll"><div class="bracket">${rounds.map(r => {
      const gs = br.filter(g => g.round === r);
      return `<div class="b-round"><h4>${h(gs[0].roundName)}</h4>${gs.map(g => {
        const w = L.winnerOf(g);
        const slot = (id, src, sc) => `<div class="b-slot${w && w === id ? ' win' : ''}${id ? '' : ' tbd'}"><span>${h(id ? tname(doc, id) : L.sourceLabel(doc, src))}</span><span class="sc">${L.isFinal(g) ? sc : ''}</span></div>`;
        return `<div class="b-game" data-key="${g.id}"><div class="bn">Game ${g.n}</div>${slot(g.a, g.srcA, g.sa)}${slot(g.b, g.srcB, g.sb)}</div>`;
      }).join('')}</div>`;
    }).join('')}</div></div>`;
  }

  function championBanner(doc, photos) {
    if (!doc.champion) return '';
    return `<div class="champ-banner" id="champ-banner">
      <div class="k">🏆 Powder Puff Champions</div>
      ${tlogo(photos, doc.champion)}
      <div class="n">${h(tname(doc, doc.champion))}</div>
      ${charity(doc, doc.champion) ? `<div class="c">Playing for ${h(charity(doc, doc.champion))}</div>` : ''}
    </div>`;
  }

  function teamsList(doc, photos) {
    if (!doc.teams.length) return '<p class="muted">Teams coming soon.</p>';
    return doc.teams.map(t => `<details class="card" style="padding:12px 16px;margin-bottom:8px">
      <summary style="font-weight:800;cursor:pointer">${tlogo(photos, t.id)}${h(t.name)}${t.charity ? ` <span class="muted" style="font-weight:600">· for ${h(t.charity)}</span>` : ''}</summary>
      ${(t.roster || []).length ? `<ul class="roster">${t.roster.map(p => `<li>${h(p)}</li>`).join('')}</ul>` : '<p class="muted">Roster coming soon.</p>'}
    </details>`).join('');
  }

  function formatName(doc) {
    const f = doc.format || {};
    setRrLabel(doc);
    if (f.type === 'rr_bracket' && f.rrName) return `${f.rrName} Rounds, then a ${L.bracketSize(doc)}-team playoff`;
    if (f.type === 'rr') return 'Round robin';
    if (f.type === 'se') return 'Single elimination';
    return `${(f.pools || 1) > 1 ? 'Pool play' : 'Round robin'}, then a ${L.bracketSize(doc)}-team bracket`;
  }

  root.PPViews = { contestHero, leaderboard, winnerCard, standingsTables, scheduleList, bracket, championBanner, teamsList, gameLabel, formatName, tlogo, side, setRrLabel };
})(window);
