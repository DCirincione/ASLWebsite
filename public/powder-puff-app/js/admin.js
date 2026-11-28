/* Admin page (Joe & Francis): full control of the contest and the tournament. */
(async function () {
  'use strict';
  const { $, $$, h, toast, avatar, live, tick, connectionBadge, logoImg } = window.PP;
  const V = window.PPViews, L = window.PPLogic, T = window.PP_THEME;
  const app = $('#app');
  const clone = v => JSON.parse(JSON.stringify(v));

  let pw = sessionStorage.getItem('ppAdminPw') || '';
  let who = localStorage.getItem('ppAdminWho') || '';
  let tab = sessionStorage.getItem('ppAdminTab') || 'contest';
  let view = null, ready = false;

  const state = await live((s, part) => { if (ready) onData(part); });
  const store = state.store;


  /* ====================== Login ====================== */
  function showLogin() {
    const names = ['Joe', 'Francis', 'Danny'];
    window.PP.pinScreen({
      logo: T.logos.aldrich, title: 'Admin',
      hint: store.demo ? 'Demo mode (not connected to the live database). The PIN is <b>demo</b>: tap "Use the keyboard".' : 'Enter the admin PIN.',
      extra: `<select class="in" id="who"><option value="">Who's this?</option>${names.map(n => `<option ${who === n ? 'selected' : ''}>${n}</option>`).join('')}<option value="Other" ${who && !names.includes(who) ? 'selected' : ''}>Other</option></select>`,
      check: async p => {
        const w = $('#who').value;
        if (!w) return 'Pick your name first (the log shows who changed what)';
        let accepted;
        try { accepted = await store.admin.login(p); }
        catch (e) { return window.PPStore.message(e); }
        if (!accepted) return 'Wrong PIN';
        pw = p; who = w;
        sessionStorage.setItem('ppAdminPw', p); localStorage.setItem('ppAdminWho', w);
        start();
        return true;
      },
    });
  }

  /* ====================== Shell ====================== */
  const TABS = [['contest', 'Eating Contest'], ['tourney', 'Tournament'], ['links', 'Links & PINs'], ['log', 'Log']];
  function start() {
    app.innerHTML = `
      <div class="admin-bar">
        <div class="row">${logoImg(T.logos.aldrich, '')}<b>Admin</b><span id="conn"></span>
          <span style="font-size:12px;opacity:.8">${h(who)} · <a href="#" id="logout" style="color:#fff">sign out</a></span></div>
        <nav class="admin-tabs">${TABS.map(([k, n]) => `<button class="tab" data-tab="${k}">${n}</button>`).join('')}</nav>
      </div>
      <main class="wrap" id="main"></main>`;
    $('.admin-tabs').onclick = e => { const b = e.target.closest('.tab'); if (b) setTab(b.dataset.tab); };
    $('#logout').onclick = e => { e.preventDefault(); sessionStorage.removeItem('ppAdminPw'); location.reload(); };
    ready = true;
    setTab(tab);
    tick(state, v => { view = v; renderTimer(); });
  }

  function setTab(k) {
    tab = k; sessionStorage.setItem('ppAdminTab', k);
    $$('.admin-tabs .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === k));
    const main = $('#main');
    if (k === 'contest') main.innerHTML = contestShell();
    if (k === 'tourney') main.innerHTML = tourneyShell();
    if (k === 'links') { main.innerHTML = '<div class="card"><p>Loading links…</p></div>'; renderLinks(); }
    if (k === 'log') { main.innerHTML = '<div class="card"><h2>Change log</h2><div id="log">Loading…</div></div>'; renderLog(); }
    onData('all');
  }

  // Don't re-draw a section while someone is typing in it.
  const editing = el => el && (el.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) || el.querySelector('.dirty'));

  function onData() {
    const c = $('#conn'); if (c) c.innerHTML = connectionBadge(state);
    if (tab === 'contest') { renderCounts(); renderEatoff(); renderResults(); if (!editing($('#setup-c'))) renderContestSetup(); renderTimer(true); }
    if (tab === 'tourney') renderTourney();
  }

  async function act(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r; }
    catch (e) { toast(window.PPStore.message(e), 'error'); return undefined; }
  }

  // Save a change to a document (tournament or contest settings). Retries if someone else saved first.
  async function mutate(key, note, fn) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = state.docs[key];
      const data = clone(cur.data);
      if (fn(data) === false) return false;
      try {
        const v = await store.admin.save(pw, who, key, data, cur.version, note);
        state.docs[key] = { data, version: v };
        onData('docs');
        return true;
      } catch (e) {
        if (window.PPStore.message(e) === 'stale') { Object.assign(state, await store.load()); continue; }
        toast(window.PPStore.message(e), 'error');
        return false;
      }
    }
    toast('Someone else is making changes. Try again.', 'error');
    return false;
  }

  function modal(title, body, buttons) {
    return new Promise(resolve => {
      const back = document.createElement('div');
      back.className = 'modal-back';
      back.innerHTML = `<div class="modal"><h3>${h(title)}</h3><div>${body}</div>
        <div class="btn-row" style="margin-top:14px;justify-content:flex-end">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${h(b.label)}</button>`).join('')}</div></div>`;
      document.body.appendChild(back);
      back.onclick = e => {
        const b = e.target.closest('[data-i]');
        if (b) { back.remove(); resolve(buttons[b.dataset.i].value); }
        else if (e.target === back) { back.remove(); resolve(null); }
      };
    });
  }
  const confirmBox = (title, body, yes, cls) => modal(title, body, [{ label: 'Cancel', cls: 'ghost', value: false }, { label: yes || 'Yes', cls: cls || 'orange', value: true }]);

  // Shrink a picked photo so it's small enough to sync instantly.
  function shrinkImage(file, size, fit) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = size; c.height = size;
        const x = c.getContext('2d');
        let s, sx = 0, sy = 0, sw = img.width, sh = img.height, dx = 0, dy = 0, dw = size, dh = size;
        if (fit === 'contain') {
          s = Math.min(size / img.width, size / img.height); dw = img.width * s; dh = img.height * s; dx = (size - dw) / 2; dy = (size - dh) / 2;
        } else {
          s = Math.min(img.width, img.height); sx = (img.width - s) / 2; sy = (img.height - s) / 2; sw = sh = s;
        }
        x.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
        URL.revokeObjectURL(img.src);
        resolve(fit === 'contain' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not read that image'));
      img.src = URL.createObjectURL(file);
    });
  }

  /* ====================== CONTEST ====================== */
  function contestShell() {
    return `
      <div class="grid2">
        <div class="card"><h2>Timer</h2><div class="timer-admin"><div id="t-hero"></div><div id="t-ctl"></div></div></div>
        <div class="card"><h2>Results</h2><div id="results"></div><h3>Tie? Eat-off</h3><div id="eatoff"></div></div>
      </div>
      <div class="card"><h2>Live counts</h2>
        <p class="muted" style="margin-top:-6px">Judges count on their phones. You can change any count here at any time, including after the lock for the mouth check and partial-sandwich calls.</p>
        <div id="counts"></div></div>
      <div class="card" id="setup-c"></div>
      <div class="card"><h2>Start over</h2><p class="muted">Sets every count to 0 and resets the timer. Contestants, photos and judges stay.</p>
        <button class="btn red" id="reset-contest">Reset contest</button></div>`;
  }

  let lastTimerSig = '';
  function renderTimer(force) {
    if (tab !== 'contest' || !view || !$('#t-hero')) return;
    $('#t-hero').innerHTML = V.contestHero(view, `<div class="meta">${view.mode === 'eatoff' ? 'Eat-off' : 'Main contest'} · ${L.fmtClock(state.timer.eat_ms)} + ${Math.round(state.timer.chew_ms / 1000)}s chewing · judges ${view.judgesOpen ? '<b style="color:#4ade80">can count</b>' : '<b style="color:#f87171">locked</b>'}</div>`);
    const sig = [view.phase, view.paused, view.locked, view.mode, state.timer.running].join('|');
    if (!force && sig === lastTimerSig) return;
    lastTimerSig = sig;
    const t = state.timer, running = t.running && view.phase !== 'done';
    $('#t-ctl').innerHTML = `
      <div class="btn-row">
        ${!running && view.phase !== 'done' ? `<button class="btn green big" data-t="start">${view.phase === 'idle' ? '▶ Start ' + (view.mode === 'eatoff' ? 'eat-off' : L.fmtClock(t.eat_ms)) : '▶ Resume'}</button>` : ''}
        ${running ? `<button class="btn gold big" data-t="pause">❚❚ Pause</button>` : ''}
        <button class="btn ghost" data-t="reset">↺ Reset timer</button>
        ${view.locked ? `<button class="btn ghost" data-t="unlock">🔓 Unlock judges</button>` : `<button class="btn ghost" data-t="lock">🔒 Lock judges now</button>`}
      </div>
      <details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Timer lengths</summary>
        <div class="btn-row" style="margin-top:8px">
          <label>Eating <input class="in" id="eat-min" type="number" min="1" max="30" value="${Math.round((t.mode === 'main' ? t.eat_ms : 480000) / 60000)}" style="width:70px"> min</label>
          <label>Chewing <input class="in" id="chew-sec" type="number" min="0" max="120" value="${Math.round((t.mode === 'main' ? t.chew_ms : 30000) / 1000)}" style="width:70px"> sec</label>
        </div><p class="muted" style="font-size:12px">New lengths apply when you tap Reset timer.</p></details>`;
  }

  app.addEventListener('click', async e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const a = b.dataset.t;
    if (a === 'reset' && view.phase !== 'idle' && !(await confirmBox('Reset the timer?', 'The clock goes back to the start. Counts are <b>not</b> changed.', 'Reset timer', 'red'))) return;
    const o = a === 'reset' ? { eat_ms: Number($('#eat-min').value || 8) * 60000, chew_ms: Number($('#chew-sec').value || 30) * 1000 } : {};
    b.disabled = true;
    await act(() => store.admin.timer(pw, who, a, o));
    Object.assign(state, await store.load());
    renderTimer(true); onData('timer');
  });

  function renderCounts() {
    const box = $('#counts');
    if (!box || editing(box)) return;
    const ranked = L.rankContestants(state.contestants);
    const judges = state.bec().judges || {};
    if (!ranked.length) { box.innerHTML = '<p class="muted">Add contestants below first.</p>'; return; }
    box.innerHTML = `<table class="adm-table"><tbody>${ranked.map(c => `
      <tr data-id="${h(c.id)}">
        <td style="width:34px;font-family:var(--display);font-size:20px">${c.rank}</td>
        <td style="width:52px">${avatar(state.photos[c.id], c.name)}</td>
        <td><b>${h(c.name)}</b><br><span class="muted" style="font-size:12px">Judge ${c.judge || '–'} ${h(judges[c.judge] || '')}</span></td>
        <td><div class="counter-adm">
          <button class="btn small ghost" data-c="main" data-d="-0.5">−½</button>
          <span class="v">${L.fmtCount(c.main)}</span>
          <button class="btn small ghost" data-c="main" data-d="0.5">+½</button>
          <button class="btn small" data-c="main" data-d="1">+1</button>
        </div>
        ${c.in_eatoff ? `<div class="counter-adm" style="margin-top:4px"><span class="tag red">Eat-off</span>
          <button class="btn small ghost" data-c="eatoff" data-d="-0.5">−½</button><span class="v">${L.fmtCount(c.eatoff)}</span>
          <button class="btn small ghost" data-c="eatoff" data-d="0.5">+½</button><button class="btn small" data-c="eatoff" data-d="1">+1</button></div>` : ''}
        </td></tr>`).join('')}</tbody></table>`;
  }

  app.addEventListener('click', async e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const id = b.closest('tr').dataset.id, f = b.dataset.c, d = Number(b.dataset.d);
    const c = state.contestants.find(x => x.id === id);
    const v = L.clampCount(c[f] + d);
    c[f] = v; renderCounts();
    await act(() => store.admin.setCount(pw, who, id, f === 'main' ? v : null, f === 'eatoff' ? v : null));
  });

  function renderEatoff() {
    const box = $('#eatoff');
    if (!box || editing(box)) return;
    const tied = L.tiedForFirst(state.contestants);
    const inEo = state.contestants.filter(c => c.in_eatoff);
    box.innerHTML = `
      ${tied.length ? `<div class="note"><b>Tie for first:</b> ${tied.map(c => h(c.name)).join(', ')} with ${L.fmtCount(tied[0].main)}. Run a 1-minute eat-off.</div>` : '<p class="muted" style="margin:0 0 6px">Only needed if there\'s a tie for first.</p>'}
      ${inEo.length ? `<p>In the eat-off now: <b>${inEo.map(c => h(c.name)).join(', ')}</b></p>` : ''}
      <details ${tied.length ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">Set up an eat-off</summary>
        <div style="margin:8px 0">${state.contestants.map(c => `<label style="display:block;padding:3px 0"><input type="checkbox" class="eo-pick" value="${h(c.id)}" ${tied.some(t => t.id === c.id) ? 'checked' : ''}> ${h(c.name)} (${L.fmtCount(c.main)})</label>`).join('')}</div>
        <button class="btn orange" id="eo-go">Set up 1-minute eat-off</button>
        <p class="muted" style="font-size:12px">This puts the timer in eat-off mode (1:00 + 30s chewing). Then tap Start. Judges count the eat-off on their phones. Main counts are kept.</p>
      </details>`;
    $('#eo-go').onclick = async () => {
      const ids = $$('.eo-pick:checked').map(x => x.value);
      if (ids.length < 2) return toast('Pick at least 2 eaters', 'error');
      await act(() => store.admin.timer(pw, who, 'eatoff', { ids, eat_ms: 60000, chew_ms: 30000 }), 'Eat-off ready. Tap Start when they’re set.');
      Object.assign(state, await store.load()); onData('all');
    };
  }

  function renderResults() {
    const box = $('#results');
    if (!box) return;
    const pub = !!state.bec().results.published;
    const ranked = L.rankContestants(state.contestants);
    const top = ranked.filter(r => r.rank === 1);
    const unresolved = top.length > 1 && ranked[0].main > 0;
    box.innerHTML = `
      ${ranked[0] && ranked[0].main > 0 ? `<p>Leader: <b>${h(top.map(t => t.name).join(' & '))}</b> with ${L.fmtCount(ranked[0].main)}</p>` : '<p class="muted">No counts yet.</p>'}
      ${unresolved ? '<div class="note red">There\'s still a tie for first. Run an eat-off before showing results.</div>' : ''}
      ${pub ? `<p><b style="color:var(--green)">✓ Results are showing</b> on the public page and TV.</p><button class="btn ghost" id="pub-off">Hide results</button>`
        : `<button class="btn orange big" id="pub-on" ${ranked[0] && ranked[0].main > 0 ? '' : 'disabled'}>🏆 Show winner &amp; final standings</button>
           <p class="muted" style="font-size:12px">Do this after the mouth check and any final changes.</p>`}`;
    const on = $('#pub-on'), off = $('#pub-off');
    if (on) on.onclick = async () => {
      if (unresolved && !(await confirmBox('Still tied', 'There\'s a tie for first. Show results anyway?', 'Show anyway'))) return;
      if (!state.timer.locked && (view.phase === 'eating' || view.phase === 'chewing')) {
        if (!(await confirmBox('Clock is still running', 'Show results while the clock is still running?', 'Show anyway'))) return;
      }
      mutate('bec', 'Showed contest results', d => { d.results = { published: true, at: Date.now() }; });
    };
    if (off) off.onclick = () => mutate('bec', 'Hid contest results', d => { d.results = { published: false }; });
  }

  function renderContestSetup() {
    const box = $('#setup-c');
    if (!box) return;
    const judges = state.bec().judges || {};
    const rows = state.contestants.length ? state.contestants : Array.from({ length: 10 }, (_, i) => ({ id: 'c' + L.uid('').slice(0, 6) + i, name: '', judge: (i % 3) + 1 }));
    box.innerHTML = `<h2>Contestants &amp; judges</h2>
      <h3>Judge names</h3>
      <div class="btn-row">${[1, 2, 3].map(n => `<label style="flex:1;min-width:150px">Judge ${n}<input class="in jname" data-n="${n}" value="${h(judges[n] || '')}" placeholder="Name"></label>`).join('')}</div>
      <h3>Contestants <span class="muted" style="text-transform:none;letter-spacing:0">(tap a circle to add a photo)</span></h3>
      <table class="adm-table" id="c-rows"><thead><tr><th>Photo</th><th>Name</th><th>Judge</th><th></th></tr></thead>
      <tbody>${rows.map(c => crow(c)).join('')}</tbody></table>
      <div class="btn-row" style="margin-top:10px">
        <button class="btn ghost small" id="c-add">+ Add contestant</button>
        <button class="btn ghost small" id="c-even">Spread evenly across judges</button>
      </div>
      <div class="btn-row" style="margin-top:12px"><button class="btn orange" id="c-save">Save contestants &amp; judges</button></div>
      <p class="muted" style="font-size:12px">Each contestant has exactly one judge, so two judges can never change the same counter. Changing a judge takes effect on their phone right away.</p>`;
    box.oninput = e => e.target.classList.add('dirty');
    $('#c-add').onclick = () => { $('#c-rows tbody').insertAdjacentHTML('beforeend', crow({ id: 'c' + L.uid('').slice(0, 6), name: '', judge: 1 })); box.querySelector('tbody tr:last-child input').classList.add('dirty'); };
    $('#c-even').onclick = () => { $$('#c-rows .c-judge').forEach((s, i) => { s.value = (i % 3) + 1; s.classList.add('dirty'); }); };
    box.onclick = async e => {
      const rm = e.target.closest('.c-rm');
      if (rm) { rm.closest('tr').remove(); box.querySelector('input').classList.add('dirty'); }
    };
    box.onchange = async e => {
      const inp = e.target.closest('.c-photo');
      if (!inp || !inp.files[0]) return;
      const id = inp.closest('tr').dataset.id;
      const data = await act(() => shrinkImage(inp.files[0], 240, 'cover'));
      if (!data) return;
      await act(() => store.admin.setPhoto(pw, id, data), 'Photo saved');
      state.photos[id] = data;
      inp.closest('.photo-pick').innerHTML = avatar(data, '') + '<input type="file" accept="image/*" class="c-photo">';
    };
    $('#c-save').onclick = async () => {
      const list = $$('#c-rows tbody tr').map(tr => ({ id: tr.dataset.id, name: $('.c-name', tr).value.trim(), judge: Number($('.c-judge', tr).value) })).filter(c => c.name);
      const jn = {}; $$('.jname').forEach(i => { jn[i.dataset.n] = i.value.trim(); });
      const removed = state.contestants.filter(c => !list.some(x => x.id === c.id) && (c.main > 0));
      if (removed.length && !(await confirmBox('Remove contestants with counts?', `${removed.map(c => h(c.name)).join(', ')} already have sandwiches counted. Remove anyway?`, 'Remove', 'red'))) return;
      const ok = await act(() => store.admin.setContestants(pw, who, list));
      if (ok === undefined) return;
      await mutate('bec', 'Saved judge names', d => { d.judges = jn; });
      $$('.dirty', box).forEach(x => x.classList.remove('dirty'));
      Object.assign(state, await store.load());
      toast('Saved', 'ok'); renderContestSetup(); onData('all');
    };
  }
  function crow(c) {
    return `<tr data-id="${h(c.id)}">
      <td><label class="photo-pick">${avatar(state.photos[c.id], c.name || '?')}<input type="file" accept="image/*" class="c-photo"></label></td>
      <td><input class="in c-name" value="${h(c.name)}" placeholder="Name"></td>
      <td><select class="in c-judge" style="width:76px">${[1, 2, 3].map(n => `<option value="${n}" ${c.judge === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
      <td><button class="btn small ghost c-rm" title="Remove">✕</button></td></tr>`;
  }

  app.addEventListener('click', async e => {
    if (!e.target.closest('#reset-contest')) return;
    if (!(await confirmBox('Reset the whole contest?', 'Every count goes to 0, the eat-off is cleared, results are hidden and the timer resets. This can\'t be undone.', 'Reset everything', 'red'))) return;
    await act(() => store.admin.resetContest(pw, who), 'Contest reset');
    Object.assign(state, await store.load()); onData('all');
  });

  /* ====================== TOURNAMENT ====================== */
  function tourneyShell() {
    return `
      <div class="card"><div class="btn-row" style="justify-content:space-between">
        <h2 style="margin:0">Tournament</h2>
        <div class="btn-row"><button class="btn ghost small" id="undo">↶ Undo last change</button>
        <a class="btn ghost small" href="print.html" target="_blank">🖨 Print backup</a></div></div>
        <div id="t-status" style="margin-top:10px"></div></div>
      <div class="card"><h2>Games &amp; scores</h2><div id="t-games"></div></div>
      <div class="grid2">
        <div class="card"><h2>Standings</h2><div id="t-stand"></div></div>
        <div class="card"><h2>Bracket</h2><div id="t-br"></div></div>
      </div>
      <div class="card" id="t-teams"></div>
      <div class="card" id="t-format"></div>`;
  }

  function renderTourney() {
    const doc = state.tourney();
    renderTStatus(doc);
    const g = $('#t-games'); if (g && !editing(g)) renderGames(doc);
    if ($('#t-stand')) $('#t-stand').innerHTML = V.standingsTables(doc, state.photos) + tiebreakEditor(doc);
    if ($('#t-br')) $('#t-br').innerHTML = V.bracket(doc);
    const tt = $('#t-teams'); if (tt && !editing(tt)) renderTeams(doc);
    const tf = $('#t-format'); if (tf && !editing(tf)) renderFormat(doc);
  }

  function renderTStatus(doc) {
    const box = $('#t-status'); if (!box) return;
    const f = doc.format, parts = [];
    if (!doc.teams.length) parts.push('<div class="note">Start by adding teams below.</div>');
    else parts.push(`<p style="margin:0 0 8px">${doc.teams.length} teams · ${h(V.formatName(doc))} · ${doc.games.length} games</p>`);
    const needsBracket = (f.type === 'rr_bracket' || f.type === 'se') && !doc.bracket.started && doc.games.some(g => g.stage === 'br');
    if (needsBracket) {
      const ready = f.type === 'se' || L.rrComplete(doc);
      parts.push(`<div class="note">${f.type === 'se' ? 'Seeds follow the team order below (top = seed 1).' : ready ? `All ${h(f.rrName || 'round-robin')} games are final. Seed the playoffs when you're ready.` : `Playoff seeds come from the standings (win %) once the ${h(f.rrName || 'round-robin')} games are done.`}
        <div class="btn-row" style="margin-top:8px"><button class="btn orange" id="start-br">${f.type === 'se' ? 'Start bracket' : 'Seed bracket from standings'}</button></div></div>`);
    }
    const rdy = L.readyToAdvance(doc);
    if (rdy.length) parts.push(`<div class="note"><b>${rdy.length} bracket game${rdy.length > 1 ? 's are' : ' is'} ready.</b> ${rdy.map(g => `Game ${g.n}: ${h(L.teamName(doc, L.resolveSource(doc, g.srcA)))} vs ${h(L.teamName(doc, L.resolveSource(doc, g.srcB)))}`).join(' · ')}
      <div class="btn-row" style="margin-top:8px"><button class="btn orange" id="advance">Advance winners →</button></div></div>`);
    const champ = L.computedChampion(doc);
    if (champ && !doc.champion) parts.push(`<div class="note"><b>${h(L.teamName(doc, champ))}</b> won. <div class="btn-row" style="margin-top:8px"><button class="btn gold" id="crown">🏆 Crown champion &amp; show on TV</button></div></div>`);
    if (doc.champion) parts.push(`<div class="note">🏆 Champion: <b>${h(L.teamName(doc, doc.champion))}</b> <button class="btn ghost small" id="uncrown">Un-crown</button></div>`);
    box.innerHTML = parts.join('');
    const sb = $('#start-br');
    if (sb) sb.onclick = async () => {
      if (f.type === 'rr_bracket' && !L.rrComplete(doc) && !(await confirmBox('Round robin isn\'t finished', 'Some games before the playoffs have no final score. Seed the playoffs anyway?', 'Seed anyway'))) return;
      const s = L.standings(doc.teams, doc.games, { manualOrder: doc.manualOrder, byeWins: doc.byeWins });
      const size = L.bracketSize(doc);
      if (f.type === 'rr_bracket' && s.slice(0, size + 1).some(r => r.coinFlip) && !(await confirmBox('Unbroken tie', 'Some teams are tied on every tiebreaker. Set the coin-flip order under Standings first, or continue with the current order?', 'Continue'))) return;
      const seeds = f.type === 'se' ? doc.teams.map(t => t.id) : L.seedsFromStandings(doc);
      if (!(await confirmBox('Start the bracket?', `<ol>${seeds.map(id => `<li>${h(L.teamName(doc, id))}</li>`).join('')}</ol>`, 'Start bracket'))) return;
      mutate('tourney', 'Started bracket', d => { L.startBracket(d); });
    };
    const adv = $('#advance');
    if (adv) adv.onclick = () => mutate('tourney', 'Advanced winners: ' + rdy.map(g => 'Game ' + g.n).join(', '), d => { L.advance(d); });
    const cr = $('#crown');
    if (cr) cr.onclick = () => mutate('tourney', 'Crowned champion ' + L.teamName(doc, champ), d => { d.champion = L.computedChampion(d); });
    const un = $('#uncrown');
    if (un) un.onclick = () => mutate('tourney', 'Un-crowned champion', d => { d.champion = null; });
  }

  function addGameForm(doc) {
    const f = doc.format || {};
    if (f.type === 'se' || !doc.teams.length) return '';
    const opts = `<option value="">Pick a team…</option>` + doc.teams.map(t => `<option value="${h(t.id)}">${h(t.name)}</option>`).join('');
    const per = L.gamesPerTeam(doc), dups = L.duplicateGames(doc);
    return `<div class="note" style="margin-bottom:10px"><b>${h(f.rrName || 'Round robin')} matchups</b>${L.isManual(f) ? ' · you pick who plays whom' : ''}
      <div class="btn-row" style="margin-top:8px">
        <select class="in" id="ag-a" style="width:auto">${opts}</select><b>vs</b>
        <select class="in" id="ag-b" style="width:auto">${opts}</select>
        <button class="btn small orange" id="ag-add">+ Add game</button></div>
      <p class="muted" style="font-size:12px;margin:8px 0 0">Games so far: ${doc.teams.map(t => `${h(t.name)} <b>${per[t.id] || 0}</b>`).join(' · ')}.
      New games go after the last ${h(f.rrName || 'round-robin')} game, before the playoffs. Tap ✕ on a game with no score to remove it.
      Use ▲ ▼ to set the playing order.</p>
      ${dups.length ? `<p style="color:var(--red,#d7263d);font-size:12px;margin:6px 0 0">Heads up: ${dups.map(g => `Game ${g.n}`).join(', ')} repeat${dups.length === 1 ? 's' : ''} a matchup.</p>` : ''}</div>`;
  }

  function renderGames(doc) {
    const box = $('#t-games');
    if (!doc.games.length) { box.innerHTML = addGameForm(doc) + '<p class="muted">' + (doc.teams.length ? 'No games yet. Add matchups above, or use Auto-fill in Format &amp; schedule.' : 'Games appear after you save teams.') + '</p>'; wireAddGame(); return; }
    const times = L.scheduleTimes(doc);
    box.innerHTML = addGameForm(doc) + doc.games.map((g, i) => {
      const ready = g.a && g.b;
      const fin = L.isFinal(g);
      return `<div class="adm-game${fin ? ' final' : ''}" data-g="${g.id}">
        <div class="meta"><b>G${g.n}</b>${L.fmtTime(times[g.id])}<br>${h(V.gameLabel(g))}</div>
        <div class="teams">
          <div class="t"><span>${h(g.a ? L.teamName(doc, g.a) : L.sourceLabel(doc, g.srcA))}</span>${ready ? `<input class="in score-in" type="number" inputmode="numeric" min="0" data-s="a" value="${g.sa ?? ''}">` : ''}</div>
          <div class="t"><span>${h(g.b ? L.teamName(doc, g.b) : L.sourceLabel(doc, g.srcB))}</span>${ready ? `<input class="in score-in" type="number" inputmode="numeric" min="0" data-s="b" value="${g.sb ?? ''}">` : ''}</div>
        </div>
        <div class="ctl">
          ${ready ? `<button class="btn small ${fin ? 'ghost' : 'green'}" data-act="save">${fin ? 'Update' : 'Final ✓'}</button>` : '<span class="muted" style="font-size:11px">Waiting</span>'}
          ${fin ? '<button class="btn small ghost" data-act="clear">Clear</button>' : ''}
          ${g.stage === 'rr' && g.sa == null && g.sb == null ? '<button class="btn small ghost" data-act="remove" title="Remove this game">✕</button>' : ''}
          ${!fin ? `<div class="btn-row" style="gap:4px"><button class="btn small ghost" data-act="up" ${i ? '' : 'disabled'} title="Move earlier">▲</button><button class="btn small ghost" data-act="down" title="Move later">▼</button></div>` : ''}
        </div></div>`;
    }).join('');
    box.oninput = e => { if (!e.target.closest('#ag-a,#ag-b')) e.target.classList.add('dirty'); };
    wireAddGame();
  }
  function wireAddGame() {
    const add = $('#ag-add'); if (!add) return;
    add.onclick = async () => {
      const a = $('#ag-a').value, b = $('#ag-b').value;
      if (!a || !b) return toast('Pick both teams', 'error');
      if (a === b) return toast('Pick two different teams', 'error');
      const doc = state.tourney();
      if (doc.bracket.started) return toast('The playoffs have started', 'error');
      const ok = await mutate('tourney', `Added game: ${L.teamName(doc, a)} vs ${L.teamName(doc, b)}`, d => { if (!L.addGame(d, a, b)) return false; });
      if (ok) { toast('Game added', 'ok'); renderGames(state.tourney()); renderTourney(); }
    };
  }

  app.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b || tab !== 'tourney') return;
    const row = b.closest('[data-g]'), id = row.dataset.g;
    const doc = state.tourney();
    const g = doc.games.find(x => x.id === id);
    const act2 = b.dataset.act;
    if (act2 === 'remove') {
      if (!(await confirmBox('Remove this game?', `Game ${g.n}: ${h(L.teamName(doc, g.a))} vs ${h(L.teamName(doc, g.b))}`, 'Remove', 'red'))) return;
      await mutate('tourney', `Removed Game ${g.n}: ${L.teamName(doc, g.a)} vs ${L.teamName(doc, g.b)}`, d => { if (!L.removeGame(d, id)) return false; });
      return renderGames(state.tourney());
    }
    if (act2 === 'up' || act2 === 'down') {
      await mutate('tourney', `Moved Game ${g.n} ${act2 === 'up' ? 'earlier' : 'later'}`, d => { L.moveGame(d, id, act2 === 'up' ? -1 : 1); });
      return renderGames(state.tourney());
    }
    let sa = null, sb = null, note;
    if (act2 === 'save') {
      sa = row.querySelector('[data-s=a]').value; sb = row.querySelector('[data-s=b]').value;
      if (sa === '' || sb === '') return toast('Enter both scores', 'error');
      sa = Number(sa); sb = Number(sb);
      if (!(sa >= 0 && sb >= 0 && sa < 200 && sb < 200)) return toast('Scores must be 0–199', 'error');
      if (g.stage === 'br' && sa === sb) return toast('Bracket games can\'t end in a tie', 'error');
      note = `Game ${g.n}: ${L.teamName(doc, g.a)} ${sa} – ${sb} ${L.teamName(doc, g.b)}${L.isFinal(g) ? ` (was ${g.sa}–${g.sb})` : ''}`;
    } else if (act2 === 'clear') {
      if (!(await confirmBox('Clear this score?', `Game ${g.n} goes back to unplayed.`, 'Clear', 'red'))) return;
      note = `Cleared Game ${g.n} score (was ${g.sa}–${g.sb})`;
    } else return;
    // Check whether this changes who advanced, and warn first.
    const test = clone(doc);
    const tg = test.games.find(x => x.id === id);
    Object.assign(tg, act2 === 'save' ? { sa, sb, final: true } : { sa: null, sb: null, final: false });
    const changes = L.advancementChanges(test);
    if (changes.length && !(await confirmBox('This changes who advanced', `<p>Saving this score changes the bracket:</p><ul>${changes.map(c => `<li>${h(c)}</li>`).join('')}</ul><p>Update the bracket?</p>`, 'Save & update bracket', 'red'))) return;
    const ok = await mutate('tourney', note + (changes.length ? ' · bracket updated' : ''), d => {
      const x = d.games.find(y => y.id === id);
      Object.assign(x, act2 === 'save' ? { sa, sb, final: true } : { sa: null, sb: null, final: false });
      if (changes.length) L.reconcile(d);
    });
    if (ok) { toast('Saved', 'ok'); renderGames(state.tourney()); }
  });

  app.addEventListener('click', async e => {
    if (!e.target.closest('#undo')) return;
    if (!(await confirmBox('Undo the last tournament change?', 'This puts the tournament back exactly how it was before the last change.', 'Undo'))) return;
    const note = await act(() => store.admin.undo(pw, who, 'tourney'));
    if (note === undefined) return;
    if (note === null) return toast('Nothing to undo', 'error');
    Object.assign(state, await store.load());
    toast('Undid: ' + note, 'ok'); renderGames(state.tourney()); onData('docs');
  });

  function tiebreakEditor(doc) {
    const rows = L.standings(doc.teams, doc.games, { manualOrder: doc.manualOrder, byeWins: doc.byeWins }).filter(r => r.coinFlip || doc.manualOrder[r.id] != null);
    if (!rows.length) return '';
    return `<div class="note" style="margin-top:12px"><b>Coin flip needed.</b> These teams are tied on every tiebreaker. Enter the coin-flip order (1 = higher).
      ${rows.map(r => `<div class="btn-row" style="margin-top:6px"><input class="in mo" data-id="${r.id}" type="number" min="1" max="8" style="width:70px" value="${doc.manualOrder[r.id] ?? ''}"> ${h(r.name)}</div>`).join('')}
      <button class="btn small orange" id="mo-save" style="margin-top:8px">Save coin-flip order</button></div>`;
  }
  app.addEventListener('click', e => {
    if (!e.target.closest('#mo-save')) return;
    const m = {}; $$('.mo').forEach(i => { if (i.value !== '') m[i.dataset.id] = Number(i.value); });
    const changes = (() => { const t = clone(state.tourney()); t.manualOrder = { ...t.manualOrder, ...m }; return L.advancementChanges(t); })();
    mutate('tourney', 'Set coin-flip order', d => { d.manualOrder = { ...d.manualOrder, ...m }; if (changes.length) L.reconcile(d); });
  });

  function renderTeams(doc) {
    const box = $('#t-teams');
    const locked = L.hasAnyScore(doc);
    const teams = doc.teams.length ? doc.teams : Array.from({ length: 5 }, (_, i) => ({ id: 't' + L.uid('').slice(0, 5) + i, name: '', charity: '', roster: [] }));
    box.innerHTML = `<h2>Teams</h2>
      ${locked ? '<div class="note">Games have started, so you can edit names, charities, rosters and logos, but not add or remove teams.</div>' : '<p class="muted" style="margin-top:-6px">Any number of teams (2 or more). You can add or remove teams until the first score is entered. Matchups you already added are kept.</p>'}
      <div id="team-rows">${teams.map((t, i) => teamRow(t, i, locked)).join('')}</div>
      ${locked ? '' : '<button class="btn ghost small" id="t-add" style="margin-top:8px">+ Add team</button>'}
      <div class="btn-row" style="margin-top:12px"><button class="btn orange" id="t-save">Save teams</button></div>`;
    box.oninput = e => e.target.classList.add('dirty');
    const add = $('#t-add');
    if (add) add.onclick = () => {
      if ($$('#team-rows .team-row').length >= 32) return toast('32 teams max', 'error');
      $('#team-rows').insertAdjacentHTML('beforeend', teamRow({ id: 't' + L.uid('').slice(0, 6), name: '', charity: '', roster: [] }, $$('#team-rows .team-row').length, false));
    };
    box.onclick = e => { const rm = e.target.closest('.t-rm'); if (rm) { rm.closest('.team-row').remove(); box.querySelector('input').classList.add('dirty'); } };
    box.onchange = async e => {
      const inp = e.target.closest('.t-logo');
      if (!inp || !inp.files[0]) return;
      const id = inp.closest('.team-row').dataset.id;
      const data = await act(() => shrinkImage(inp.files[0], 200, 'contain'));
      if (!data) return;
      await act(() => store.admin.setPhoto(pw, 'team-' + id, data), 'Logo saved');
      state.photos['team-' + id] = data;
      inp.closest('.photo-pick').innerHTML = `<img class="avatar" src="${data}" style="border-radius:10px;object-fit:contain;background:#fff"><input type="file" accept="image/*" class="t-logo">`;
    };
    $('#t-save').onclick = async () => {
      const list = $$('#team-rows .team-row').map(r => ({
        id: r.dataset.id, name: $('.t-name', r).value.trim(), charity: $('.t-charity', r).value.trim(),
        roster: $('.t-roster', r).value.split(/\n|,/).map(s => s.trim()).filter(Boolean),
      })).filter(t => t.name);
      const cur = state.tourney();
      if (!L.hasAnyScore(cur) && list.length < 2) return toast('Enter at least 2 teams', 'error');
      if (L.hasAnyScore(cur)) {
        await mutate('tourney', 'Edited team details', d => { d.teams = d.teams.map(t => ({ ...t, ...(list.find(x => x.id === t.id) || {}) })); });
      } else {
        await mutate('tourney', `Saved ${list.length} teams`, d => {
          // First save on the new version: switch to the Aldrich Assessment format (open matchups).
          if (!d.format || d.format.v !== 2) d.format = L.defaultFormat();
          d.teams = list; L.generateGames(d);
        });
      }
      $$('.dirty', box).forEach(x => x.classList.remove('dirty'));
      toast('Teams saved', 'ok'); renderTourney(); renderGames(state.tourney());
    };
  }
  function teamRow(t, i, locked) {
    const logo = state.photos['team-' + t.id];
    return `<div class="team-row" data-id="${h(t.id)}" style="border-top:1px solid var(--line);padding:10px 0;display:grid;grid-template-columns:52px 1fr auto;gap:10px;align-items:start">
      <label class="photo-pick" title="Team logo (optional)">${logo ? `<img class="avatar" src="${logo}" style="border-radius:10px;object-fit:contain;background:#fff">` : `<div class="avatar initials" style="border-radius:10px;font-size:11px">LOGO</div>`}<input type="file" accept="image/*" class="t-logo"></label>
      <div style="display:grid;gap:6px">
        <input class="in t-name" placeholder="Team name" value="${h(t.name)}">
        <input class="in t-charity" placeholder="Charity they play for" value="${h(t.charity)}">
        <textarea class="in t-roster" placeholder="Roster: one player per line">${h((t.roster || []).join('\n'))}</textarea>
      </div>
      ${locked ? '' : '<button class="btn small ghost t-rm" title="Remove">✕</button>'}</div>`;
  }

  function renderFormat(doc) {
    const box = $('#t-format');
    const locked = L.hasAnyScore(doc);
    const f = { ...L.defaultFormat(), ...(doc.format.v === 2 ? {} : { matchups: 'full', advance: doc.format.advance || 4, playoff: 'standard', rrName: '' }), ...doc.format };
    const s = doc.schedule;
    const n = doc.teams.length;
    const brLocked = doc.bracket.started || doc.games.some(g => g.stage === 'br' && (g.sa != null || g.sb != null));
    const sel = (a, b) => (String(a) === String(b) ? 'selected' : '');
    const parsed = L.parsePlayoff(f.playoffText);
    box.innerHTML = `<h2>Format &amp; schedule</h2>
      ${doc.format.v !== 2 ? '<div class="note">This tournament still uses the old format. Tap <b>Use Aldrich default</b> to switch to the Aldrich Assessment Rounds (open matchups) with a 4 v 5 play-in.</div>' : ''}
      <div class="btn-row"><button class="btn small gold" id="f-default" ${locked ? 'disabled' : ''}>Use Aldrich default</button>
        <span class="muted" style="font-size:12px">Assessment Rounds (you pick matchups, ranked by win %) → 4 v 5 play-in → semis 1 v 4 and 2 v 3 → final</span></div>

      <h3>1 · Before the playoffs</h3>
      ${locked ? '<div class="note">Games have started, so this part is locked. (You can still add or remove games with no score in Games &amp; scores.)</div>' : ''}
      <label class="f">Format</label>
      <select class="in" id="f-type" ${locked ? 'disabled' : ''}>
        <option value="rr_bracket" ${sel(f.type, 'rr_bracket')}>Assessment / round-robin games, then playoffs</option>
        <option value="rr" ${sel(f.type, 'rr')}>Assessment / round-robin games only (best win % wins)</option>
        <option value="se" ${sel(f.type, 'se')}>Straight single elimination</option>
      </select>
      <div class="btn-row" style="margin-top:6px">
        <label>Name <input class="in" id="f-name" value="${h(f.rrName)}" placeholder="Round robin" style="width:200px" ${locked ? 'disabled' : ''}></label>
        <label>Pools <select class="in" id="f-pools" style="width:auto" ${locked || f.type === 'se' ? 'disabled' : ''}><option value="1" ${sel(f.pools, 1)}>1</option><option value="2" ${sel(f.pools, 2)}>2 pools</option></select></label>
      </div>
      <label class="f">Matchups (who plays whom)</label>
      <select class="in" id="f-match" ${locked || f.type === 'se' ? 'disabled' : ''}>
        <option value="manual" ${sel(f.matchups, 'manual')}>Open: I'll add games one at a time (Games &amp; scores → + Add game)</option>
        <option value="auto" ${sel(f.matchups, 'auto')}>Auto-fill: each team plays a set number of games</option>
        <option value="full" ${sel(f.matchups, 'full')}>Everyone plays everyone</option>
      </select>
      <div class="btn-row" style="margin-top:6px">
        <label>Games per team (auto-fill) <input class="in" id="f-per" type="number" min="1" max="${Math.max(1, n - 1)}" value="${f.perTeam}" style="width:70px"></label>
        <label>If it doesn't divide evenly <select class="in" id="f-odd" style="width:auto"><option value="extra" ${sel(f.oddFix, 'extra')}>one team plays one extra</option><option value="fewer" ${sel(f.oddFix, 'fewer')}>one team plays one fewer</option></select></label>
        <button class="btn small" id="f-autofill" ${doc.games.some(g => g.stage === 'rr' && (g.sa != null || g.sb != null)) ? 'disabled' : ''}>Auto-fill matchups now</button>
      </div>
      <p class="muted" style="font-size:12px">Auto-fill replaces the games with no score. With ${n || 'N'} teams × ${f.perTeam} games, ${n && (n * f.perTeam) % 2 ? `that's odd, so the last team listed plays ${f.oddFix === 'fewer' ? 'one fewer' : 'one extra'}. ` : ''}Standings use win %, so uneven game counts stay fair.</p>
      ${locked ? '' : '<button class="btn orange" id="f-save">Save format</button>'}

      <h3>2 · Playoffs</h3>
      ${brLocked ? '<div class="note">The playoffs have started, so this part is locked. (Undo to change it.)</div>' : '<p class="muted" style="margin-top:-6px;font-size:12px">You can change this any time before the playoffs start, even after games are played.</p>'}
      <label class="f">Playoff style</label>
      <select class="in" id="p-style" ${brLocked || f.type !== 'rr_bracket' ? 'disabled' : ''}>
        <option value="standard" ${sel(f.playoff, 'standard')}>Standard bracket: top seeds get byes, the rest play in</option>
        <option value="custom" ${sel(f.playoff, 'custom')}>Custom: I'll write the matchups</option>
      </select>
      <div id="p-std" style="margin-top:6px;${f.playoff === 'custom' ? 'display:none' : ''}">
        <label>Teams in playoffs <select class="in" id="p-adv" style="width:auto" ${brLocked ? 'disabled' : ''}>${Array.from({ length: Math.max(1, n - 1) }, (_, i) => i + 2).map(k => `<option ${sel(f.advance, k)}>${k}</option>`).join('')}</select></label>
        <p class="muted" style="font-size:12px">5 teams = 4 v 5 play-in, then 1 v play-in winner and 2 v 3, then the final. 4 teams = no play-in.</p>
      </div>
      <div id="p-cus" style="margin-top:6px;${f.playoff === 'custom' ? '' : 'display:none'}">
        <textarea class="in" id="p-text" style="min-height:110px;font-family:monospace" ${brLocked ? 'disabled' : ''}>${h(f.playoffText)}</textarea>
        <p class="muted" style="font-size:12px">One game per line: <b>Name: X v Y</b>. <b>S4</b> = seed 4, <b>W1</b> = winner of line 1, <b>L2</b> = loser of line 2. The line called "Final" crowns the champion. Example 3rd-place game: <code>3rd place: L2 v L3</code></p>
        <div id="p-check" style="font-size:12px">${parsed.error ? `<span style="color:#d7263d">${h(parsed.error)}</span>` : '✓ ' + parsed.games.length + ' playoff games'}</div>
      </div>
      ${brLocked ? '' : '<button class="btn orange" id="p-save" style="margin-top:8px">Save playoffs</button>'}
      <p class="muted" style="font-size:12px">Right now: ${n ? previewCount(doc) : ''}</p>
      <h3>Schedule (one field)</h3>
      <div class="btn-row">
        <label>First game <input class="in" id="s-start" type="time" value="${h(s.start)}" style="width:auto"></label>
        <label>Game length <input class="in" id="s-game" type="number" min="5" max="120" value="${s.gameMin}" style="width:80px"> min</label>
        <label>Between games <input class="in" id="s-gap" type="number" min="0" max="60" value="${s.gapMin}" style="width:80px"> min</label>
      </div>
      <div class="btn-row" style="margin-top:6px">
        <label>Eating contest break at <input class="in" id="s-bstart" type="time" value="${h(s.breakStart || '')}" style="width:auto"></label>
        <label>for <input class="in" id="s-blen" type="number" min="0" max="120" value="${s.breakMin}" style="width:80px"> min</label>
      </div>
      <button class="btn" id="s-save" style="margin-top:10px">Save schedule times</button>
      <p class="muted" style="font-size:12px">Changing times never changes games or scores. Use ▲ ▼ on a game to change the order.</p>`;
    box.oninput = box.onchange = e => {
      e.target.classList.add('dirty');
      if (e.target.id === 'p-style') { $('#p-std').style.display = e.target.value === 'custom' ? 'none' : ''; $('#p-cus').style.display = e.target.value === 'custom' ? '' : 'none'; }
      if (e.target.id === 'p-text') { const p = L.parsePlayoff(e.target.value); $('#p-check').innerHTML = p.error ? `<span style="color:#d7263d">${h(p.error)}</span>` : '✓ ' + p.games.length + ' playoff games'; }
    };
    const clean = () => $$('.dirty', box).forEach(x => x.classList.remove('dirty'));
    const redraw = () => { clean(); renderTourney(); renderGames(state.tourney()); renderFormat(state.tourney()); };
    const readTop = () => ({ type: $('#f-type').value, pools: Number($('#f-pools').value) || 1, rrName: $('#f-name').value.trim(),
      matchups: $('#f-match').value, perTeam: Math.max(1, Number($('#f-per').value) || 3), oddFix: $('#f-odd').value });
    const readPlayoff = () => ({ playoff: $('#p-style').value, advance: Number($('#p-adv').value) || 4, playoffText: $('#p-text').value });
    $('#f-default').onclick = async () => {
      if (!doc.teams.length) return toast('Add teams first', 'error');
      if (!(await confirmBox('Use the Aldrich default?', 'Aldrich Assessment Rounds with open matchups (games you already added are kept), ranked by win %, then a 4 v 5 play-in, semis and a final.', 'Use default'))) return;
      await mutate('tourney', 'Format: Aldrich default', d => { if (L.hasAnyScore(d)) return false; d.format = L.defaultFormat(); L.generateGames(d); });
      redraw();
    };
    const fs = $('#f-save');
    if (fs) fs.onclick = async () => {
      if (!doc.teams.length) return toast('Add teams first', 'error');
      const nf = { ...f, ...readTop(), ...readPlayoff(), v: 2 };
      if (nf.type === 'se') nf.pools = 1;
      if (nf.playoff === 'custom' && L.parsePlayoff(nf.playoffText).error) return toast('Fix the custom playoff first', 'error');
      const rebuilds = nf.matchups !== 'manual' && doc.games.some(g => g.stage === 'rr');
      if (rebuilds && !(await confirmBox('Rebuild the games?', `This replaces the current ${h(f.rrName || 'round-robin')} games.`, 'Rebuild'))) return;
      await mutate('tourney', `Format: ${nf.type}, ${nf.matchups} matchups${nf.pools > 1 ? ', 2 pools' : ''}`, d => {
        if (L.hasAnyScore(d)) { toast('Games have started', 'error'); return false; }
        d.format = nf; L.generateGames(d);
      });
      redraw();
    };
    $('#f-autofill').onclick = async () => {
      if (!doc.teams.length) return toast('Add teams first', 'error');
      const t = readTop();
      if (doc.games.some(g => g.stage === 'rr') && !(await confirmBox('Replace the matchups?', 'Auto-fill replaces every game that has no score yet.', 'Auto-fill', 'red'))) return;
      await mutate('tourney', `Auto-filled matchups: ${t.perTeam} games per team`, d => {
        d.format = { ...f, ...d.format, perTeam: t.perTeam, oddFix: t.oddFix, v: 2 };
        if (!L.autoMatchups(d, t.perTeam, t.oddFix)) { toast('Some games already have scores', 'error'); return false; }
      });
      redraw();
    };
    const ps = $('#p-save');
    if (ps) ps.onclick = async () => {
      const p = readPlayoff();
      if (p.playoff === 'custom') { const r = L.parsePlayoff(p.playoffText); if (r.error) return toast(r.error, 'error'); }
      await mutate('tourney', `Playoffs: ${p.playoff === 'custom' ? 'custom' : p.advance + ' teams'}`, d => {
        d.format = { ...f, ...d.format, ...p, v: 2 };
        if (!L.rebuildPlayoff(d)) { toast('The playoffs have started', 'error'); return false; }
      });
      redraw();
    };
    $('#s-save').onclick = async () => {
      const ns = { start: $('#s-start').value || '10:00', gameMin: Number($('#s-game').value) || 30, gapMin: Number($('#s-gap').value) || 0, breakStart: $('#s-bstart').value || '', breakMin: Number($('#s-blen').value) || 0 };
      await mutate('tourney', 'Updated schedule times', d => { d.schedule = ns; });
      $$('.dirty', box).forEach(x => x.classList.remove('dirty'));
      toast('Times saved', 'ok'); renderTourney(); renderGames(state.tourney());
    };
  }
  function previewCount(doc) {
    const rr = doc.games.filter(g => g.stage === 'rr').length, br = doc.games.filter(g => g.stage === 'br').length;
    const times = L.scheduleTimes(doc), last = doc.games[doc.games.length - 1];
    return `${rr ? rr + ' round-robin games' : ''}${rr && br ? ' + ' : ''}${br ? br + ' bracket games' : ''}${last ? `, last game starts about ${L.fmtTime(times[last.id])}.` : ''}`;
  }

  /* ====================== LINKS ====================== */
  async function renderLinks() {
    let codes = [];
    try { codes = await store.admin.judgeCodes(pw); } catch (e) { toast(window.PPStore.message(e), 'error'); }
    let refs = [], refErr = '';
    try { refs = await store.admin.refs(pw); } catch (e) { refErr = window.PPStore.message(e); }
    const judges = state.bec().judges || {};
    $('#main').innerHTML = `
      ${refErr ? `<div class="card"><div class="note red">${h(refErr)}</div></div>` : ''}
      <div class="card"><h2>Admin PIN</h2>
        <p class="muted" style="margin-top:-6px">Everyone who runs the admin page (Joe, Francis, Danny) uses this PIN and picks their name, so the log shows who did what.</p>
        <div class="btn-row"><input class="in" id="ap-new" type="password" inputmode="numeric" placeholder="New PIN (4+ digits)" style="width:180px">
          <input class="in" id="ap-new2" type="password" inputmode="numeric" placeholder="Type it again" style="width:160px">
          <button class="btn small orange" id="ap-save">Change admin PIN</button></div>
      </div>
      <div class="card"><h2>Judge PINs</h2>
        ${codes.map(c => `<div class="judge-pin-row" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">
          <b>Judge ${c.judge}${judges[c.judge] ? ' · ' + h(judges[c.judge]) : ''}</b>
          <div class="btn-row" style="margin-top:6px"><input class="in jpin" data-n="${c.judge}" inputmode="numeric" placeholder="Set PIN (4+ digits)" style="width:220px"><button class="btn small orange jpin-save" data-n="${c.judge}">Set PIN</button></div></div>`).join('')}
      </div>
      <div class="card"><h2>Refs &amp; score-keepers (flag football)</h2>
        <p class="muted" style="margin-top:-6px">Set referee names and PINs. Referee-submitted scores appear in the Log and can be undone by an admin.</p>
        <div id="ref-rows">${refs.map(r => refRow(r)).join('')}</div>
        <button class="btn small ghost" id="ref-add" style="margin-top:8px" ${refErr ? 'disabled' : ''}>+ Add ref</button>
      </div>`;
    $('#main').onclick = async e => {
      if (e.target.closest('#ap-save')) {
        const a = $('#ap-new').value.trim(), b = $('#ap-new2').value.trim();
        if (a.length < 4) return toast('PIN must be at least 4 characters', 'error');
        if (a !== b) return toast("The two PINs don't match", 'error');
        if (!(await confirmBox('Change the admin PIN?', 'Anyone signed in on another device will need the new PIN next time.', 'Change PIN'))) return;
        const r = await act(() => store.admin.setPin(pw, a), 'Admin PIN changed');
        if (r !== undefined) { pw = a; sessionStorage.setItem('ppAdminPw', a); renderLinks(); }
        return;
      }
      const js = e.target.closest('.jpin-save');
      if (js) {
        const v = $(`.jpin[data-n="${js.dataset.n}"]`).value.trim();
        if (v.length < 4) return toast('PIN must be at least 4 characters', 'error');
        if ((await act(() => store.admin.setJudgeCode(pw, Number(js.dataset.n), v), `Judge ${js.dataset.n} PIN set`)) !== undefined) renderLinks();
        return;
      }
      if (e.target.closest('#ref-add')) {
        const used = $$('#ref-rows .ref-row').map(r => Number(r.dataset.n));
        let n = 1; while (used.includes(n)) n++;
        if (n > 20) return toast('20 refs max', 'error');
        $('#ref-rows').insertAdjacentHTML('beforeend', refRow({ ref_no: n, name: '', pin: '' }));
        return;
      }
      const rs = e.target.closest('.ref-save');
      if (rs) {
        const row = rs.closest('.ref-row'), pin = $('.ref-pin', row).value.trim(), name = $('.ref-name', row).value.trim();
        if (pin.length < 4) return toast('PIN must be at least 4 characters', 'error');
        if ((await act(() => store.admin.setRef(pw, Number(row.dataset.n), name, pin), 'Ref saved')) !== undefined) renderLinks();
        return;
      }
      const rr = e.target.closest('.ref-rm');
      if (rr) {
        const row = rr.closest('.ref-row');
        if (!(await confirmBox('Remove this ref?', 'Their PIN stops working right away.', 'Remove', 'red'))) return;
        if ((await act(() => store.admin.setRef(pw, Number(row.dataset.n), '', ''), 'Ref removed')) !== undefined) renderLinks();
        return;
      }
    };
  }

  function refRow(r) {
    return `<div class="ref-row btn-row" data-n="${r.ref_no}" style="margin-top:8px">
      <b style="width:56px">Ref ${r.ref_no}</b>
      <input class="in ref-name" placeholder="Name" value="${h(r.name || '')}" style="width:150px">
      <input class="in ref-pin" inputmode="numeric" placeholder="PIN (4+ digits)" value="${h(r.pin || '')}" style="width:140px">
      <button class="btn small orange ref-save">Save</button><button class="btn small ghost ref-rm">Remove</button></div>`;
  }

  /* ====================== LOG ====================== */
  async function renderLog() {
    let rows = [];
    try { rows = await store.admin.log(pw); } catch (e) { toast(window.PPStore.message(e), 'error'); }
    $('#log').innerHTML = `<button class="btn small ghost" id="log-refresh" style="margin-bottom:8px">Refresh</button>` + (rows.length ? rows.map(r => `
      <div class="log-row${r.undone ? ' undone' : ''}"><span class="muted">${new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span><b>${h(r.who || '')}</b><span>${h(r.note || '')}</span></div>`).join('') : '<p class="muted">Nothing yet.</p>');
    $('#log-refresh').onclick = renderLog;
  }

  /* ====================== Go ====================== */
  if (pw && await store.admin.login(pw).catch(() => false)) start(); else showLogin();
})();
