# Powder Puff + BEC app: notes for Danny

## Putting it on the site
1. Copy this whole `powder-puff-bec` folder onto the site (for example at `/powder-puff/`) and publish. There's no build step.
2. **Run this once:** Supabase → SQL Editor → paste in `supabase/upgrade-pins.sql` → Run. This turns on the PINs and the
   ref page. It doesn't touch any data, and the current admin password keeps working as the admin PIN.
3. Embed the public page on the event page. Admin → **Links & PINs** has the embed code with the real address filled in.

## The pages
- `index.html`: public, live (this is the one to embed)
- `admin.html`: admin PIN plus your name
- `judge.html`: eating-contest judges type their PIN
- `ref.html`: refs type their PIN and enter final scores
- `tv-football.html` / `tv-bec.html` / `tv.html?show=rotate`: big screen
- `print.html`: paper backup (it has blank rows for writing in extra games)

## PINs (Admin → Links & PINs)
- **Admin PIN:** shared by Joe, Francis and you. Everyone picks their name when signing in, so the log shows who did what.
- **Judge PINs:** one per judge. Setting a PIN also changes that judge's private link.
- **Refs:** tap **+ Add ref**, enter a name and PIN, then **Save**. Refs can enter a final score but can't change one.
  Fixes are admin-only. Every change is in the **Log**, and **Undo** works on ref scores too.
- PINs must be 4+ characters and can't be the same for two people. Use 6 digits if you can.

## Changing the format (Admin → Tournament → Format & schedule)
The format is open-ended on purpose. Nothing is locked in until games are played.

**Before the playoffs (the "Aldrich Assessment Rounds")**
- **Matchups: Open** (default). Add games one at a time in **Games & scores → pick two teams → + Add game**. Tap ✕ on a
  game with no score to remove it. ▲ ▼ changes the playing order. The box shows how many games each team has.
- **Matchups: Auto-fill.** Set "games per team" (e.g. 3) and tap **Auto-fill matchups now**. With 5 teams × 3 games
  the numbers don't divide evenly, so choose whether one team plays an extra game or one fewer.
- **Everyone plays everyone** is still there too.
- The **Name** box sets what the games are called ("Aldrich Assessment").
- Standings rank by **win %**. Ties go to head-to-head, then point difference per game, then points per game, then a coin flip.
  The per-game numbers keep it fair when teams play different numbers of games.
- **Format** and **Matchups** lock once the first score is entered, but you can still add or remove games that have no score.

**Playoffs** (you can change these until the playoffs start, even after games are played)
- **Standard bracket.** Pick "Teams in playoffs":
  - **5** (default): 4 v 5 play-in → semis 1 v play-in winner and 2 v 3 → final
  - **4**: no play-in, semis 1 v 4 and 2 v 3 → final
  - Any other number works too. Top seeds get byes.
- **Custom.** Write one game per line. `S4` = seed 4, `W1` = winner of line 1, `L2` = loser of line 2:
  ```
  Play-in: S4 v S5
  Semifinal: S1 v W1
  Semifinal: S2 v S3
  3rd place: L2 v L3
  Final: W2 v W3
  ```
  The line called "Final" crowns the champion.
- Tap **Save playoffs**. **Use Aldrich default** at the top puts everything back to the default.

**On the day:** when the assessment games are done, tap **Seed bracket from standings**. After each playoff round, tap
**Advance winners →**. When the final is in, tap **Crown champion**.

## Testing
Open `tests/run.html`. It should say "All 213 tests passed".
