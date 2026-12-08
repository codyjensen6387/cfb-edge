# Cody's Sports Trends

College football, college basketball and Champions League betting-research boards, plus a
Line Movement tool, on one site; switch sections at the top.

Personal board of FBS games with each team's record, ATS record, over/under record,
offense/defense per-game rankings, and player prop consistency. Games get flagged when both
teams are hitting the over, both are hitting the under, or a strong ATS team plays a weak one.
Tap a team name to see its full schedule against the line.

## Basketball

- Every Division I team gets records, ATS, O/U and per-game rankings (among all D1 teams).
  Player props cover the power conferences only (ACC, Big 12, Big East, Big Ten, SEC, Pac-12),
  since books only post props for those games. The conference menu has a Power 6 only preset.
- Pick a day instead of a week. Top props for the day covers each power team's top 5 players by
  minutes: points (book-style steps 5, 8, 10, 12, 15, 18, 20, 22, 25...), rebounds (every number
  from 4), assists and 3-pointers made (every number from 1).
- Data comes from CollegeBasketballData.com with the same CFBD_API_KEY.
  `npm run data:basketball` pulls just basketball; `npm run data` pulls both.

## Soccer: UCL, EPL and Nations League tabs

- UCL: Champions League. EPL: Premier League. Nations League: UEFA Nations League, CONCACAF Nations League, and the
  Africa Cup of Nations with its qualifiers (picker at the top of the tab).
- All from ESPN's public feed (no key; unofficial, so it can change). Each competition only
  counts its own matches, so national-team player stats never include club games.
- Team stats: W-D-L, goals for and against per match overall, at home and away. On a match card
  the home team's home split and the away team's away split are highlighted. Each card lists
  both teams' results in that competition.
- Player props for each team's top 6 by shots (goals count double): goals (1+, 2+), shots and
  shots on target (three steps around his average), goals + assists (1+, 2+). Cards: each
  team's 3 most-booked players, with yellows and reds accumulated and how often they're booked.
- `npm run data:soccer` pulls all four; `node scripts/fetch-soccer.mjs unl` pulls one
  (ucl, epl, unl, cnl or afcon).

## Line Movement

Paste the Splash Sports picks page (select all, copy, paste). The site reads every game's
spread and total, saves the paste on that device, and compares it with current lines:
college from the last site update until you tap Refresh (then live from CollegeFootballData,
one API call, with ESPN as a backup), NFL live from ESPN. Games are sorted by how far the line
moved, with the side that now has the better number, and key numbers (3, 7, 10) flagged.
The live lines come from `app/api/lines/route.js`, which runs on Vercel.

## How data gets to the site

Data lives in **Neon** (Postgres, added from Vercel's Storage tab), the same setup as the One &
Done league. **To set it up, follow [SETUP.md](SETUP.md).**

- `/api/cron/tick` is the updater. cron-job.org calls it every 15 minutes with `?key=CRON_SECRET`.
  Each run checks confirmed soccer lineups for matches starting soon, then runs at most one data
  job that's due (football every 12 hours, basketball and each soccer competition every 6).
  Add `&job=soccer:ucl` (etc.) to refresh one thing now, or `&status=1` to see the last runs.
- Each tab loads its data from `/api/data/<name>` (cached for 2 minutes). Soccer tabs get their
  confirmed lineups merged in, and an open page re-checks lineups every 5 minutes near kickoff.
- The jobs live in `scripts/jobs/`; storage is `scripts/lib/store.mjs`. Any document missing from
  Neon is copied once from the last snapshot committed in `data/`.
- If the database isn't reachable, the site falls back to that snapshot (built into `public/data/`).

## Confirmed lineups (soccer)

ESPN's match report lists each side's starting XI once it's announced, usually about an hour
before kickoff. On Top props for the day, starters get a **Starting** tag with their position,
and players on the bench or left out of the squad are tagged and drop to the bottom of each list.

## Making changes

Ask Claude: it pushes to GitHub and Vercel updates the site by itself in about a minute.
Data updates no longer commit to the repo, so there's nothing to pull first.

To run it on your own computer: `npm install`, then `npm run dev`. `npm run data` saves to
`data/local/` (or to Neon, if `DATABASE_URL` is in `.env.local`).

## How the numbers work

- ATS and O/U use the closing line: the number most sportsbooks listed for that game
  (ties go to DraftKings, then ESPN Bet, FanDuel, BetMGM, Caesars, William Hill, Bovada).
  CFBD's averaged "consensus" entry is only a fallback. Each game card shows which book
  the line came from. Pushes are left out of percentages.
- Team records and rankings are current season totals, on every week's view.
- Player prop thresholds sit around each player's own average: the average rounded down
  (to 50 yards for passing, 25 for rushing and receiving, whole TDs for passing TDs,
  whole catches for receptions),
  plus one step below and one above. Green means the player hit it at or above the
  flag percentage.
- A player's games are the games he recorded a pass, rush or catch.
- Touchdown rows show 2+ and 3+ TD only when hit in at least half his games, plus his current
  streak (or how many games since his last TD). The TD list sorts by TD rate, then streak.
- Top props this week ranks the players shown under each game by how many of their own
  benchmarks they clear at the flag % or better, then by overall hit rate (3+ games).
- The Kickoff menu on the props page filters by day and Saturday window (Central time).
- In the current week, games move to a hidden section at the bottom once kickoff passes.
- The conference menu shows a game if either team's conference is selected, and
  remembers your choices on each device.
