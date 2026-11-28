/* Ref / score-keeper page: sign in with a PIN, enter final scores for games.
   Refs can't change a score once it's final (admin does fixes). */
(async function () {
  'use strict';
  const { $, h, toast, live, connectionBadge, keepAwake } = window.PP;
  const L = window.PPLogic, V = window.PPViews, T = window.PP_THEME;
  const app = $('#app');

  let me = null, pin = sessionStorage.getItem('ppRefPin') || '';
  const state = await live(() => { if (me) render(); });
  if (pin) me = await state.store.ref.whoami(pin).catch(() => null);
  if (!me) {
    sessionStorage.removeItem('ppRefPin');
    await new Promise(resolve => window.PP.pinScreen({
      logo: T.logos.aldrich, title: 'Ref sign-in', hint: 'Enter your ref PIN (ask Joe, Francis or Danny).',
      check: async p => {
        const r = await state.store.ref.whoami(p).catch(e => ({ err: window.PPStore.message(e) }));
        if (!r) return 'Wrong PIN';
        if (r.err) return r.err;
        me = r; pin = p; sessionStorage.setItem('ppRefPin', p); resolve(); return true;
      },
    }));
  }

  const typing = () => { const a = document.activeElement; return a && a.classList && a.classList.contains('rs'); };
  let lastSig = '';

  function render() {
    const doc = state.tourney(); V.setRrLabel(doc);
    const sig = JSON.stringify([doc.games.map(g => [g.id, g.a, g.b, g.sa, g.sb, g.final, g.n]), doc.schedule, state.store.connection && state.store.connection()]);
    if (sig === lastSig && $('#ref-list')) return;
    if (typing() || document.querySelector('.rs.dirty')) { const c = $('#ref-conn'); if (c) c.innerHTML = connectionBadge(state); return; }
    lastSig = sig;
    const times = L.scheduleTimes(doc);
    const open = doc.games.filter(g => g.a && g.b && !L.isFinal(g));
    const waiting = doc.games.filter(g => !(g.a && g.b) && !L.isFinal(g));
    const done = doc.games.filter(L.isFinal).slice().reverse();
    const team = id => h(L.teamName(doc, id) || '?');
    app.innerHTML = `
      <div class="ref-top"><b>REF · ${h(me.name || 'Ref ' + me.ref)}</b><span id="ref-conn">${connectionBadge(state)}</span>
        <a href="#" id="ref-out" style="color:#fff;font-size:12px">sign out</a></div>
      <main class="wrap" id="ref-list" style="padding-top:6px">
        <h2 style="margin:12px 0 0">Enter final scores</h2>
        <p class="muted" style="margin:4px 0 0;font-size:13px">Type both scores and tap <b>Final ✓</b> when the game is over. Made a mistake on a final score? Tell Joe, Francis or Danny. Only admin can fix it.</p>
        ${open.length ? open.map(g => `<div class="ref-game" data-g="${g.id}">
          <div class="lbl">Game ${g.n} · ${L.fmtTime(times[g.id])} · ${h(V.gameLabel(g))}</div>
          <div class="row2"><span>${team(g.a)}</span><input class="in rs" data-s="a" type="number" inputmode="numeric" min="0" max="199" placeholder="0"></div>
          <div class="row2"><span>${team(g.b)}</span><input class="in rs" data-s="b" type="number" inputmode="numeric" min="0" max="199" placeholder="0"></div>
          <button class="btn green big" data-final>Final ✓</button></div>`).join('') : '<p class="muted">No games ready right now. New games show up here as soon as admin adds them or the playoffs advance.</p>'}
        ${waiting.length ? `<h3>Coming up (teams not set yet)</h3>${waiting.map(g => `<div class="ref-game done"><div class="lbl">Game ${g.n} · ${h(V.gameLabel(g))}</div>
          <div style="margin-top:4px">${h(L.sourceLabel(doc, g.srcA))} vs ${h(L.sourceLabel(doc, g.srcB))}</div></div>`).join('')}` : ''}
        ${done.length ? `<h3>Final</h3>${done.map(g => `<div class="ref-game done"><div class="lbl">Game ${g.n} · ${h(V.gameLabel(g))}</div>
          <div style="margin-top:4px;font-weight:700">${team(g.a)} ${g.sa} – ${g.sb} ${team(g.b)}</div></div>`).join('')}` : ''}
      </main>`;
  }

  app.addEventListener('input', e => { if (e.target.classList.contains('rs')) e.target.classList.add('dirty'); });
  app.addEventListener('click', async e => {
    if (e.target.closest('#ref-out')) { e.preventDefault(); sessionStorage.removeItem('ppRefPin'); location.reload(); return; }
    const b = e.target.closest('[data-final]'); if (!b) return;
    const row = b.closest('[data-g]'), id = row.dataset.g;
    const doc = state.tourney(), g = doc.games.find(x => x.id === id);
    const a = row.querySelector('[data-s=a]').value, bb = row.querySelector('[data-s=b]').value;
    if (a === '' || bb === '') return toast('Enter both scores', 'error');
    const sa = Number(a), sb = Number(bb);
    if (!(Number.isInteger(sa) && Number.isInteger(sb) && sa >= 0 && sb >= 0 && sa < 200 && sb < 200)) return toast('Scores must be whole numbers 0–199', 'error');
    if (g.stage === 'br' && sa === sb) return toast("Playoff games can't end in a tie", 'error');
    if (!confirm(`Final score for Game ${g.n}?\n\n${L.teamName(doc, g.a)} ${sa}\n${L.teamName(doc, g.b)} ${sb}\n\nOnly admin can change it after this.`)) return;
    b.disabled = true;
    try {
      const r = await state.store.ref.score(pin, id, sa, sb);
      if (r && r.ok) {
        toast('Saved · Final', 'ok');
        row.querySelectorAll('.rs').forEach(x => x.classList.remove('dirty'));
        Object.assign(state, await state.store.load()); lastSig = ''; render();
      } else {
        const why = { bad_pin: 'Your PIN was changed. Sign out and back in.', already_final: 'This game already has a final score. Ask admin to fix it.', not_ready: "The teams for this game aren't set yet", tie: "Playoff games can't end in a tie", not_found: 'That game was removed', invalid: 'Check the scores' };
        toast(why[r && r.error] || 'Not saved', 'error'); b.disabled = false;
      }
    } catch (err) { toast(window.PPStore.message(err), 'error'); b.disabled = false; }
  });

  keepAwake();
  render();
})();
