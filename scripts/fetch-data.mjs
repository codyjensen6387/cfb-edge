// `npm run data:football`: pulls college football (see scripts/jobs/football.mjs).
// Saves to Neon if DATABASE_URL is in .env.local, otherwise to data/local/.
import { cli } from './jobs/env.mjs';
import { runFootball } from './jobs/football.mjs';
cli(runFootball);
