/* Public page: read-only, live, mobile-first. */
(async function () {
  'use strict';
  const { $, $$, h, brandHeader, sponsorFooter, live, flip, tick, autoHeight, connectionBadge, rulesHtml, confetti } = window.PP;
  const V = window.PPViews, L = window.PPLogic, T = window.PP_THEME;

  const TABS = [['tourney', 'Tournament'], ['contest', 'Eating Contest'], ['rules', 'Rules']];
  let tab = (location.hash.match(/tab=(\w+)/) || [])[1] || null;

  $('#header').innerHTML = brandHeader(`<nav class="tabs" id="tabs">${TABS.map(([k, n]) => `<button class="tab" data-tab="${k}">${n}<span class="live-dot hidden" id="dot-${k}"></span></button>`).join('')}</nav>`);
  $('#footer').innerHTML = `<nav class="event-screen-footer wrap" aria-label="Event staff screens">
    <div class="event-screen-group"><h2>Event Staff</h2><a href="admin.html" target="_blank" rel="noreferrer">Admin</a><a href="judge.html" target="_blank" rel="noreferrer">Judge</a><a href="ref.html" target="_blank" rel="noreferrer">Ref / scorekeeper</a></div>
  </nav>${sponsorFooter()}`;
  $('#r-contest').innerHTML = rulesHtml();
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) setTab(b.dataset.tab, true); });
  autoHeight();

  function setTab(k, user) {
    if (!TABS.some(([x]) => x === k)) k = 'tourney';
    tab = k;
    TABS.forEach(([x]) => { $('#tab-' + x).classList.toggle('hidden', x !== k); });
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === k));
    if (user) history.replaceState(null, '', '#tab=' + k);
  }

  const prevCounts = {};
  let prevPublished = null, prevChamp, view = null, ready = false;

  const state = await live(() => { if (ready) render(); });
  if (!tab) {
    const v = L.timerView(state.timer, state.now());
    tab = (v.phase !== 'idle' || state.bec().results.published) ? 'contest' : 'tourney';
  }
  setTab(tab);
  ready = true;
  render();
  tick(state, v => { const old = view; view = v; if (tab === 'contest') window.PP.alarm(window.PP.phaseMoment(old, v), { ms: 3000 }); renderHero(); });

  function renderHero() {
    if (!view) return;
    const idle = view.phase === 'idle' && view.mode === 'main';
    $('#c-hero').innerHTML = V.contestHero(view, `<div class="meta">${idle ? h(T.event.contestTime) + ' · 8 minutes + 30 seconds of chewing' : h(T.event.contestTitle)}</div>`);
    $('#dot-contest').classList.toggle('hidden', !(view.phase === 'eating' || view.phase === 'chewing'));
  }

  function render() {
    $('#conn').innerHTML = connectionBadge(state);
    $('#updated').textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

    // Contest
    const board = $('#c-board');
    flip(board, () => { board.innerHTML = V.leaderboard(state); });
    state.contestants.forEach(c => {
      if (prevCounts[c.id] != null && c.main > prevCounts[c.id]) {
        const row = board.querySelector(`[data-key="${CSS.escape(c.id)}"]`);
        if (row) { row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump'); }
      }
      prevCounts[c.id] = c.main;
    });
    const pub = !!state.bec().results.published;
    $('#c-winner').innerHTML = pub ? V.winnerCard(state) : '';
    if (pub && prevPublished === false && $('#winner-card')) confetti($('#winner-card'));
    prevPublished = pub;

    // Tournament
    const doc = state.tourney(); V.setRrLabel(doc);
    $('#t-champ').innerHTML = V.championBanner(doc, state.photos);
    if (doc.champion && prevChamp === null && $('#champ-banner')) confetti($('#champ-banner'));
    prevChamp = doc.champion || null;
    $('#t-next').innerHTML = doc.champion ? '<p class="muted">The tournament is complete. Thanks for playing!</p>' : V.scheduleList(doc, { limit: 3 });
    const hasBracket = doc.games.some(g => g.stage === 'br');
    $('#t-tourney-grid').classList.toggle('no-bracket', !hasBracket);
    $('#t-bracket-card').classList.toggle('hidden', !hasBracket);
    $('#t-standings').innerHTML = V.standingsTables(doc, state.photos);
    $('#t-bracket').innerHTML = V.bracket(doc);
    $('#t-schedule').innerHTML = V.scheduleList(doc);
    $('#t-format').textContent = doc.teams.length ? `${doc.teams.length} teams · ${V.formatName(doc)} · one field` : '';
    $('#t-teams').innerHTML = V.teamsList(doc, state.photos);
    $('#r-tourney').innerHTML = `<p><b>Format:</b> ${h(V.formatName(doc))}.</p>
      <p>Standings are by win percentage (a tie counts as half a win). Ties in the standings are broken by head-to-head, then point difference, then points scored, then a coin flip.</p>
      <p>Every team plays for its own charity.</p>`;
  }
})();
