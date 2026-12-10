// The confirmed lineups for one soccer competition, so an open page can pick them up without
// downloading the whole competition again. If the last check is more than 4 minutes old, this
// checks ESPN right away, so lineups appear whenever someone has the page open, even if the
// 15-minute updater hasn't run.
import { neonStore } from '@/scripts/lib/store.mjs';
import { runLineups } from '@/scripts/jobs/soccer.mjs';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const maxDuration = 60;
const COMPS = new Set(['ucl', 'epl', 'unl', 'cnl', 'afcon']);
const STALE = 4 * 60 * 1000;

export async function GET(_request, { params }) {
  const comp = params.comp;
  if (!COMPS.has(comp)) return Response.json({ error: 'Unknown competition' }, { status: 404 });
  if (!process.env.DATABASE_URL) return Response.json({ games: {} }, { status: 503 });
  try {
    const store = neonStore();
    const key = `${comp}-lineups.json`;
    let doc = await store.get(key, { seed: false });
    const checked = Date.parse(doc?.checkedAt || doc?.updatedAt || 0) || 0;
    if (Date.now() - checked > STALE) {
      await runLineups({ store }, { only: comp }).catch(() => {});
      doc = (await store.get(key, { seed: false })) ?? { games: {} };
      doc.checkedAt = new Date().toISOString();
      await store.put(key, doc);
    }
    return new Response(JSON.stringify(doc || { games: {} }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=60' },
    });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
