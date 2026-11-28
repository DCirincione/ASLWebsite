/* TV mode. ?show=contest | tourney | rotate */
(async function () {
  'use strict';
  const { $, $$, h, avatar, live, flip, tick, sponsorTiles, logoImg, phaseLabel, confetti, enableSound, beep } = window.PP;
  const V = window.PPViews, L = window.PPLogic, T = window.PP_THEME;
  const page = location.pathname.split('/').pop().toLowerCase();
  const fixedPageMode = page === 'tv-football.html' ? 'tourney' : page === 'tv-bec.html' ? 'contest' : null;
  const show = (fixedPageMode || window.PP_TV_SHOW || new URLSearchParams(location.search).get('show') || location.hash.replace('#', '') || 'rotate').toLowerCase();
  const stage = $('#stage'), body = $('#tv-body');

  // Scale the 1920×1080 stage to fit the screen.
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = `translate(${(innerWidth - 1920 * s) / 2}px, ${(innerHeight - 1080 * s) / 2}px) scale(${s})`;
  }
  addEventListener('resize', fit); fit();

  // Controls
  let sound = false;
  $('#b-sound').onclick = () => { sound = enableSound(); $('#b-sound').textContent = sound ? '🔊 Sound on' : '🔈 Sound off'; if (sound) beep(880, 120); };
  $('#b-full').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); };

  $('#tv-foot').innerHTML = `<span class="lab">Thanks to</span>${sponsorTiles()}`;

  let part = null, layout = '', view = null, slideIdx = 0, slideAt = Date.now(), rotateAt = Date.now();
  let lastTop = '';
  let prevLeader, prevPhase = null, prevCounts = {}, prevGames = null, prevPublished = null, prevChamp;


  function top(kicker, title, liveTag) {
    const sig = kicker + title + liveTag;
    if (sig === lastTop) return;
    lastTop = sig;
    $('#tv-top').innerHTML = `${logoImg(T.logos.aldrich, 'l1')}
      <div class="ttl"><div class="k">${h(kicker)}</div><h1>${h(title)}${liveTag ? '<span class="tv-live"><i></i>LIVE</span>' : ''}</h1></div>
      ${logoImg(T.logos.blackSheep, 'l2')}`;
  }

  function contestActive() {
    if (!view) return false;
    if (view.phase === 'eating' || view.phase === 'chewing' || view.paused) return true;
    if (view.mode === 'eatoff' && view.phase !== 'done') return true;
    const r = state.bec().results;
    if (r.published && r.at && state.now() - r.at < 5 * 60000) return true;
    if (view.phase === 'done' && !r.published) return true; // mouth check in progress
    return false;
  }

  function loop() {
    let want = show === 'contest' ? 'contest' : show === 'tourney' ? 'tourney' : null;
    if (!want) {
      if (contestActive()) want = 'contest';
      else {
        const secs = T.tv.rotateSeconds * 1000;
        if (Date.now() - rotateAt > secs) { rotateAt = Date.now(); part = part === 'contest' ? 'tourney' : 'contest'; layout = ''; }
        want = part || 'tourney';
      }
    }
    if (want !== part) { part = want; layout = ''; slideAt = Date.now(); }
    if (part === 'tourney') {
      if (Date.now() - slideAt > T.tv.slideSeconds * 1000) { slideAt = Date.now(); slideIdx++; layout = ''; }
    }
    render();
  }

  function onData() {
    detectScores();
    if (part === 'contest') { layout = layout.startsWith('contest-live') ? layout : ''; }
    render(true);
  }

  function render(dataChanged) {
    const off = state.connection === 'offline';
    let o = $('.tv-offline'); if (off && !o) stage.insertAdjacentHTML('beforeend', '<div class="tv-offline">Reconnecting…</div>'); if (!off && o) o.remove();
    if (part === 'contest') renderContest(dataChanged);
    else renderTourney();
  }

  /* ---------------- Contest ---------------- */
  function renderContest(dataChanged) {
    if (!view) return;
    const bec = state.bec();
    const pub = !!bec.results.published;
    const anyCount = state.contestants.some(c => c.main > 0);
    const mode = pub ? 'winner' : (view.phase === 'idle' && view.mode === 'main' && !anyCount ? 'meet' : 'live');
    top(T.event.contestTime.replace(' · ', ' · '), T.event.contestTitle, mode === 'live' && (view.phase === 'eating' || view.phase === 'chewing'));

    if (mode === 'winner') {
      if (layout !== 'contest-winner') {
        layout = 'contest-winner';
        const ranked = L.rankContestants(state.contestants), w = ranked[0];
        body.innerHTML = `<div class="tv-winner">
          <div class="hero"><div class="k">🏆 BEC Champion 🏆</div>${avatar(state.photos[w.id], w.name)}<div class="n">${h(w.name)}</div>
            <div class="c">${L.fmtCount(w.main)} sandwiches${w.in_eatoff ? ` · won the eat-off (${L.fmtCount(w.eatoff)})` : ''}</div></div>
          <ol class="tv-lb">${ranked.map(c => lbRow(c)).join('')}</ol></div>`;
        if (prevPublished === false || prevPublished === null) { confetti(stage, 220); if (sound) beep(660, 300, 3); }
      }
      prevPublished = true;
      return;
    }
    prevPublished = false;

    if (mode === 'meet') {
      if (layout !== 'contest-meet' || dataChanged) {
        layout = 'contest-meet';
        body.innerHTML = `<div class="tvc"><div class="tv-timer idle" id="tvt">${timerInner()}</div>
          <div><h2 class="display" style="font-size:54px;margin:0 0 10px;text-transform:uppercase">Meet the eaters</h2>
          <div class="meet" style="height:auto;grid-template-columns:repeat(5,1fr);gap:20px">${state.contestants.map(c => `<div class="p">${avatar(state.photos[c.id], c.name)}<b>${h(c.name)}</b></div>`).join('')}</div></div></div>`;
        $$('.meet .avatar').forEach(a => { a.style.width = a.style.height = '150px'; });
      }
      return;
    }

    if (layout !== 'contest-live') {
      layout = 'contest-live';
      body.innerHTML = `<div class="tvc"><div class="tv-timer" id="tvt"></div><ol class="tv-lb" id="tvlb"></ol></div>`;
      dataChanged = true;
    }
    updateTimerBox();
    if (dataChanged) {
      const lb = $('#tvlb');
      const ranked = L.rankContestants(state.contestants);
      flip(lb, () => { lb.innerHTML = ranked.map(c => lbRow(c)).join(''); });
      ranked.forEach(c => {
        if (prevCounts[c.id] != null && c.main > prevCounts[c.id]) {
          const row = lb.querySelector(`[data-key="${CSS.escape(c.id)}"]`);
          if (row) { row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump'); }
        }
        prevCounts[c.id] = c.main;
      });
      // New leader flash
      const top1 = ranked.filter(r => r.rank === 1 && r.main > 0);
      const leader = top1.length === 1 ? top1[0].id : null;
      if (prevLeader !== undefined && leader && leader !== prevLeader && (view.phase === 'eating' || view.phase === 'chewing')) {
        const c = top1[0];
        $$('.leader-flash').forEach(x => x.remove());
        stage.insertAdjacentHTML('beforeend', `<div class="leader-flash"><div class="k">New leader!</div><div class="n">${h(c.name)}</div></div>`);
        setTimeout(() => { $$('.leader-flash').forEach(x => x.remove()); }, 3300);
        if (sound) beep(988, 140, 2);
      }
      prevLeader = leader;
    }
  }

  function lbRow(c) {
    const eo = c.in_eatoff;
    return `<li class="${c.rank === 1 && c.main > 0 ? 'first' : ''}" data-key="${h(c.id)}"><span class="rk">${c.rank}</span>${avatar(state.photos[c.id], c.name)}
      <span class="nm">${h(c.name)}${eo ? `<span class="tag red">Eat-off ${L.fmtCount(c.eatoff)}</span>` : ''}</span><span class="ct">${L.fmtCount(c.main)}</span></li>`;
  }

  function timerInner() {
    const pct = view.total ? Math.min(100, (view.elapsed / view.total) * 100) : 0;
    const sub = view.phase === 'idle' ? (view.mode === 'eatoff' ? '1 minute · most sandwiches wins' : '8 minutes · 30 seconds chewing')
      : view.phase === 'chewing' ? 'Finish what\'s in your mouth!' : view.phase === 'done' ? 'Judges checking mouths…' : 'Most bacon, egg & cheese wins';
    return `<div class="phase">${h(phaseLabel(view))}</div><div class="clock">${L.fmtClock(view.remaining)}</div><div class="sub">${h(sub)}</div><div class="bar"><i style="width:${pct}%"></i></div>`;
  }
  function updateTimerBox() {
    const t = $('#tvt'); if (!t || !view) return;
    t.className = 'tv-timer ' + view.phase + (view.phase === 'eating' && view.remaining <= 10000 ? ' final10' : '');
    t.innerHTML = timerInner();
  }

  function onTick(old) {
    const moment = window.PP.phaseMoment(old, view);
    if (moment && show !== 'tourney') {
      if (part !== 'contest') { part = 'contest'; layout = ''; render(true); }
      window.PP.alarm(moment, { host: document.body, parent: stage, ms: 4500 }); // shake the page, not the scaled stage
    }
    if (part === 'contest') {
      if (layout === 'contest-live' || layout === 'contest-meet') updateTimerBox();
      // switch meet → live as soon as the clock starts
      if (old && old.phase !== view.phase) render(true);
    }
    if (sound && old) {
      if (old.phase === 'idle' && view.phase === 'eating') beep(523, 600, 1);
      if (view.phase === 'eating' && view.remaining <= 10000 && Math.ceil(view.remaining / 1000) !== Math.ceil(old.remaining / 1000)) beep(880, 90);
      if (old.phase === 'eating' && view.phase === 'chewing') beep(660, 250, 2);
      if (old.phase === 'chewing' && view.phase === 'done') beep(330, 1200, 1);
    }
  }

  /* ---------------- Tournament ---------------- */
  function slidesFor(doc) {
    if (doc.champion) return ['champ', 'champ', 'sponsors'];
    const s = [];
    if (doc.games.length) s.push('next');
    if (doc.format.type !== 'se' && doc.teams.length) s.push('standings');
    if (doc.games.some(g => g.stage === 'br')) s.push('bracket');
    s.push('sponsors');
    return s;
  }

  function renderTourney() {
    const doc = state.tourney(); V.setRrLabel(doc);
    const slides = slidesFor(doc);
    const k = slides[slideIdx % slides.length];
    const key = 'tourney-' + k + '-' + JSON.stringify([doc.games.map(g => [g.a, g.b, g.sa, g.sb, g.n]), doc.champion, doc.bracket.seeds, doc.teams.length, doc.schedule]);
    if (layout === key) return;
    layout = key;
    top(`${T.event.date} · ${T.event.place}`, 'Powder Puff Flag Football', !doc.champion && doc.games.some(L.isFinal));
    let html = '';
    if (k === 'champ') html = champSlide(doc);
    if (k === 'standings') html = `<h2>Standings</h2>${standingsSlide(doc)}`;
    if (k === 'bracket') html = `<h2>The <span>bracket</span></h2>${bracketSlide(doc)}`;
    if (k === 'next') html = nextSlide(doc);
    if (k === 'sponsors') html = sponsorSlide();
    body.innerHTML = `<div class="tv-dots">${slides.map((_, i) => `<i class="${i === slideIdx % slides.length ? 'on' : ''}"></i>`).join('')}</div><div class="slide">${html}</div>`;
    $$('.tv-bracket .bg').forEach((el, i) => { el.style.animationDelay = (i * 0.12) + 's'; });
    if (k === 'champ' && prevChamp !== doc.champion) { confetti(stage, 220); prevChamp = doc.champion; }
  }

  const logo = id => state.photos['team-' + id] ? `<img src="${state.photos['team-' + id]}" alt="">` : '';
  const charity = (doc, id) => ((doc.teams.find(t => t.id === id) || {}).charity || '');

  function standingsSlide(doc) {
    const pools = L.poolsOf(doc), keys = Object.keys(pools).sort();
    const adv = L.bracketSize(doc), per = keys.length > 1 ? Math.ceil(adv / keys.length) : adv;
    const table = ids => `<table class="tv-table${ids.length > 5 ? ' compact' : ''}"><thead><tr><th>#</th><th>Team</th><th>GP</th><th>W</th><th>L</th><th>T</th><th>+/-</th></tr></thead><tbody>${L.standings(doc.teams, doc.games, { teamIds: ids, manualOrder: doc.manualOrder, byeWins: doc.byeWins }).map(r => `
      <tr class="${doc.format.type === 'rr_bracket' && r.rank <= per ? 'adv' : ''}"><td>${r.rank}</td><td class="tm">${logo(r.id)}${h(r.name)}${r.byeWins ? ` <span class="tag">${r.byeWins} BYE ${r.byeWins === 1 ? 'WIN' : 'WINS'}</span>` : ''}${charity(doc, r.id) ? `<small>for ${h(charity(doc, r.id))}</small>` : ''}</td><td>${r.gp}</td><td>${r.w}</td><td>${r.l}</td><td>${r.t}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}</tbody></table>`;
    if (keys.length > 1) return `<div class="tv-pools">${keys.map(p => `<div><h3 style="font-size:34px;margin:0;color:var(--gold2)">POOL ${p}</h3>${table(pools[p])}</div>`).join('')}</div>`;
    return table(pools[keys[0]] || doc.teams.map(t => t.id));
  }

  function bracketSlide(doc) {
    const br = doc.games.filter(g => g.stage === 'br');
    const rounds = [...new Set(br.map(g => g.round))].sort((a, b) => a - b);
    return `<div class="tv-bracket">${rounds.map(r => {
      const gs = br.filter(g => g.round === r);
      return `<div class="rd"><h4>${h(gs[0].roundName)}</h4>${gs.map(g => {
        const w = L.winnerOf(g);
        const sl = (id, src, sc) => `<div class="sl${w && w === id ? ' win' : ''}${id ? '' : ' tbd'}"><span>${h(id ? L.teamName(doc, id) : L.sourceLabel(doc, src))}</span><span class="sc">${L.isFinal(g) ? sc : ''}</span></div>`;
        return `<div class="bg"><div class="gn">GAME ${g.n}</div>${sl(g.a, g.srcA, g.sa)}${sl(g.b, g.srcB, g.sb)}</div>`;
      }).join('')}</div>`;
    }).join('')}</div>`;
  }

  function nextSlide(doc) {
    const times = L.scheduleTimes(doc);
    const up = L.upcoming(doc);
    const g = up[0];
    const recent = doc.games.filter(L.isFinal).slice(-3).reverse();
    const pending = doc.games.filter(x => !L.isFinal(x)).slice(g ? 1 : 0, 6);
    const matchup = g ? `<div class="tv-matchup"><div class="lbl">Up next · ${L.fmtTime(times[g.id])} · ${h(V.gameLabel(g))}</div>
        <div style="margin-top:20px">${logo(g.a)}</div><div class="tm">${h(L.teamName(doc, g.a))}</div>${charity(doc, g.a) ? `<div class="ch">for ${h(charity(doc, g.a))}</div>` : ''}
        <div class="vs">VS</div>${logo(g.b)}<div class="tm">${h(L.teamName(doc, g.b))}</div>${charity(doc, g.b) ? `<div class="ch">for ${h(charity(doc, g.b))}</div>` : ''}</div>`
      : `<div class="tv-matchup"><div class="tm" style="font-size:70px">Waiting on results</div><div class="ch">Next matchup coming up</div></div>`;
    return `<h2>Game <span>day</span></h2><div class="tv-next">${matchup}
      <div>${recent.length ? `<h3 style="font-size:30px;margin:0 0 12px;color:var(--gold2);letter-spacing:.12em">LATEST RESULTS</h3><ul class="tv-sched">${recent.map(r => {
        const w = L.winnerOf(r);
        return `<li><span class="t">FINAL</span><span>${h(L.teamName(doc, r.a))} <b style="color:${w === r.a ? 'var(--gold)' : '#fff'}">${r.sa}</b> – <b style="color:${w === r.b ? 'var(--gold)' : '#fff'}">${r.sb}</b> ${h(L.teamName(doc, r.b))}</span></li>`;
      }).join('')}</ul>` : ''}
      ${pending.length ? `<h3 style="font-size:30px;margin:24px 0 12px;color:var(--gold2);letter-spacing:.12em">COMING UP</h3><ul class="tv-sched">${pending.slice(0, recent.length ? 2 : 4).map(x => `
        <li><span class="t">${L.fmtTime(times[x.id])}</span><span><small>${h(V.gameLabel(x))}</small>${h(x.a ? L.teamName(doc, x.a) : L.sourceLabel(doc, x.srcA))} vs ${h(x.b ? L.teamName(doc, x.b) : L.sourceLabel(doc, x.srcB))}</span></li>`).join('')}</ul>` : ''}</div></div>`;
  }

  function sponsorSlide() {
    return `<div class="tv-sponsors"><div class="k">Presented by</div>
      <div class="big">${logoImg(T.logos.aldrich, '')}${logoImg(T.logos.blackSheep, '')}</div>
      <div class="k">With thanks to</div>${sponsorTiles()}</div>`;
  }

  function champSlide(doc) {
    return `<div class="tv-champ"><div class="k">🏆 Powder Puff Champions 🏆</div>${logo(doc.champion)}<div class="n">${h(L.teamName(doc, doc.champion))}</div>
      ${charity(doc, doc.champion) ? `<div class="c">Playing for ${h(charity(doc, doc.champion))}</div>` : ''}</div>`;
  }

  // Pop-up when a result comes in.
  function detectScores() {
    const doc = state.tourney(); V.setRrLabel(doc);
    const now = {};
    doc.games.forEach(g => { now[g.id] = L.isFinal(g) ? `${g.sa}-${g.sb}` : ''; });
    if (prevGames) {
      const changed = doc.games.filter(g => now[g.id] && now[g.id] !== prevGames[g.id]);
      if (changed.length && (part === 'tourney' || show === 'tourney')) {
        const g = changed[changed.length - 1], w = L.winnerOf(g);
        $$('.score-pop').forEach(x => x.remove());
        stage.insertAdjacentHTML('beforeend', `<div class="score-pop"><div class="k">Final · Game ${g.n} · ${h(V.gameLabel(g))}</div>
          <div class="row"><div class="tm ${w === g.a ? 'w' : ''}">${h(L.teamName(doc, g.a))}</div><div class="s">${g.sa}</div><div class="dash">–</div><div class="s">${g.sb}</div><div class="tm ${w === g.b ? 'w' : ''}">${h(L.teamName(doc, g.b))}</div></div></div>`);
        setTimeout(() => $$('.score-pop').forEach(x => x.remove()), 7200);
        if (sound) beep(784, 160, 3);
      }
    }
    prevGames = now;
  }

  /* ---------------- Go ---------------- */
  const state = await live((s, p) => onData(p), { pollMs: 10000 });
  detectScores(); // remember current scores so only NEW results pop up
  tick(state, v => { const old = view; view = v; onTick(old); });
  setInterval(loop, 1000);
  loop();
})();
