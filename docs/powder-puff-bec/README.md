# Powder Puff + BEC Eating Contest: Day-Of App

## Aldrich Sports website integration

The browser app is deployed from `public/powder-puff-app/`. The public event details page is `/powder-puff`, and the
event details modal links to it for Powder Puff events. Keep the supplied HTML, CSS, JavaScript, and assets together
when updating the app.

Live scoring for the **Aldrich Sports Powder Puff Flag Football Tournament** and the **Bacon, Egg & Cheese
Eating Contest** (halftime show, 2 PM), Saturday, November 28, 2026, Aldrich Fields, Laurel NY.

It's built the same way as the Cedars Cup golf leaderboard: plain web pages with Supabase behind them, no build
step and no installs. Until it's connected to Supabase it runs in **demo mode**: everything works, but data stays in
one browser and the admin PIN is `demo` (demo judge PINs 1111/2222/3333, demo ref PIN 5555).

**New Nov 27:** open-ended Aldrich Assessment Rounds, a 4 v 5 play-in, no team limit, and PINs for admin, judges and refs.
See **FOR-DANNY.md** for the short version.

## The pages

| Page | Who uses it | Link |
|---|---|---|
| Public | Everyone. Read-only, live, built for phones | `index.html` |
| Admin | Joe, Francis, Danny (admin PIN) | `admin.html` |
| Judge | 3 judges: PIN, or a private link | `judge.html` (PIN) or `judge.html#<code>` (Admin → Links & PINs) |
| Ref / score-keeper | Refs enter final scores (PIN) | `ref.html` |
| TV: Flag Football | Big screen for the tournament: standings, bracket, next game, score pop-ups | `tv-football.html` |
| TV: BEC Contest | Big screen for the halftime show: giant clock, live leaderboard, winner | `tv-bec.html` |
| TV: both, rotating | Switches between the two, and jumps to the contest when its clock starts | `tv.html?show=rotate` |
| Print backup | Schedule, standings, bracket and a paper tally sheet | `print.html` (Admin → Tournament → Print backup) |
| Tests | Runs a full fake contest and tournaments (should say "All tests passed") | `tests/run.html` |

## How to run the day

### Before the event
1. **Sign in to Admin.** Pick your name (Joe or Francis) so the log shows who changed what.
2. **Eating Contest tab → Contestants & judges.** Type the 3 judge names. Enter each contestant's name, tap the circle
   to add a photo (it's shrunk automatically), and pick their judge (1, 2 or 3). "Spread evenly across judges" does it for you.
   Tap **Save**. Each contestant has exactly one judge, so two judges can never change the same counter.
3. **Tournament tab → Teams.** Enter the teams (any number): name, the charity it plays for, an optional logo, and the
   roster (one player per line). Tap **Save teams**.
4. **Format & schedule.** The default is the **Aldrich Assessment Rounds** with open matchups: you add games one at a
   time in **Games & scores → + Add game** (pick two teams). Or use **Auto-fill matchups** (e.g. each team plays 3).
   Standings are by **win %**, so uneven game counts stay fair. **Playoffs** default to 5 teams: 4 v 5 play-in, then
   1 v play-in winner and 2 v 3, then the final. Change the number of playoff teams, or write your own matchups
   (Custom), any time before the playoffs start. Set the first game time, game length, time between games, and the
   eating contest break (no games are scheduled over it).
5. **Links & PINs tab.** Set the admin PIN, a PIN for each judge, and add refs with PINs. Judges open `judge.html`
   and refs open `ref.html`, then type their PIN. (Judges can still use their own link instead.) Open the TV link on the TV and tap **Full screen** (move the mouse
   to the bottom-right corner to see the buttons). Tap **Sound on** if the TV has speakers.

### Running the tournament
- Enter each game's score and tap **Final ✓**. Standings, the bracket, the TV and the public page update instantly,
  and the TV shows a score pop-up.
- **Nothing advances on its own.** When the round robin is done, tap **Seed bracket from standings**. It shows you the
  seeds first. After each bracket round, tap **Advance winners →**.
- **Fixing a past score:** change it and tap **Update**. If the fix changes who advanced, you'll see exactly what changes
  and must confirm. Any bracket scores that no longer make sense are cleared.
- **Undo last change** puts the tournament back exactly how it was before the last change.
- If teams are tied on every tiebreaker, a **Coin flip needed** box appears under Standings. Enter the order.
  (Tiebreakers: head-to-head, then point difference, then points scored, then coin flip.)
- When the final is scored, tap **Crown champion** to show the champion screen with their charity.
- Use ▲ ▼ on a game to change the playing order on the field.

### Running the eating contest (halftime)
1. Before the start, the TV shows **Meet the eaters** with a big 8:00 clock.
2. Tap **▶ Start 8:00**. Every screen counts down together: judges, public phones and the TV.
3. Judges tap **+1** for each whole sandwich, **+½** for a half, and **−½** to fix a mistake.
4. At 0:00 it switches by itself to **30 seconds of chewing time**. After that the judges' counters **lock** automatically.
   Each moment is impossible to miss: at the start (**GO!**, green), at 0:00 (**TIME!**, orange) and when chewing
   ends (**TIME'S UP!**, red), the TV shakes and flashes a giant banner, and judges' and fans' phones shake and vibrate.
5. Do the mouth check. In **Live counts** you can still change any number (the lock only applies to judges).
6. **Tie for first?** The Results box says so. Under **Eat-off**, the tied eaters are already ticked. Tap
   **Set up 1-minute eat-off**, then **Start**. Judges count the eat-off on their phones, and main counts stay as they were.
7. Tap **🏆 Show winner & final standings**. The TV and public page show the champion's photo, name and count, with confetti.

Pause, Resume, Reset timer and Lock/Unlock judges are next to the clock. **Reset contest** (bottom of the page) sets every
count back to 0.

### If something goes down
Print the backup (Admin → Tournament → 🖨 Print backup) before the event and again at halftime. It has the schedule
with score boxes, standings, bracket, rosters, and a **paper tally sheet** for the eating contest.

## Changing the look
Everything is in **`js/theme.js`**: colors, fonts, logos, sponsors (with their order), the event wording and the contest
rules. To swap a logo, drop the file in `assets/` and change its path.

## Going live (Supabase + hosting)

0. **Already set up before Nov 27?** Just run `supabase/upgrade-pins.sql` in the SQL Editor (needed for PINs and refs).
   It doesn't touch your data, and your current admin password becomes the admin PIN until you change it.
1. **Database.** In Supabase, open the SQL Editor and paste in `supabase/schema.sql`. Change
   `REPLACE_WITH_ADMIN_PASSWORD` at the bottom first, then click Run. Every table starts with `pp_`, so it can share the
   golf leaderboard's project without clashing. The script is safe to run again.
2. **Keys.** Project Settings → API: put the Project URL and the **anon public** key in `js/config.js`. Never use the
   service_role key there. The public key can only read. Every change goes through database functions that check the
   admin password or a judge's code.
3. **Hosting.** Same as the golf leaderboard: copy this whole folder into the site's `public/` folder (for example as
   `public/powder-puff/`) and deploy. Or deploy it as its own Vercel or Netlify site with no build step.
4. When you change files after going live, bump the `?v=` number on the CSS and JS links in each `.html` file so
   phones load the new version.

### Embed code for Danny
Admin → Links shows the exact code with the real address filled in. It looks like this:

```html
<iframe src="https://www.aldrichsports.com/powder-puff/index.html" style="width:100%;min-height:900px;border:0"
        title="Powder Puff + BEC live" id="pp-frame"></iframe>
<script>addEventListener('message',function(e){if(e.data&&e.data.type==='pp-height'){document.getElementById('pp-frame').style.height=e.data.height+'px';}});</script>
```

The frame grows to fit the page, so there's no inner scroll bar. Or have the "View details" button link straight to
`index.html`.

## Files
```
index.html  admin.html  judge.html  ref.html  tv.html  print.html
js/theme.js     ← colors, fonts, logos, sponsors, rules (edit this one)
js/config.js    ← Supabase URL + public key
js/logic.js     contest timer/rankings, tournament schedule/standings/bracket (pure functions)
js/store.js     live database + demo mode (same rules in both)
js/common.js    shared screen helpers (live sync, clock sync, animations)
js/views.js     shared building blocks (leaderboard, standings, bracket…)
js/public.js  js/admin.js  js/judge.js  js/ref.js  js/tv.js
css/app.css  css/tv.css
supabase/schema.sql   supabase/upgrade-pins.sql
tests/run.html
assets/         logos
```

## How it stays in sync
- Every screen gets changes instantly through Supabase Realtime, and re-checks every 10–15 seconds in case a phone
  loses signal. A badge shows **Live** or **Reconnecting**.
- **The shared clock:** the database stores when the timer started. Each screen measures the gap between its own clock
  and the server's, then counts down from that same moment, so every screen agrees within a fraction of a second.
- **Judge taps** are sent one at a time per contestant and retried on a weak signal, so none are lost. The database
  refuses taps for another judge's contestant, taps before the start, and taps more than 2 seconds after chewing time ends.
- **Admin saves** never overwrite each other. If Joe and Francis save at the same moment, the second save reloads the
  latest version and applies its change on top.
