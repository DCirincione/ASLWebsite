# Christmas Pickleball Tournament setup

1. Run [christmas-pickleball.sql](./christmas-pickleball.sql) in the Aldrich Supabase SQL Editor. It can be reapplied without resetting the tournament. The Next.js server uses the site's existing Supabase service credentials.
2. Open `/christmas-pickleball#admin`. The desk opens automatically if you are signed in to Aldrich Sports as an admin or owner. Otherwise, select **Sign in to Aldrich Sports** to sign in and return to the desk.
3. Under **Teams & PINs**, select **Sync Events signups** and confirm. It pulls the existing registrations from the December 19 Christmas Pickleball event and issues PINs for the new teams. The Events form supplies the team name, Player 2 Full Name, division, and team skill rating. You can also add walk-up teams at the desk.
4. Verify the court assignments before handing out PIN cards. Under **Teams & PINs**, copy the readable PIN list or print the PIN cards. Share each code with that team only. Both partners use the same four-digit PIN. Rotating a PIN also ends that team's previous sign-ins.
5. Players open `/christmas-pickleball`, choose **I'm a team**, select their team, and enter the PIN. Players can find their match and ref assignments and report the matches they're assigned to. The other team or an assigned ref can confirm the reported score. The desk can resolve disputes and correct completed scores.

`/christmas-pickleball?mode=demo` runs separately with practice data. Use it to rehearse scoring, admin controls, and printing without touching the tournament.

The roster, PIN records, score reports, waivers, photo approvals, and snapshots are shared through the site API. Supabase grants direct access to the tournament tables and functions only to the server. Players do not need an Aldrich website account. Online waivers support a typed or drawn signature. Any signature record and contact information stay in the organizer view.

## Staff desk access

Run [christmas-pickleball-staff.sql](./christmas-pickleball-staff.sql) after the main migration. It adds staff access without resetting existing tournament data. An admin or owner opens the desk as usual and uses **Settings → Set or change staff PIN** to choose the four-digit PIN. Workers open `/christmas-pickleball#admin` and enter it on the keypad.

Staff can check in teams, record waiver confirmations, confirm or enter scores for unfinished games, and log giveaway entries and raffle sales. Team PINs, signed waiver images, schedule changes, completed score edits, and drawings stay with the organizer. Changing the staff PIN ends existing staff sessions.
