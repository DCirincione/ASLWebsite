/* Powder Puff + BEC — shared screen helpers (used by every page). */
(function (root) {
  'use strict';
  const T = root.PP_THEME, L = root.PPLogic;

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const h = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg, kind) {
    let box = $('#pp-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'pp-toasts'; document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = 'pp-toast ' + (kind || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.classList.add('out'), kind === 'error' ? 4200 : 2400);
    setTimeout(() => el.remove(), kind === 'error' ? 4700 : 2900);
  }

  // ---------- Logos ----------
  function logoImg(l, cls) {
    if (!l) return '';
    if (l.src) return `<img class="${cls || ''}" src="${h(l.src)}" alt="${h(l.name)}">`;
    return `<span class="logo-text ${cls || ''}">${h(l.text || l.name)}</span>`;
  }
  function sponsorTiles(cls) {
    return `<div class="sponsor-tiles ${cls || ''}">${T.sponsors.map(s =>
      `<div class="sponsor-tile${s.dark ? ' dark' : ''}${s.src ? '' : ' text'}" title="${h(s.name)}">${logoImg(s, 'sponsor-logo')}</div>`).join('')}</div>`;
  }
  function brandHeader(extra) {
    const e = T.event;
    return `<header class="pp-header">
      <div class="wrap brand-row">
        ${logoImg(T.logos.aldrich, 'logo-aldrich')}
        <div class="brand-title">
          <div class="kicker"><span>${h(e.date)}</span><span class="sep"> · </span><span class="place">${h(e.place)}</span></div>
          <h1>${h(e.title)}</h1>
          <div class="sub">${h(e.subtitle)}</div>
        </div>
        ${logoImg(T.logos.blackSheep, 'logo-bsb')}
      </div>
      ${extra || ''}
    </header>`;
  }
  function sponsorFooter() {
    return `<footer class="pp-footer"><div class="wrap">
      <div class="footer-label">Presented by Aldrich Sports &amp; Black Sheep Bagels · with</div>
      ${sponsorTiles()}
    </div></footer>`;
  }

  // ---------- Avatars ----------
  function initials(name) {
    return String(name || '?').replace(/["“”]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }
  function avatar(photo, name, cls) {
    return photo
      ? `<img class="avatar ${cls || ''}" src="${photo}" alt="">`
      : `<div class="avatar initials ${cls || ''}">${h(initials(name))}</div>`;
  }

  // ---------- Live data ----------
  // Loads everything, keeps it fresh (realtime + backup polling) and calls onChange(state, part).
  async function live(onChange, opts) {
    opts = opts || {};
    const store = await root.PPStore.createStore();
    if (store.demo) demoBar();
    const state = { store, docs: {}, contestants: [], timer: null, photos: {}, offset: 0, connection: 'connecting' };
    state.now = () => Date.now() + state.offset;
    state.tourney = () => (state.docs.tourney && state.docs.tourney.data) || L.newTournament();
    state.bec = () => (state.docs.bec && state.docs.bec.data) || { judges: {}, results: {} };

    let started = false; // the page draws itself first; after that we tell it about changes
    async function refresh(part) {
      try {
        if (part === 'photos') { state.photos = await store.loadPhotos(); }
        else if (part !== 'status') {
          const d = await store.load();
          Object.assign(state, d);
          if (part === 'all') state.photos = await store.loadPhotos();
        }
        state.connection = store.connection();
        if (started) onChange(state, part);
      } catch (e) {
        state.connection = 'offline';
        if (started) onChange(state, 'error');
      }
    }
    async function syncClock() { try { state.offset = await store.clockOffset(); } catch (e) { /* keep last */ } }

    await syncClock();
    await refresh('all');
    started = true;
    store.subscribe(part => { if (part === 'status') { state.connection = store.connection(); onChange(state, 'status'); } else refresh(part); });
    // Safety net in case realtime silently drops (bad cell signal, sleeping phone).
    setInterval(() => refresh('poll'), opts.pollMs || 15000);
    setInterval(syncClock, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncClock(); refresh('all'); } });
    root.addEventListener('online', () => refresh('all'));
    return state;
  }

  // ---------- Smooth re-ordering (FLIP) ----------
  // Re-render a list and slide each item from its old spot to its new one.
  function flip(container, render) {
    const before = {};
    $$('[data-key]', container).forEach(el => { before[el.dataset.key] = el.getBoundingClientRect(); });
    render();
    $$('[data-key]', container).forEach(el => {
      const b = before[el.dataset.key];
      if (!b) { el.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'ease-out' }); return; }
      const a = el.getBoundingClientRect();
      const dx = b.left - a.left, dy = b.top - a.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    });
  }

  // ---------- Contest views ----------
  const PHASE_LABEL = {
    main: { idle: 'Get ready', eating: 'EAT!', chewing: 'Chewing time', done: 'Time! Mouth check' },
    eatoff: { idle: 'Eat-off: get ready', eating: 'EAT-OFF!', chewing: 'Eat-off chewing', done: 'Eat-off over' },
  };
  function phaseLabel(v) { return v.paused ? 'Paused' : PHASE_LABEL[v.mode === 'eatoff' ? 'eatoff' : 'main'][v.phase]; }

  // Ticks every 200ms and calls fn(view) — used by every timer display.
  function tick(state, fn) {
    let last = '';
    const run = () => {
      const v = L.timerView(state.timer, state.now());
      const sig = v.phase + L.fmtClock(v.remaining) + v.paused + v.locked + v.mode;
      if (sig !== last) { last = sig; fn(v); }
    };
    run();
    return setInterval(run, 200);
  }

  // Demo mode only: a strip of links to every screen, so the whole app can be
  // tried from one place (for example inside a Claude artifact).
  function demoBar() {
    if (document.getElementById('pp-demobar')) return;
    const here = (root.location.pathname.split('/').pop() || 'index.html') + root.location.hash;
    const links = [
      ['Public', 'index.html'], ['Admin', 'admin.html'], ['Judge (PIN 1111/2222/3333)', 'judge.html'], ['Ref (PIN 5555)', 'ref.html'], ['TV: Football', 'tv-football.html'], ['TV: BEC', 'tv-bec.html'], ['TV: Both', 'tv.html'], ['Print', 'print.html'],
    ];
    const isTv = document.body.classList.contains('tv');
    const bar = document.createElement('nav');
    bar.id = 'pp-demobar';
    bar.className = 'pp-demobar' + (isTv ? ' on-tv' : '');
    bar.setAttribute('aria-label', 'Demo screens');
    bar.innerHTML = `<span class="lbl">Demo screens</span>` + links.map(([n, href]) =>
      `<a href="${href}"${here === href || (href === 'index.html' && here === '') ? ' aria-current="page"' : ''}>${n}</a>`).join('') +
      `<span class="hint">Practice data in this browser only · admin PIN <b>demo</b></span>`;
    document.body.insertBefore(bar, document.body.firstChild);
  }

  // Full-screen PIN entry. check(pin) resolves to true (ok) or an error message.
  // Numbers on a big keypad; "Use letters" switches the keyboard for an older password.
  function pinScreen(opts) {
    const app = $('#app');
    app.innerHTML = `<div class="pin-wrap"><div class="pin-card">
      ${opts.logo ? logoImg(opts.logo, 'pin-logo') : ''}
      <h2>${h(opts.title || 'Enter your PIN')}</h2>
      ${opts.hint ? `<p class="pin-hint">${opts.hint}</p>` : ''}
      ${opts.extra || ''}
      <div class="pin-err" id="pin-err"></div>
      <input class="in pin-in" id="pin-in" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN" aria-label="PIN">
      <div class="pin-pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map(k => `<button type="button" class="pin-key${k === '✓' ? ' go' : ''}" data-k="${k}">${k}</button>`).join('')}</div>
      <button type="button" class="pin-letters" id="pin-letters">PIN has letters? Use the keyboard</button>
    </div></div>`;
    const inp = $('#pin-in'), err = $('#pin-err');
    let busy = false;
    const submit = async () => {
      if (busy || !inp.value.trim()) return;
      busy = true; err.textContent = 'Checking…';
      let r; try { r = await opts.check(inp.value.trim()); } catch (e) { r = (root.PPStore && root.PPStore.message(e)) || 'Something went wrong'; }
      busy = false;
      if (r !== true) { err.textContent = r || 'Wrong PIN'; inp.value = ''; inp.focus(); }
    };
    $('.pin-pad').onclick = e => {
      const b = e.target.closest('.pin-key'); if (!b) return;
      const k = b.dataset.k;
      if (k === '⌫') inp.value = inp.value.slice(0, -1); else if (k === '✓') submit(); else inp.value += k;
      if (navigator.vibrate) navigator.vibrate(8);
    };
    inp.onkeydown = e => { if (e.key === 'Enter') submit(); };
    $('#pin-letters').onclick = () => { inp.setAttribute('inputmode', 'text'); inp.focus(); };
    return { input: inp };
  }

  // Tell the parent page our height when embedded in an iframe.
  function autoHeight() {
    if (root.parent === root) return;
    const send = () => root.parent.postMessage({ type: 'pp-height', height: document.documentElement.scrollHeight }, '*');
    new ResizeObserver(send).observe(document.body);
    send();
  }

  // Keep a phone screen awake (judges).
  async function keepAwake() {
    try {
      if (!('wakeLock' in navigator)) return;
      let lock = await navigator.wakeLock.request('screen');
      document.addEventListener('visibilitychange', async () => { if (!document.hidden) { try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ } } });
    } catch (e) { /* ignore */ }
  }

  function connectionBadge(state) {
    const c = state.connection;
    const label = state.store && state.store.demo ? 'Demo mode' : c === 'live' ? 'Live' : c === 'offline' ? 'Offline – retrying' : 'Connecting…';
    return `<span class="conn ${state.store && state.store.demo ? 'demo' : c}"><i></i>${label}</span>`;
  }

  function rulesHtml() {
    return `<ol class="rules">${T.contestRules.map(r => `<li>${h(r)}</li>`).join('')}</ol>`;
  }

  // Short beeps for the TV (only after someone taps "sound on").
  let audio = null;
  function enableSound() { try { audio = audio || new (root.AudioContext || root.webkitAudioContext)(); audio.resume(); } catch (e) { audio = null; } return !!audio; }
  function beep(freq, ms, times) {
    if (!audio) return;
    for (let i = 0; i < (times || 1); i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = freq || 880;
      o.connect(g); g.connect(audio.destination);
      const t0 = audio.currentTime + i * (ms / 1000 + 0.08);
      g.gain.setValueAtTime(0.25, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + ms / 1000);
      o.start(t0); o.stop(t0 + ms / 1000 + 0.02);
    }
  }

  // Which big moment (if any) just happened between two timer views.
  // Returns null, or { kind, title, sub }.
  function phaseMoment(old, v) {
    if (!old || !v || old.mode !== v.mode || old.phase === v.phase) return null;
    const eo = v.mode === 'eatoff';
    if (old.phase === 'idle' && v.phase === 'eating') return { kind: 'go', title: eo ? 'EAT-OFF!' : 'GO!', sub: eo ? '1 minute. Most sandwiches wins.' : '8 minutes on the clock. Eat!' };
    if (old.phase === 'eating' && v.phase === 'chewing') return { kind: 'time', title: 'TIME!', sub: 'Hands off the plate. 30 seconds of chewing time.' };
    if ((old.phase === 'chewing' || old.phase === 'eating') && v.phase === 'done') return { kind: 'over', title: 'TIME’S UP!', sub: 'Stop chewing. Mouth check.' };
    return null;
  }

  // Shake the screen and flash a giant banner. host = element to shake,
  // parent = where the banner goes (defaults to the page).
  function alarm(m, opts) {
    if (!m) return;
    opts = opts || {};
    const host = opts.host || document.body;
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) {
      host.classList.remove('quake'); void host.offsetWidth; host.classList.add('quake');
      setTimeout(() => host.classList.remove('quake'), 1400);
    }
    const parent = opts.parent || document.body;
    $$('.alarm', parent).forEach(x => x.parentNode.removeChild(x));
    const el = document.createElement('div');
    el.className = 'alarm alarm-' + m.kind;
    el.setAttribute('role', 'alert');
    el.innerHTML = `<div class="alarm-in"><div class="t">${h(m.title)}</div><div class="s">${h(m.sub)}</div></div>`;
    parent.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, opts.ms || 4000);
    try { if (navigator.vibrate) navigator.vibrate(m.kind === 'go' ? [150] : [250, 120, 250, 120, 400]); } catch (e) { /* ignore */ }
  }

  // Confetti burst (winner screens).
  function confetti(container, n) {
    const colors = [T.colors.orange, T.colors.gold, T.colors.red, '#ffffff', T.colors.pink];
    for (let i = 0; i < (n || 120); i++) {
      const p = document.createElement('i');
      p.className = 'confetti';
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 1.5 + 's';
      p.style.animationDuration = 2.5 + Math.random() * 2 + 's';
      p.style.transform = `rotate(${Math.random() * 360}deg)`;
      container.appendChild(p);
      setTimeout(() => p.remove(), 6000);
    }
  }

  function baseUrl() { return root.location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, ''); }

  root.PP = { $, $$, h, toast, logoImg, sponsorTiles, brandHeader, sponsorFooter, avatar, initials, live, flip,
    phaseLabel, tick, phaseMoment, alarm, autoHeight, keepAwake, connectionBadge, rulesHtml, enableSound, beep, confetti, baseUrl, pinScreen };
})(window);
