// Just the confirmed lineups for one soccer competition, so an open page can pick them up
// without downloading the whole competition again.
import { neonStore } from '@/scripts/lib/store.mjs';

export const dynamic = 'force-dynamic';
const COMPS = new Set(['ucl', 'epl', 'unl', 'cnl', 'afcon']);

export async function GET(_request, { params }) {
  if (!COMPS.has(params.comp)) return Response.json({ error: 'Unknown competition' }, { status: 404 });
  if (!process.env.DATABASE_URL) return Response.json({ games: {} }, { status: 503 });
  try {
    const text = await neonStore().getText(`${params.comp}-lineups.json`, { seed: false });
    return new Response(text || '{"games":{}}', {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=120' },
    });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}
