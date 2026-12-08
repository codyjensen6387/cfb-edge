// Soccer from ESPN's public feed (no key): the Champions League, the Premier League, the UEFA and
// CONCACAF Nations Leagues, and AFCON with its qualifiers. Each competition keeps a running state:
// the schedule day by day (settled days are skipped on later runs), plus one match report (player
// stats and cards) per finished match it hasn't saved yet.
//
// Lineups: ESPN's match report lists each side's starting XI once the clubs announce it (usually
// about an hour before kickoff). runLineups() checks matches kicking off soon and saves them to
// "<comp>-lineups.json", which the site merges into the competition's data.

import { buildSoccer, normalizeEvent, trimSummary, lineupFromSummary } from '../lib/build-soccer.mjs';
import { pick } from '../lib/build.mjs';
import { sleep } from './env.mjs';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const DAY = 24 * 3600 * 1000;
const MIN = 60 * 1000;
const MAX_SUMMARY_TRIES = 6;
const STATE_VERSION = 3; // 3 = cards in player stats, several leagues per competition

// startMonth/startDay: where each season's window begins (month is 0-based).
// AFCON starts in February so the qualifiers are included without last edition's tournament.
export const COMPETITIONS = [
  { key: 'ucl', name: 'Champions League', leagues: ['uefa.champions'], startMonth: 7, startDay: 15 },
  { key: 'epl', name: 'Premier League', leagues: ['eng.1'], startMonth: 7, startDay: 1 },
  { key: 'unl', name: 'UEFA Nations League', leagues: ['uefa.nations'], startMonth: 7, startDay: 15 },
  { key: 'cnl', name: 'CONCACAF Nations League', leagues: ['concacaf.nations.league'], startMonth: 7, startDay: 15 },
  { key: 'afcon', name: 'Africa Cup of Nations', leagues: ['caf.nations', 'caf.nations_qual'], startMonth: 1, startDay: 1 },
];

// The 2026-27 competitions start in 2026.
function currentSeason() {
  if (process.env.SOCCER_SEASON) return Number(process.env.SOCCER_SEASON);
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

function espnClient() {
  const c = { calls: 0 };
  c.get = async (league, route, params = {}) => {
    const url = new URL(`${BASE}/${league}${route}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 1; attempt <= 3; attempt++) {
      c.calls++;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (personal betting research site)', Accept: 'application/json' }, cache: 'no-store' });
      if (res.ok) return res.json();
      if (attempt === 3 || (res.status >= 400 && res.status < 500 && res.status !== 429)) throw new Error(`ESPN ${league}${route} returned ${res.status}`);
      await sleep(1500 * attempt);
    }
  };
  return c;
}
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

export async function runSoccer({ store, log = () => {} }, key) {
  const comp = COMPETITIONS.find((c) => c.key === key);
  if (!comp) throw new Error(`Unknown competition "${key}" (use ${COMPETITIONS.map((c) => c.key).join(', ')})`);
  const espn = espnClient();
  const season = currentSeason();
  const stateKey = `${comp.key}/state-${season}.json`;
  const state = (await store.get(stateKey)) ?? { season, events: {}, box: {}, tries: {}, daysDone: {}, lastRun: null };

  // Older state: keep the schedule, re-read match reports to pick up cards.
  if (state.v !== STATE_VERSION) {
    const lg = comp.leagues[0];
    const days = {};
    for (const [k, v] of Object.entries(state.daysDone || {})) days[k.includes(':') ? k : `${lg}:${k}`] = v;
    for (const e of Object.values(state.events || {})) e.league ||= lg;
    Object.assign(state, { v: STATE_VERSION, daysDone: days, box: {}, tries: {} });
  }
  state.key = comp.key;
  state.daysDone ||= {};

  const now = new Date();
  const start = new Date(Date.UTC(season, comp.startMonth, comp.startDay));
  const to = new Date(now.getTime() + 21 * DAY);
  const days = [];
  for (let t = start.getTime(); t <= to.getTime(); t += DAY) days.push(ymd(new Date(t)));

  // Every day in the window for each league, skipping settled days: more than two days back
  // with every match final (or no matches) means it never changes.
  const todo = comp.leagues.flatMap((lg) => days.filter((d) => !state.daysDone[`${lg}:${d}`]).map((d) => [lg, d]));
  for (let i = 0; i < todo.length; i += 6) {
    const batch = todo.slice(i, i + 6);
    const boards = await Promise.all(batch.map(([lg, d]) => espn.get(lg, '/scoreboard', { dates: d, limit: 100 }).catch(() => null)));
    batch.forEach(([lg, d], k) => {
      if (!boards[k]) return;
      const evs = (pick(boards[k], 'events') || []).map(normalizeEvent).filter((e) => e.id && e.id !== 'undefined');
      for (const e of evs) state.events[e.id] = { ...e, league: lg };
      const dayStart = Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T00:00:00Z`);
      if (dayStart < now.getTime() - 2 * DAY && evs.every((e) => e.completed)) state.daysDone[`${lg}:${d}`] = true;
    });
    await sleep(250);
  }

  // Match reports for finished matches we don't have yet.
  const missing = Object.values(state.events).filter((e) => e.completed && !state.box[e.id] && (state.tries[e.id] ?? 0) < MAX_SUMMARY_TRIES);
  for (const e of missing) {
    try {
      const sides = trimSummary(await espn.get(e.league || comp.leagues[0], '/summary', { event: e.id }));
      if (sides.length) state.box[e.id] = Object.fromEntries(sides.map((s) => [s.teamId, s.players]));
      else state.tries[e.id] = (state.tries[e.id] ?? 0) + 1;
    } catch {
      state.tries[e.id] = (state.tries[e.id] ?? 0) + 1;
    }
    await sleep(200);
  }

  state.lastRun = now.toISOString();
  await store.put(stateKey, state);
  const out = buildSoccer(state);
  out.name = comp.name;
  out.updatedAt = now.toISOString();
  await store.put(`${comp.key}.json`, out);
  const finished = out.games.filter((g) => g.completed).length;
  const msg = `${comp.name} ${season}-${String(season + 1).slice(2)}: ${out.games.length} matches (${finished} finished, ${Object.keys(state.box).length} with player stats). ESPN calls: ${espn.calls}.`;
  log(msg);
  return msg;
}

// Confirmed starting lineups for matches kicking off in the next 90 minutes (or that kicked off in
// the last 45, in case a lineup came out late). A match with both XIs saved isn't checked again.
export async function runLineups({ store, log = () => {} }, { before = 90 * MIN, after = 45 * MIN, debug = null, only = null } = {}) {
  const espn = espnClient();
  const now = Date.now();
  const notes = [];
  for (const comp of COMPETITIONS) {
    if (only && comp.key !== only) continue;
    // Today's schedule straight from ESPN's scoreboard (yesterday to tomorrow, so no time zone
    // edge drops a match), falling back to the saved schedule if ESPN doesn't answer.
    let games = [], source = 'espn';
    // One day per call (the same request the data job uses), yesterday to tomorrow in UTC.
    const dayList = [now - DAY, now, now + DAY].map((t) => ymd(new Date(t)));
    for (const lg of comp.leagues) {
      const boards = await Promise.all(dayList.map((d) => espn.get(lg, '/scoreboard', { dates: d, limit: 100 }).catch((err) => {
        source = `saved (ESPN scoreboard failed: ${err.message})`;
        return null;
      })));
      for (const board of boards.filter(Boolean)) {
        for (const e of (pick(board, 'events') || []).map(normalizeEvent)) {
          if (e.id && e.home.name && e.away.name) games.push({ id: e.id, league: lg, start: e.start, completed: e.completed, home: e.home.name, away: e.away.name });
        }
      }
    }
    games = [...new Map(games.map((g) => [g.id, g])).values()];
    if (source !== 'espn' && games.length) source = 'espn (some days failed)';
    if (!games.length && source.startsWith('saved')) games = (await store.get(`${comp.key}.json`))?.games || [];
    const soon = games.filter((g) => {
      if (g.completed || !g.start) return false;
      const t = Date.parse(g.start);
      return t - now <= before && now - t <= after;
    });
    if (debug) debug.push({ comp: comp.key, source, games: games.length, soon: soon.map((g) => `${g.away} at ${g.home} ${g.start}`) });
    if (!soon.length) continue;
    const lkey = `${comp.key}-lineups.json`;
    const saved = (await store.get(lkey, { seed: false })) ?? { games: {} };
    let changed = false;
    for (const g of soon) {
      if (saved.games[g.id]?.confirmed && !debug) continue;
      try {
        const summary = await espn.get(g.league || comp.leagues[0], '/summary', { event: g.id });
        const lineup = lineupFromSummary(summary);
        if (debug) {
          debug.push({
            match: `${g.away} at ${g.home}`, id: g.id, league: g.league || comp.leagues[0], keys: Object.keys(summary || {}),
            rosters: (summary?.rosters || []).map((r) => ({
              keys: Object.keys(r), team: r.team?.displayName, formation: r.formation ?? null,
              players: (r.roster || []).length, starters: (r.roster || []).filter((p) => p.starter === true).length,
              sample: (r.roster || [])[0] ? Object.keys(r.roster[0]) : null,
            })),
            parsed: { confirmed: lineup.confirmed, teams: Object.fromEntries(Object.entries(lineup.teams).map(([k, v]) => [k, v.starters.length])) },
          });
        }
        saved.games[g.id] = { ...lineup, checkedAt: new Date(now).toISOString() };
        changed = true;
        notes.push(`${g.away} at ${g.home}: ${lineup.confirmed ? 'lineups confirmed' : 'not out yet'}`);
      } catch (err) {
        notes.push(`${g.away} at ${g.home}: ${err.message}`);
      }
    }
    if (changed) {
      // Forget matches from more than 3 days ago so the file stays small.
      for (const [id, v] of Object.entries(saved.games)) if (now - Date.parse(v.checkedAt) > 3 * DAY) delete saved.games[id];
      saved.updatedAt = new Date(now).toISOString();
      await store.put(lkey, saved);
    }
  }
  const msg = notes.length ? `Lineups: ${notes.join('; ')}. ESPN calls: ${espn.calls}.` : 'Lineups: nothing to check (no matches in the next 90 minutes without confirmed lineups).';
  log(msg);
  return msg;
}
