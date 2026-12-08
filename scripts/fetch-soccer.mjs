// `npm run data:soccer`: pulls every soccer competition, or one: `node scripts/fetch-soccer.mjs unl`
// (ucl, epl, unl, cnl or afcon). Add `lineups` to check confirmed lineups for matches starting soon.
// Saves to Neon if DATABASE_URL is in .env.local, otherwise to data/local/.
import { cli } from './jobs/env.mjs';
import { COMPETITIONS, runSoccer, runLineups } from './jobs/soccer.mjs';

const only = process.argv[2];
cli(async (ctx) => {
  if (only === 'lineups') return runLineups(ctx);
  let failed = 0;
  for (const c of COMPETITIONS) {
    if (only && c.key !== only) continue;
    try { await runSoccer(ctx, c.key); } catch (err) { failed++; console.error(`${c.name}: ${err.message || err}`); }
  }
  if (failed) throw new Error(`${failed} competition(s) failed`);
});
