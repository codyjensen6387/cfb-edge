// College basketball from CollegeBasketballData.com -> cbb.json.
// Keeps a running state so each run only asks for the last few days and the week ahead,
// plus box scores for games that finished since the last run (about 4 to 6 API calls a run).

import { buildCbb, normalizeCbbGame, trimTeamBox, trimPlayerBox, powerConf, espnLogo, consensusLine } from '../lib/build-cbb.mjs';
import { pick } from '../lib/build.mjs';
import { sleep } from './env.mjs';

const DAY = 24 * 3600 * 1000;
const MAX_BOX_TRIES = 6;
const STATE_VERSION = 2; // 2 = every Division I team, not just the power conferences

// The 2026-27 season is season 2027 on CollegeBasketballData.
function currentSeason() {
  if (process.env.CBB_SEASON) return Number(process.env.CBB_SEASON);
  const now = new Date();
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

// Split [from, to] into windows so no single call hits the API's row limits.
function windows(from, to, days) {
  const out = [];
  for (let a = from.getTime(); a < to.getTime(); a += days * DAY) {
    out.push([new Date(a).toISOString(), new Date(Math.min(a + days * DAY, to.getTime())).toISOString()]);
  }
  return out;
}

export async function runBasketball({ store, log = () => {} }) {
  let calls = 0;
  async function api(route, params) {
    const url = new URL('https://api.collegebasketballdata.com' + route);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 1; attempt <= 3; attempt++) {
      calls++;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.CFBD_API_KEY}`, Accept: 'application/json' }, cache: 'no-store' });
      if (res.ok) return res.json();
      if (res.status === 401 || res.status === 403) throw new Error(`The basketball API rejected the key (${res.status}). Check CFBD_API_KEY.`);
      // 429 = the key's monthly call limit is used up; retrying only wastes time.
      if (res.status === 429) throw new Error(`The CFBD/CBBD API key is answering 429 (too many calls, usually the 1,000-a-month limit, which resets on the 1st).`);
      if (attempt === 3) throw new Error(`${route} returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
      await sleep(2000 * attempt);
    }
  }

  if (!process.env.CFBD_API_KEY) throw new Error('CFBD_API_KEY is not set.');

  const season = currentSeason();
  const stateKey = `cbb/state-${season}.json`;
  const state = (await store.get(stateKey))
    ?? { season, games: {}, lines: {}, box: {}, players: {}, boxTries: {}, teams: {}, teamsAt: null, lastRun: null };

  // Older state only tracked power-conference games: pull the season again for every team.
  if (state.v !== STATE_VERSION) {
    Object.assign(state, { v: STATE_VERSION, lastRun: null, teamsAt: null, box: {}, players: {}, boxTries: {} });
  }

  const now = new Date();
  const seasonStart = new Date(Date.UTC(season - 1, 9, 25)); // late October

  // Every Division I team (anyone with a conference) and its logo, refreshed weekly.
  if (!state.teamsAt || now - Date.parse(state.teamsAt) > 7 * DAY) {
    const rows = await api('/teams', { season });
    const teams = {};
    for (const t of rows) {
      const raw = pick(t, 'conference');
      const school = pick(t, 'school');
      if (!raw || !school) continue;
      const power = powerConf(raw);
      teams[school] = { conference: power || String(raw), power: Boolean(power), logo: espnLogo(pick(t, 'sourceId')) };
    }
    if (Object.keys(teams).length) { state.teams = teams; state.teamsAt = now.toISOString(); }
  }

  // Schedule and lines: from a couple of days before the last run through the next 8 days.
  const from = state.lastRun ? new Date(Math.max(seasonStart, Math.min(Date.parse(state.lastRun), now) - 2 * DAY)) : seasonStart;
  const to = new Date(now.getTime() + 8 * DAY);
  const isD1 = (n) => Boolean(state.teams[n]);
  const isPowerName = (n) => Boolean(state.teams[n]?.power);
  for (const [a, b] of windows(from, to, 10)) {
    const [rows, lines] = await Promise.all([
      api('/games', { season, startDateRange: a, endDateRange: b }),
      api('/lines', { season, startDateRange: a, endDateRange: b }),
    ]);
    for (const row of rows) {
      const g = normalizeCbbGame(row);
      if (g.id === undefined) continue;
      if (g.homeConfName || g.awayConfName || isD1(g.home) || isD1(g.away)) state.games[g.id] = g;
    }
    for (const row of lines) {
      const id = pick(row, 'gameId', 'id');
      if (!state.games[id]) continue;
      const line = consensusLine(row);
      if (line.spread !== null || line.total !== null) state.lines[id] = line;
    }
  }

  // Box scores for finished games we don't have yet: team stats for everyone,
  // player stats only for power-conference teams (the only ones with player props).
  const missing = Object.values(state.games).filter(
    (g) => g.completed && !state.box[g.id] && (state.boxTries[g.id] ?? 0) < MAX_BOX_TRIES
  );
  if (missing.length) {
    const earliest = new Date(Math.min(...missing.map((g) => Date.parse(g.start))) - DAY / 2);
    for (const [a, b] of windows(earliest, now, 5)) {
      const [teamRows, playerRows] = await Promise.all([
        api('/games/teams', { season, startDateRange: a, endDateRange: b }),
        api('/games/players', { season, startDateRange: a, endDateRange: b }),
      ]);
      for (const row of teamRows) {
        const { id, team, box } = trimTeamBox(row);
        if (!state.games[id] || !isD1(team)) continue;
        (state.box[id] ||= {})[team] = box;
      }
      for (const row of playerRows) {
        const { id, team, players } = trimPlayerBox(row);
        if (!state.games[id] || !isPowerName(team) || !players.length) continue;
        (state.players[id] ||= {})[team] = players;
      }
    }
    for (const g of missing) if (!state.box[g.id]) state.boxTries[g.id] = (state.boxTries[g.id] ?? 0) + 1;
  }

  state.lastRun = now.toISOString();
  await store.put(stateKey, state);

  const out = buildCbb(state);
  out.updatedAt = now.toISOString();
  await store.put('cbb.json', out);
  const done = out.games.filter((g) => g.completed).length;
  const power = Object.values(out.teams).filter((t) => t.power).length;
  const msg = (`Basketball ${season}: ${out.games.length} games (${done} finished, ${Object.keys(state.box).length} with box scores), ${Object.keys(out.teams).length} teams (${power} power). API calls: ${calls}.`);
  log(msg);
  return msg;
}
