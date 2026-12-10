// College football from CollegeFootballData.com -> season.json.
// Finished weeks are saved once and reused, so each run only costs a few API calls.

import { buildSeason, normalizeGame, trimTeamBox, trimPlayerBox, pick } from '../lib/build.mjs';
import { sleep } from './env.mjs';

const MAX_RETRIES_FOR_MISSING = 6;
// Bump when the saved week format changes; older saved weeks get re-pulled once.
const WEEK_FORMAT = 2; // 2 = adds receptions

function currentSeason() {
  if (process.env.CFB_SEASON) return Number(process.env.CFB_SEASON);
  const now = new Date();
  return now.getUTCMonth() < 6 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
}

export async function runFootball({ store, log = () => {} }) {
  if (!process.env.CFBD_API_KEY) throw new Error('CFBD_API_KEY is not set.');
  let calls = 0;
  async function api(route, params) {
    const url = new URL('https://api.collegefootballdata.com' + route);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 1; attempt <= 3; attempt++) {
      calls++;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.CFBD_API_KEY}`, Accept: 'application/json' }, cache: 'no-store' });
      if (res.ok) return res.json();
      if (res.status === 401 || res.status === 403) throw new Error(`The API key was rejected (${res.status}). Check CFBD_API_KEY.`);
      // 429 = the key's monthly call limit is used up; retrying only wastes time.
      if (res.status === 429) throw new Error(`The CFBD/CBBD API key is answering 429 (too many calls, usually the 1,000-a-month limit, which resets on the 1st).`);
      if (attempt === 3) throw new Error(`${route} returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
      await sleep(2000 * attempt);
    }
  }

  const year = currentSeason();
  const base = { year, seasonType: 'regular' };
  const [fbsTeams, rawGames, rawLines] = await Promise.all([
    api('/teams/fbs', { year }),
    api('/games', { ...base, classification: 'fbs' }),
    api('/lines', base),
  ]);

  const fbs = new Set(fbsTeams.map((t) => pick(t, 'school')));
  const games = rawGames.map(normalizeGame).filter((g) => fbs.has(g.home) || fbs.has(g.away));

  const playedWeeks = [...new Set(games.filter((g) => g.completed).map((g) => g.week))].sort((a, b) => a - b);
  const weeks = [];
  for (const week of playedWeeks) {
    const key = `weeks/${year}/week-${week}.json`;
    let saved = await store.get(key);

    const completed = games.filter((g) => g.week === week && g.completed).map((g) => g.id);
    const missing = (wk) => {
      const have = new Set((wk?.players || []).map((x) => x.id));
      return completed.filter((id) => !have.has(id));
    };

    const outdated = saved && saved.v !== WEEK_FORMAT;
    if (!saved || outdated || (missing(saved).length && (saved.tries ?? 0) < MAX_RETRIES_FOR_MISSING)) {
      const params = { ...base, week, classification: 'fbs' };
      const [teamBox, playerBox] = await Promise.all([api('/games/teams', params), api('/games/players', params)]);
      const prevTries = outdated ? 0 : saved?.tries ?? 0;
      saved = { v: WEEK_FORMAT, week, fetchedAt: new Date().toISOString(), teams: trimTeamBox(teamBox), players: trimPlayerBox(playerBox) };
      saved.tries = missing(saved).length ? prevTries + 1 : 0;
      await store.put(key, saved);
      log(`Week ${week}: saved box scores for ${saved.players.length} games`);
    }
    weeks.push(saved);
  }

  const season = buildSeason({ year, fbsTeams, games, rawLines, weeks });
  season.updatedAt = new Date().toISOString();
  await store.put('season.json', season);

  const upcoming = season.games.filter((g) => !g.completed).length;
  const msg = `Football ${year}: ${season.games.length} games (${upcoming} upcoming). API calls: ${calls}.`;
  log(msg);
  return msg;
}
