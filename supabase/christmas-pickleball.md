# Christmas Pickleball Tournament setup

1. Run [christmas-pickleball.sql](./christmas-pickleball.sql) in the Aldrich Supabase SQL Editor. It can be reapplied without resetting the tournament. The Next.js server uses the site's existing Supabase service credentials.
2. Sign in to Aldrich Sports as an admin or owner and open `/christmas-pickleball#admin`. Select **Open front desk**.
3. In **Settings**, use **Import event** for the private tournament program JSON. You can also use **Pull new signups** if the December 19 event is in the site calendar. The signup feed expects `team_name`, `teammate_full_name`, and `division`. Walk-up teams can be added under **Teams & PINs**.
4. Verify the court assignments before handing out PIN cards. Under **Teams & PINs**, copy the readable PIN list or print the PIN cards. Share each code with that team only. Both partners use the same four-digit PIN. Rotating a PIN also ends that team's previous sign-ins.
5. Players open `/christmas-pickleball`, choose **I'm a team**, select their team, and enter the PIN. Players can find their match and ref assignments and report the matches they're assigned to. The other team or an assigned ref can confirm the reported score. The desk can resolve disputes and correct completed scores.

`/christmas-pickleball?mode=demo` runs separately with practice data. Use it to rehearse scoring, admin controls, and printing without touching the tournament.

The roster, PIN records, score reports, waivers, photo approvals, and snapshots are shared through the site API. Supabase grants direct access to the tournament tables and functions only to the server. Players do not need an Aldrich website account. Online waivers support a typed or drawn signature. Any signature record and contact information stay in the organizer view.
