// `npm run data:basketball`: pulls college basketball (see scripts/jobs/basketball.mjs).
// Saves to Neon if DATABASE_URL is in .env.local, otherwise to data/local/.
import { cli } from './jobs/env.mjs';
import { runBasketball } from './jobs/basketball.mjs';
cli(runBasketball);
