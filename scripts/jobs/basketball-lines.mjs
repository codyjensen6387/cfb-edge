// College basketball lines from ESPN's free scoreboard (no key, no monthly quota).
// CollegeBasketballData is still the main source, but it shares one 1,000-call monthly key with
// CollegeFootballData, and once that runs out (or the key is missing) no new lines arrive.
// This job runs every hour and fills in a line for any game from yesterday through the next
// three days that doesn't have one yet. It never replaces a line CollegeBasketballData gave us.

import { buildCbb, dayKey } from '../lib/build-cbb.mjs';
import { sleep } from './env.mjs';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball';
const DAY = 24 * 3600 * 1000;

function currentSeason() {
  if (process.env.CBB_SEASON) return Number(process.env.CBB_SEASON);
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

// ESPN team id from the logo URL we already save for every Division I team.
const espnIdFromLogo = (logo) => (String(logo || '').match(/\/(\d+)\.png$/) || [])[1] || null;

// Home-team spread and the total from one ESPN event, or null when ESPN has no line.
export function espnLine(ev) {
  const comp = (ev.competitions || [])[0] || {};
  const cs = comp.competitors || [];
  const H = cs.find((c) => c.homeAway === 'home') || {};
  const A = cs.find((c) => c.homeAway === 'away') || {};
  const ht = H.team || {}, at = A.team || {};
  const o = (comp.odds || [])[0];
  if (!o) return null;
  const details = String(o.details || '').trim();
  let spread = null;
  if (/^(even|pk|pick)/i.test(details)) spread = 0;
  else {
    const m = details.match(/^(.+?)\s+([+-]?\d+(?:\.\d+)?)$/);
    if (m) {
      const fav = m[1].trim(), v = -Math.abs(parseFloat(m[2]));
      if (fav === ht.abbreviation) spread = v;
      else if (fav === at.abbreviation) spread = -v;
    }
  }
  if (spread === null && o.homeTeamOdds?.favorite !== undefined && num(o.spread) !== null) {
    const v = -Math.abs(num(o.spread));
    spread = o.homeTeamOdds.favorite ? v : -v;
  }
  if (spread === null) spread = num(o.spread);
  const total = num(o.overUnder);
  if (spread === null && total === null) return null;
  const src = o.provider?.name ? `${o.provider.name} via ESPN` : 'ESPN';
  return {
    homeId: String(ht.id ?? ''), awayId: String(at.id ?? ''), start: ev.date || comp.date || null,
    spread, total, src,
  };
}

// Fill only the parts of a line we don't have; returns the same object when nothing changes.
function fillLine(have, spread, total, src) {
  const cur = have || { spread: null, total: null, spreadSrc: null, totalSrc: null };
  const next = { ...cur };
  if (next.spread === null && spread !== null) { next.spread = spread; next.spreadSrc = src; }
  if (next.total === null && total !== null) { next.total = total; next.totalSrc = src; }
  return next.spread === cur.spread && next.total === cur.total ? have : next;
}

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

export async function runBasketballLines({ store, log = () => {} }) {
  const season = currentSeason();
  const stateKey = `cbb/state-${season}.json`;
  const state = await store.get(stateKey);
  if (!state?.games) throw new Error(`No basketball schedule saved yet (${stateKey}). Run the basketball job first.`);

  // ESPN id -> school name as CollegeBasketballData spells it.
  const schoolById = {};
  for (const [school, t] of Object.entries(state.teams || {})) {
    const id = espnIdFromLogo(t.logo);
    if (id) schoolById[id] = school;
  }

  // Games without a line, indexed by "day|school" for each side.
  const now = Date.now();
  const lo = now - 1.5 * DAY, hi = now + 3.5 * DAY;
  const open = {};
  for (const g of Object.values(state.games)) {
    const t = Date.parse(g.start);
    if (!(t >= lo && t <= hi) || g.status === 'cancelled') continue;
    const have = state.lines[g.id];
    if (have && have.spread !== null && have.total !== null) continue;
    const day = dayKey(g.start, g.tbd);
    open[`${day}|${g.home}`] = g;
    open[`${day}|${g.away}`] = g;
  }
  if (!Object.keys(open).length) {
    const msg = 'Basketball lines (ESPN): every game in the window already has a line.';
    log(msg);
    return msg;
  }

  let calls = 0, filled = 0, seen = 0, failed = 0;
  const fills = {};
  async function board(date) {
    const url = new URL(`${BASE}/scoreboard`);
    url.searchParams.set('dates', date);
    url.searchParams.set('groups', '50'); // all of Division I
    url.searchParams.set('limit', '400');
    for (let attempt = 1; attempt <= 2; attempt++) {
      calls++;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (personal betting research site)', Accept: 'application/json' }, cache: 'no-store' });
      if (res.ok) return (await res.json()).events || [];
      if (attempt === 2) throw new Error(`ESPN scoreboard ${date} returned ${res.status}`);
      await sleep(1500);
    }
  }

  const days = [];
  for (let t = now - DAY; t <= now + 3 * DAY; t += DAY) days.push(ymd(new Date(t)));
  const boards = await Promise.all(days.map((d) => board(d).catch(() => { failed++; return []; })));
  for (const ev of boards.flat()) {
    const line = espnLine(ev);
    if (!line) continue;
    seen++;
    const home = schoolById[line.homeId], away = schoolById[line.awayId];
    const day = dayKey(line.start, false);
    const g = (home && open[`${day}|${home}`]) || (away && open[`${day}|${away}`]);
    if (!g) continue;
    // Neutral-site games can list the teams the other way round.
    const flipped = (home && g.away === home) || (away && g.home === away);
    const spread = line.spread === null ? null : flipped ? -line.spread : line.spread;
    const before = state.lines[g.id];
    const after = fillLine(before, spread, line.total, line.src);
    if (after !== before) { state.lines[g.id] = after; fills[g.id] = { spread, total: line.total, src: line.src }; filled++; }
  }
  if (failed === days.length) throw new Error('ESPN scoreboard did not answer for any day.');

  if (filled) {
    // Re-read the state so a basketball run that finished meanwhile isn't overwritten.
    const latest = (await store.get(stateKey)) || state;
    for (const [id, f] of Object.entries(fills)) latest.lines[id] = fillLine(latest.lines[id], f.spread, f.total, f.src);
    await store.put(stateKey, latest);
    const old = await store.get('cbb.json');
    const out = buildCbb(latest);
    out.updatedAt = old?.updatedAt || latest.lastRun || new Date().toISOString();
    out.linesUpdatedAt = new Date().toISOString();
    await store.put('cbb.json', out);
  }
  const msg = `Basketball lines (ESPN): ${filled} games filled in (${seen} ESPN games with lines, ${new Set(Object.values(open)).size} of ours missing one). ESPN calls: ${calls}.`;
  log(msg);
  return msg;
}
