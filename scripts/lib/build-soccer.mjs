// Pure functions for soccer competitions (Champions League, Nations Leagues, AFCON):
// ESPN scoreboard and match summaries in, one <competition>.json out.
// ESPN's feed is unofficial, so every field is read defensively.

import { pick } from './build.mjs';
import { dayKey } from './build-cbb.mjs';

const num = (v) => {
  if (v && typeof v === 'object') v = v.value ?? v.displayValue;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const round2 = (n) => (n === null ? null : Math.round(n * 100) / 100);

function teamOf(competitor) {
  const t = pick(competitor, 'team') || {};
  const logos = pick(t, 'logos') || [];
  return {
    id: String(pick(t, 'id') ?? ''),
    name: pick(t, 'displayName', 'shortDisplayName', 'name') || null,
    logo: pick(t, 'logo') || pick(logos[0] || {}, 'href') || null,
  };
}

export function normalizeEvent(ev) {
  const comp = (pick(ev, 'competitions') || [])[0] || {};
  const cs = pick(comp, 'competitors') || [];
  const side = (ha) => cs.find((c) => pick(c, 'homeAway') === ha) || {};
  const H = side('home'), A = side('away');
  const type = pick(pick(ev, 'status') || pick(comp, 'status') || {}, 'type') || {};
  const completed = pick(type, 'completed') === true;
  return {
    id: String(pick(ev, 'id')),
    start: pick(ev, 'date') || pick(comp, 'date') || null,
    completed,
    state: pick(type, 'state') || null,
    neutral: Boolean(pick(comp, 'neutralSite')),
    home: teamOf(H),
    away: teamOf(A),
    homeScore: completed ? num(pick(H, 'score')) : null,
    awayScore: completed ? num(pick(A, 'score')) : null,
  };
}

// Stats arrive as [{ name, value }] or as a plain object; return a name -> number map.
function statMap(stats) {
  const out = {};
  if (Array.isArray(stats)) {
    for (const s of stats) {
      const k = pick(s, 'name', 'abbreviation');
      if (k) out[k] = num(pick(s, 'value', 'displayValue'));
    }
  } else if (stats && typeof stats === 'object') {
    for (const [k, v] of Object.entries(stats)) out[k] = num(v);
  }
  return out;
}
const cameOn = (p) => {
  const s = pick(p, 'subbedIn');
  return s === true || (s && typeof s === 'object' && pick(s, 'didSub') === true);
};

// Yellow and red cards per athlete from the match's key events (a backup for roster stats).
function cardsFromEvents(summary) {
  const out = {};
  for (const ev of pick(summary, 'keyEvents') || []) {
    const text = String(pick(pick(ev, 'type') || {}, 'text', 'type') || '').toLowerCase();
    const kind = text.includes('red') ? 'r' : text.includes('yellow') ? 'y' : null;
    if (!kind) continue;
    for (const p of pick(ev, 'participants') || []) {
      const id = pick(pick(p, 'athlete') || {}, 'id');
      if (id === undefined) continue;
      const c = (out[String(id)] ||= { y: 0, r: 0 });
      c[kind]++;
    }
  }
  return out;
}

// Players who appeared: [athleteId, name, goals, assists, shots, shotsOnTarget, started, yellows, reds].
export function trimSummary(summary) {
  const evCards = cardsFromEvents(summary);
  return (pick(summary, 'rosters') || []).map((r) => {
    const teamId = String(pick(pick(r, 'team') || {}, 'id') ?? '');
    const players = (pick(r, 'roster') || [])
      .map((p) => {
        const a = pick(p, 'athlete') || {};
        const s = statMap(pick(p, 'stats'));
        const started = pick(p, 'starter') === true;
        const played = started || cameOn(p) || (s.appearances ?? 0) > 0 || (s.totalShots ?? 0) > 0 || (s.totalGoals ?? 0) > 0;
        const name = pick(a, 'displayName', 'fullName', 'shortName');
        if (!played || !name) return null;
        const id = String(pick(a, 'id') ?? name);
        const ev = evCards[id] || { y: 0, r: 0 };
        return [id, name, s.totalGoals ?? 0, s.goalAssists ?? 0, s.totalShots ?? 0, s.shotsOnTarget ?? 0, started ? 1 : 0,
          s.yellowCards ?? ev.y, s.redCards ?? ev.r];
      })
      .filter(Boolean);
    return { teamId, players };
  }).filter((r) => r.teamId && r.players.length);
}

// Starting lineups from a match report: { confirmed, teams: { teamName: { formation, starters, bench } } }.
// Before kickoff ESPN lists a side's players only once its XI is announced; confirmed means both
// sides have 11 starters.
export function lineupFromSummary(summary) {
  const teams = {};
  for (const r of pick(summary, 'rosters') || []) {
    const t = pick(r, 'team') || {};
    const name = pick(t, 'displayName', 'shortDisplayName', 'name');
    if (!name) continue;
    const starters = [], bench = [];
    for (const p of pick(r, 'roster') || []) {
      const a = pick(p, 'athlete') || {};
      const pname = pick(a, 'displayName', 'fullName', 'shortName');
      if (!pname) continue;
      const pos = pick(pick(p, 'position') || {}, 'abbreviation') || null;
      const row = { id: String(pick(a, 'id') ?? pname), name: pname, pos };
      (pick(p, 'starter') === true ? starters : bench).push(row);
    }
    if (starters.length || bench.length) teams[name] = { formation: pick(r, 'formation') || null, starters, bench };
  }
  const sides = Object.values(teams);
  return { confirmed: sides.length >= 2 && sides.every((s) => s.starters.length >= 11), teams };
}

export function buildSoccer(state) {
  const events = Object.values(state.events)
    .filter((e) => e.home.name && e.away.name && e.start)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));

  const T = {};
  const team = (t) => (T[t.id] ||= {
    id: t.id, name: t.name, logo: t.logo, w: 0, d: 0, l: 0,
    all: { g: 0, gf: 0, ga: 0 }, home: { g: 0, gf: 0, ga: 0 }, away: { g: 0, gf: 0, ga: 0 },
  });
  for (const e of events) {
    const H = team(e.home), A = team(e.away);
    H.logo ||= e.home.logo; A.logo ||= e.away.logo;
    if (!e.completed || e.homeScore === null || e.awayScore === null) continue;
    // A neutral-site final counts toward overall only, not the home or away split.
    const add = (t, split, gf, ga) => {
      for (const k of e.neutral ? ['all'] : ['all', split]) { t[k].g++; t[k].gf += gf; t[k].ga += ga; }
      gf > ga ? t.w++ : gf < ga ? t.l++ : t.d++;
    };
    add(H, 'home', e.homeScore, e.awayScore);
    add(A, 'away', e.awayScore, e.homeScore);
  }

  const list = Object.values(T);
  const per = (s, k) => (s.g ? s[k] / s.g : null);
  for (const t of list) {
    t.avg = {
      gf: per(t.all, 'gf'), ga: per(t.all, 'ga'),
      homeGf: per(t.home, 'gf'), homeGa: per(t.home, 'ga'),
      awayGf: per(t.away, 'gf'), awayGa: per(t.away, 'ga'),
    };
    t.ranks = {};
  }
  const rankBy = (key, higherIsBetter) => {
    const rated = list.filter((t) => t.avg[key] !== null)
      .sort((a, b) => (higherIsBetter ? b.avg[key] - a.avg[key] : a.avg[key] - b.avg[key]));
    rated.forEach((t, i) => {
      const prev = rated[i - 1];
      t.ranks[key] = prev && prev.avg[key] === t.avg[key] ? prev.ranks[key] : i + 1;
    });
  };
  rankBy('gf', true); rankBy('homeGf', true); rankBy('awayGf', true);
  rankBy('ga', false); rankBy('homeGa', false); rankBy('awayGa', false);

  const teams = {};
  for (const t of list) {
    teams[t.name] = {
      name: t.name, logo: t.logo, w: t.w, d: t.d, l: t.l,
      games: { all: t.all.g, home: t.home.g, away: t.away.g },
      avg: Object.fromEntries(Object.entries(t.avg).map(([k, v]) => [k, round2(v)])),
      ranks: t.ranks,
    };
  }

  const games = events.map((e) => ({
    id: e.id, league: e.league || null, start: e.start, date: dayKey(e.start, false), completed: e.completed, neutral: e.neutral,
    home: e.home.name, away: e.away.name, homeScore: e.homeScore, awayScore: e.awayScore,
  }));

  // Player logs: [yyyymmdd, goals, assists, shots, shotsOnTarget, started, yellows, reds].
  const nameById = Object.fromEntries(list.map((t) => [t.id, t.name]));
  const byTeam = {};
  for (const e of events) {
    if (!e.completed) continue;
    const sides = state.box[e.id];
    if (!sides) continue;
    const date = Number(dayKey(e.start, false).replace(/-/g, ''));
    for (const [teamId, players] of Object.entries(sides)) {
      const teamName = nameById[teamId];
      if (!teamName) continue;
      const roster = (byTeam[teamName] ||= {});
      for (const [id, name, goals, ast, shots, sot, started, yellows = 0, reds = 0] of players) {
        (roster[id] ||= { id, n: name, g: [] }).g.push([date, goals, ast, shots, sot, started, yellows, reds]);
      }
    }
  }
  const players = {};
  for (const [teamName, roster] of Object.entries(byTeam)) {
    // Keep the attackers (shots, goals) and the players who pick up cards.
    const attack = (p) => p.g.reduce((s, x) => s + x[3] + 2 * x[1], 0);
    const cards = (p) => p.g.reduce((s, x) => s + (x[6] || 0) + 2 * (x[7] || 0), 0);
    const all = Object.values(roster);
    const keep = new Set([
      ...[...all].sort((a, b) => attack(b) - attack(a)).slice(0, 10),
      ...all.filter((p) => cards(p) > 0).sort((a, b) => cards(b) - cards(a)).slice(0, 5),
    ]);
    players[teamName] = [...keep];
  }

  return { season: state.season, key: state.key, teams, games, players };
}
