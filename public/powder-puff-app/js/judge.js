/* Judge page: big +/- buttons for the contestants assigned to this judge only. */
(async function () {
  'use strict';
  const { $, $$, h, toast, avatar, live, tick, keepAwake, connectionBadge, rulesHtml, phaseLabel } = window.PP;
  const L = window.PPLogic;
  const app = $('#app');
  let code = decodeURIComponent((location.hash || '').replace(/^#/, '') || new URLSearchParams(location.search).get('j') || '') || sessionStorage.getItem('ppJudgePin') || '';

  let me = null, view = L.timerView(null, 0);
  const queue = {};      // contestant id → list of deltas waiting to be sent
  const busy = {};       // contestant id → a request is in flight
  let lastSig = '';

  const state = await live(() => { if (me && $('#jcards')) { updateTop(); renderCards(); } });
  try { me = code ? await state.store.judge.whoami(code) : null; } catch (e) { me = null; }
  if (!me) {
    // No link (or an old one): sign in with a PIN instead.
    sessionStorage.removeItem('ppJudgePin');
    await new Promise(resolve => window.PP.pinScreen({
      logo: window.PP_THEME.logos.aldrich, title: 'Judge sign-in',
      hint: code ? 'That judge link isn\'t valid anymore. Enter your judge PIN.' : 'Enter your judge PIN (ask Joe, Francis or Danny).',
      check: async pin => {
        const r = await state.store.judge.whoami(pin).catch(() => null);
        if (!r) return 'Wrong PIN';
        me = r; code = pin; sessionStorage.setItem('ppJudgePin', pin); resolve(); return true;
      },
    }));
  }

  function mine() {
    return state.contestants.filter(c => c.judge === me.judge);
  }
  const field = () => (state.timer && state.timer.mode === 'eatoff' ? 'eatoff' : 'main');
  const shown = c => L.clampCount(c[field()] + (queue[c.id] || []).reduce((a, b) => a + b, 0));

  function render() {
    const name = (state.bec().judges || {})[me.judge];
    app.innerHTML = `
      <div class="judge-top">
        <div class="who"><span>JUDGE ${me.judge}${name ? ' · ' + h(name) : ''}</span>${connectionBadge(state)}</div>
        <div class="judge-clock"><span class="label" id="jlabel"></span><span class="clock" id="jclock"></span></div>
      </div>
      <div id="jstate"></div>
      <div class="jcards" id="jcards"></div>
      <div class="judge-foot">
        <details><summary>How to count</summary>
          <p>Tap <b>+1</b> for each whole sandwich finished. Use <b>+½</b> for a half and <b>−½</b> to fix a mistake.
          You can count during the 8 minutes and the 30 seconds of chewing time. After that the counters lock,
          and Joe or Francis make any final changes after the mouth check.</p></details>
        <details><summary>Contest rules</summary>${rulesHtml()}</details>
      </div>`;
    renderClock(); renderCards();
  }

  function updateTop() {
    const name = (state.bec().judges || {})[me.judge];
    const w = $('.judge-top .who');
    if (w) w.innerHTML = `<span>JUDGE ${me.judge}${name ? ' · ' + h(name) : ''}</span>${connectionBadge(state)}`;
  }

  function renderClock() {
    const lab = $('#jlabel'), clk = $('#jclock'), st = $('#jstate');
    if (!lab) return;
    lab.textContent = phaseLabel(view);
    clk.textContent = L.fmtClock(view.remaining);
    let cls = 'waiting', msg = 'Waiting for the start. Counters unlock when the clock starts.';
    if (view.judgesOpen) { cls = 'open'; msg = view.paused ? 'Clock paused · you can still count' : (view.mode === 'eatoff' ? 'EAT-OFF · count the eat-off only' : 'COUNTING · tap as they finish'); }
    else if (view.locked || view.phase === 'done') { cls = 'locked'; msg = '🔒 Counters locked · admin handles final changes'; }
    st.innerHTML = `<div class="judge-state ${cls}">${msg}</div>`;
  }

  function renderCards() {
    const box = $('#jcards');
    if (!box) return;
    const list = mine();
    const sig = JSON.stringify([list.map(c => [c.id, c.name, shown(c), c.in_eatoff, !!state.photos[c.id]]), view.judgesOpen, field()]);
    if (sig === lastSig) return;
    lastSig = sig;
    if (!list.length) { box.innerHTML = `<p style="text-align:center;opacity:.8">No contestants are assigned to you yet.</p>`; return; }
    const eo = field() === 'eatoff';
    box.innerHTML = list.map(c => {
      const active = view.judgesOpen && (!eo || c.in_eatoff);
      return `<div class="jcard${eo && !c.in_eatoff ? ' dim' : ''}" data-id="${h(c.id)}">
        <div class="top">${avatar(state.photos[c.id], c.name)}
          <div class="nm">${h(c.name)}<small>${eo ? (c.in_eatoff ? 'Eat-off count · main ' + L.fmtCount(c.main) : 'Not in eat-off') : '&nbsp;'}</small></div>
          <div class="cnt" id="cnt-${h(c.id)}">${L.fmtCount(shown(c))}</div></div>
        <div class="jbtns">
          <button class="jbtn minus" data-d="-0.5" ${active ? '' : 'disabled'} aria-label="Remove half">−½</button>
          <button class="jbtn half" data-d="0.5" ${active ? '' : 'disabled'} aria-label="Add half">+½</button>
          <button class="jbtn one" data-d="1" ${active ? '' : 'disabled'} aria-label="Add one">+1</button>
        </div></div>`;
    }).join('');
  }

  app.addEventListener('click', e => {
    const b = e.target.closest('.jbtn');
    if (!b || b.disabled) return;
    const id = b.closest('.jcard').dataset.id, d = Number(b.dataset.d);
    const c = state.contestants.find(x => x.id === id);
    if (d < 0 && shown(c) <= 0) return;
    (queue[id] = queue[id] || []).push(d);
    if (navigator.vibrate) navigator.vibrate(15);
    const el = $('#cnt-' + CSS.escape(id));
    if (el) { el.textContent = L.fmtCount(shown(c)); el.animate([{ transform: 'scale(1.35)', color: '#f2b445' }, { transform: 'none' }], { duration: 300 }); }
    pump(id);
  });

  // Send taps one at a time per contestant so nothing is lost or doubled.
  async function pump(id) {
    if (busy[id] || !(queue[id] || []).length) return;
    busy[id] = true;
    const d = queue[id][0];
    try {
      const r = await state.store.judge.bump(code, id, d);
      queue[id].shift();
      if (r && r.ok) {
        const c = state.contestants.find(x => x.id === id);
        if (c) c[r.field] = Number(r.value);
      } else {
        queue[id] = [];
        const why = { locked: 'Counters are locked', not_yours: 'That contestant isn’t assigned to you anymore', not_in_eatoff: 'Not in the eat-off', bad_code: 'Your judge PIN or link was changed. Reload the page and enter the new PIN.' };
        toast(why[r && r.error] || 'Not saved', 'error');
      }
    } catch (e) {
      // Network hiccup: keep the tap and retry shortly.
      toast('Weak signal · retrying…', 'error');
      await new Promise(r => setTimeout(r, 1200));
    }
    busy[id] = false;
    lastSig = '';
    renderCards();
    pump(id);
  }

  /* ---------- Go ---------- */
  keepAwake();
  render('all');
  tick(state, v => { const old = view; view = v; window.PP.alarm(window.PP.phaseMoment(old, v), { ms: 2200 }); renderClock(); renderCards(); });
})();
