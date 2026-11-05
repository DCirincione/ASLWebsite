# Cedars Fall Cup setup

Run the updated `cedars-fall-cup.sql` in the Supabase SQL Editor. It upgrades existing installations while preserving current team IDs, PINs, pairings, and scores. It also installs the admin add/remove functions.

Round advancement and seeded pairings are automatic after this SQL update. Once every active team has saved all nine holes, the completed round locks and the next round opens. Round 2 seeds from Round 1 totals; Round 3 seeds from combined Round 1 and Round 2 totals. Seeds 1–2 share hole 1, 3–4 share hole 2, through 17–18 on hole 9. An odd roster leaves one team in the final group. Pairings stay fixed during the new round. The last Round 3 score locks final results.

Ties for seeding use the lower score in the just-completed round, then its last three holes in playing order, then `manual_rank` if supplied. Teams still tied use their name and ID for a stable order. All active teams must have complete earlier rounds too; removed teams do not hold up advancement. Removing the last unfinished team can therefore open the next round. Existing future-round scores prevent automatic reseeding, so an already-started round is preserved. Reapplying the SQL also checks whether the current open round is already complete. Scores entered directly in the database need a service-role call to `cup_advance_completed_round()`; normal portal saves perform that check automatically.

Existing signup teams read their names from `event_submissions.name`, `answers.team_name`, and `answers.teammate_full_name`. Contact details and other signup answers are not exposed by the public roster view.

Sign in as an admin or owner and open `/cedars-fall-cup/team-pins`, or click **Manage teams & PINs** on the tournament page. Copy the PIN list and send each team its own code manually. The app does not email or send PINs.

**Copy readable PIN list** separates each team into a labeled text block. **Print PIN cards** opens a clean letter-size print layout with six cards per page, large PINs, player names, and starting holes. Use the browser's Save as PDF option to save the cards instead of printing them.

Use **Add team** to enter a team name and two player names. These manual entries belong to the tournament and do not create account signups, event registrations, or payment records. They get a unique PIN and a starting assignment automatically. Additions are accepted while Round 1 is open, with an 18-team maximum. A new team fills a single-team matchup first, then an unused starting hole. Other teams keep their assignments.

Use **Remove** beside a team and confirm its name in the dialog. This invalidates the team's PIN, deletes its golf scores and pairings, and frees its spot. The original event signup is preserved, if the team came from one. The private access record retains who removed the team and when, and **Refresh from event signups** does not reimport a removed team. No existing team is automatically removed by applying this update.

**Refresh from event signups** loads new active signups from event `38374d96-012f-4750-940b-55f0ce9a4e2b`. Existing PINs and pairings are kept. Both manual and signup teams count toward the 18-team cap.

The public `cup_teams` object is a view of active teams. `cup_team_access` holds private access codes and any manually entered team details. Removed rows keep their history but have no starting slot and are excluded from the public view. Only the server can read codes and modify teams; add/remove calls also verify the acting admin/owner inside the database transaction.

In the clubhouse TV view, click **Enter fullscreen** at the bottom right to hide the browser bars. The controls fade after three idle seconds and reappear when the pointer moves or a key is pressed. Press **Esc** or click **Exit fullscreen** to leave fullscreen.
