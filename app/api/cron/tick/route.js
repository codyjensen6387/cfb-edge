// The updater. cron-job.org calls /api/cron/tick?key=CRON_SECRET every 15 minutes (see SETUP.md).
// Add &job=soccer:ucl (or football, basketball, basketball:lines, soccer:epl, soccer:unl, soccer:cnl, soccer:afcon,
// lineups) to refresh one thing right now. /api/cron/tick?key=...&status=1 shows the last runs.
import { neonStore } from '@/scripts/lib/store.mjs';
import { tick } from '@/scripts/jobs/tick.mjs';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const maxDuration = 300;

function authorized(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const q = new URL(request.url).searchParams.get('key');
  const h = request.headers.get('authorization') || '';
  return q === secret || h === `Bearer ${secret}`;
}

export async function GET(request) {
  if (!authorized(request)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  if (!process.env.DATABASE_URL) return Response.json({ error: 'DATABASE_URL is not set. Add Neon from the Vercel Storage tab.' }, { status: 500 });
  const q = new URL(request.url).searchParams;
  const store = neonStore();
  if (q.get('status')) return Response.json((await store.get('jobs.json', { seed: false })) ?? {}, { headers: { 'Cache-Control': 'no-store' } });
  const logs = [];
  try {
    const report = await tick({ store, log: (m) => logs.push(m) }, { only: q.get('job') || undefined, debug: Boolean(q.get('debug')) });
    return Response.json(report, { status: report.error ? 500 : 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message, logs }, { status: 500 });
  }
}
