// One run of the updater, called every 15 minutes by cron-job.org (see SETUP.md):
// 1. Confirmed soccer lineups for matches kicking off soon (cheap; usually no calls at all).
// 2. At most one data job that's due, so each run stays well inside Vercel's time limit.
//    Eight jobs at 15-minute ticks means everything is refreshed within about two hours of being due.

import { runFootball } from './football.mjs';
import { runBasketball } from './basketball.mjs';
import { runBasketballLines } from './basketball-lines.mjs';
import { COMPETITIONS, runSoccer, runLineups } from './soccer.mjs';

const HOUR = 3600 * 1000;
export const JOBS = [
  { key: 'football', every: 12 * HOUR, run: (ctx) => runFootball(ctx) },
  { key: 'basketball', every: 6 * HOUR, run: (ctx) => runBasketball(ctx) },
  // Free ESPN lines for games CollegeBasketballData hasn't given a line (yet).
  { key: 'basketball:lines', every: 1 * HOUR, run: (ctx) => runBasketballLines(ctx) },
  ...COMPETITIONS.map((c) => ({ key: `soccer:${c.key}`, every: 6 * HOUR, run: (ctx) => runSoccer(ctx, c.key) })),
];

// only: a job key to run right now (e.g. "soccer:ucl"), "lineups" for lineups only, or nothing.
export async function tick({ store, log = () => {} }, { only, debug } = {}) {
  const ctx = { store, log };
  const report = { at: new Date().toISOString(), lineups: null, job: null, result: null, error: null };
  if (!only || only === 'lineups') {
    const dbg = debug ? [] : null;
    try { report.lineups = await runLineups(ctx, { debug: dbg }); } catch (e) { report.lineups = `failed: ${e.message}`; }
    if (dbg) report.debug = dbg;
  }
  if (only === 'lineups') return report;

  const status = (await store.get('jobs.json', { seed: false })) ?? {};
  const now = Date.now();
  let job;
  if (only) {
    job = JOBS.find((j) => j.key === only);
    if (!job) throw new Error(`Unknown job "${only}". Jobs: lineups, ${JOBS.map((j) => j.key).join(', ')}`);
  } else {
    // The most overdue job; a failed job waits an hour before trying again.
    const due = JOBS.map((j) => {
      const s = status[j.key] || {};
      const last = Math.max(Date.parse(s.ok || 0) || 0, s.failedAt ? Date.parse(s.failedAt) - j.every + HOUR : 0);
      return { j, overdue: now - last - j.every };
    }).filter((x) => x.overdue >= 0).sort((a, b) => b.overdue - a.overdue);
    job = due[0]?.j;
  }
  if (!job) return report;

  report.job = job.key;
  const entry = { ...(status[job.key] || {}) };
  try {
    report.result = await job.run(ctx);
    Object.assign(entry, { ok: new Date().toISOString(), result: report.result, error: null, failedAt: null });
  } catch (e) {
    report.error = e.message || String(e);
    Object.assign(entry, { failedAt: new Date().toISOString(), error: report.error });
  }
  // Re-read so two overlapping runs don't wipe each other's status.
  const latest = (await store.get('jobs.json', { seed: false })) ?? {};
  latest[job.key] = entry;
  await store.put('jobs.json', latest);
  return report;
}
