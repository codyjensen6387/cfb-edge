// Serves one tab's data from Neon. Soccer competitions get their confirmed lineups merged in.
import { neonStore } from '@/scripts/lib/store.mjs';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
const NAMES = new Set(['season', 'cbb', 'ucl', 'epl', 'unl', 'cnl', 'afcon']);
const SOCCER = new Set(['ucl', 'epl', 'unl', 'cnl', 'afcon']);

export async function GET(_request, { params }) {
  const name = params.name;
  if (!NAMES.has(name)) return Response.json({ error: 'Unknown data file' }, { status: 404 });
  // No database yet: the browser falls back to the files built into the site.
  if (!process.env.DATABASE_URL) return Response.json({ error: 'No database' }, { status: 503 });
  try {
    const store = neonStore();
    const text = await store.getText(`${name}.json`);
    if (!text) return Response.json({ error: 'No data yet' }, { status: 404 });
    let body = text;
    if (SOCCER.has(name)) {
      const lineups = await store.getText(`${name}-lineups.json`, { seed: false });
      if (lineups) body = `${text.replace(/}\s*$/, '')},"lineups":${lineups}}`;
    }
    // Browsers and Vercel's cache keep it for 2 minutes, so the database isn't woken on every visit.
    return new Response(body, {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=600' },
    });
  } catch (e) {
    return Response.json({ error: e.message || 'Database error' }, { status: 500 });
  }
}
