'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  TZ, StatRow, Ranked, TeamName, Rungs, MIN_PLAYER_GAMES, benchScore, TopList, useRememberedSet, MultiSelect,
  StartedSection, IncludeStarted, tagStarted,
} from './Board';
import { soccerProps, cardProps, lineupBadge } from '@/lib/soccer-props';

// ---------- Dates and kickoff windows (Central time) ----------

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const todayKey = () => dayFmt.format(new Date());
function dateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}
function kickoff(g, withDate = true) {
  if (!g.start) return 'TBD';
  const opts = { timeZone: TZ, hour: 'numeric', minute: '2-digit' };
  if (withDate) Object.assign(opts, { weekday: 'short', month: 'short', day: 'numeric' });
  return new Date(g.start).toLocaleString('en-US', opts);
}

// Champions League matches kick off in two windows (about 11:45 am and 2:00 pm Central);
// national-team matches are spread across the day, so they get broader windows.
const SLOT_SETS = {
  ucl: [
    { key: 'early', label: 'Early kickoff (about 11:45 am)' },
    { key: 'late', label: 'Late kickoff (about 2 pm)' },
  ],
  epl: [
    { key: 'early', label: 'Early (before 8:30 am)' },
    { key: 'morning', label: 'Morning (8:30–11 am)' },
    { key: 'midday', label: 'Midday (11 am–1 pm)' },
    { key: 'afternoon', label: 'Afternoon (1 pm or later)' },
  ],
  day: [
    { key: 'morning', label: 'Morning (before noon)' },
    { key: 'afternoon', label: 'Afternoon (noon–5 pm)' },
    { key: 'evening', label: 'Evening (5 pm or later)' },
  ],
};
const minuteFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function slotOf(g, mode) {
  if (!g.start) return mode === 'ucl' ? 'late' : mode === 'epl' ? 'afternoon' : 'evening';
  const parts = Object.fromEntries(minuteFmt.formatToParts(new Date(g.start)).map((p) => [p.type, p.value]));
  const mins = Number(parts.hour) * 60 + Number(parts.minute);
  if (mode === 'ucl') return mins < 13 * 60 + 30 ? 'early' : 'late';
  if (mode === 'epl') return mins < 8 * 60 + 30 ? 'early' : mins < 11 * 60 ? 'morning' : mins < 13 * 60 ? 'midday' : 'afternoon';
  return mins < 12 * 60 ? 'morning' : mins < 17 * 60 ? 'afternoon' : 'evening';
}

const recText = (t) => (t ? `${t.w}-${t.d}-${t.l}` : '–');

// ---------- Results this season ----------

function resultFor(team, g) {
  const isHome = g.home === team;
  const gf = isHome ? g.homeScore : g.awayScore;
  const ga = isHome ? g.awayScore : g.homeScore;
  return { isHome, opp: isHome ? g.away : g.home, gf, ga, r: gf > ga ? 'W' : gf < ga ? 'L' : 'D' };
}

const RESULTS_ON_CARD = 8;

function SeasonResults({ team, games, exclude, onOpen }) {
  const all = games
    .filter((g) => g.completed && g.homeScore !== null && g.id !== exclude && (g.home === team || g.away === team))
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  if (!all.length) return <p className="muted hist-empty">No results yet</p>;
  const list = all.slice(0, RESULTS_ON_CARD);
  return (
    <ul className="hist">
      {all.length > list.length ? <li className="hist-note muted">Last {list.length} of {all.length}</li> : null}
      {list.map((g) => {
        const r = resultFor(team, g);
        return (
          <li key={g.id}>
            <span className={`res res-${r.r}`}>{r.r}</span>
            <span className="hist-score">{r.gf}-{r.ga}</span>
            <span className="hist-opp">
              {g.neutral ? 'vs' : r.isHome ? 'vs' : '@'}{' '}
              <button type="button" className="linkish" onClick={() => onOpen(r.opp)}>{r.opp}</button>
            </span>
          </li>
        );
      })}
      {all.length > list.length ? (
        <li><button type="button" className="linkish hist-more" onClick={() => onOpen(team)}>All {all.length} results</button></li>
      ) : null}
    </ul>
  );
}

// ---------- Player props ----------

function StatLine({ label, s, n, th, suffix }) {
  return (
    <div className="hline">
      <span className="hlabel">{label}</span>
      <span className="pstat havg">{s.avg.toFixed(1)}</span>
      <Rungs rungs={s.rungs} n={n} th={th} suffix={suffix} />
    </div>
  );
}

function CardRows({ players, th }) {
  const list = useMemo(() => cardProps(players), [players]);
  if (!list.length) return null;
  return (
    <div className="pgroup cards">
      <h5>Cards (most booked)</h5>
      {list.map((p) => (
        <div className="prow" key={p.name}>
          <span className="pname">{p.name}</span>
          <span className={`chip ${p.booked / p.n >= th ? 'hit' : ''}`}>Booked in {p.booked}/{p.n}</span>
          <span className="card-count"><span className="card y" aria-hidden="true" />{p.yellows}</span>
          {p.reds ? <span className="card-count"><span className="card r" aria-hidden="true" />{p.reds}</span> : null}
          <span className="sr-only">{p.yellows} yellow, {p.reds} red</span>
        </div>
      ))}
    </div>
  );
}

function SoccerTeamProps({ name, players, th }) {
  const list = useMemo(() => soccerProps(players), [players]);
  return (
    <div className="tprops">
      {name ? <h4 className="tprops-name">{name}</h4> : null}
      {list.length === 0 ? <p className="muted">No player stats yet.</p> : null}
      {list.map((p) => (
        <div className="pblock hblock sblock" key={p.name}>
          <div className="prow">
            <span className="pname">{p.name}</span>
            <span className="pstat">{p.n} {p.n === 1 ? 'match' : 'matches'}, {p.starts} {p.starts === 1 ? 'start' : 'starts'}</span>
          </div>
          <StatLine label="Goals" s={p.goals} n={p.n} th={th} />
          <StatLine label="Shots" s={p.shots} n={p.n} th={th} />
          <StatLine label="SOT" s={p.sot} n={p.n} th={th} />
          <StatLine label="G+A" s={p.ga} n={p.n} th={th} />
        </div>
      ))}
      <CardRows players={players} th={th} />
    </div>
  );
}

// ---------- Game card ----------

function GameCard({ g, teams, games, players, th, total, onOpen, comp }) {
  const A = teams[g.away], H = teams[g.home];
  // Highlight the split that applies to this match: home team at home, away team away.
  const cell = (t, k, mode) => (
    <span className={mode === 'on' ? 'focus' : mode === 'off' ? 'dim' : ''}>
      <Ranked value={t?.avg[k] ?? null} rank={t?.ranks[k]} total={total} digits={2} />
    </span>
  );
  const on = g.neutral ? null : 'on';
  const off = g.neutral ? null : 'off';

  return (
    <article className="game">
      <header className="game-head">
        <TeamName team={A} fallback={g.away} onOpen={onOpen} />
        <span className="at">{g.neutral ? 'vs' : '@'}</span>
        <TeamName team={H} fallback={g.home} onOpen={onOpen} />
      </header>
      <p className="meta"><span>{kickoff(g)}</span>{g.neutral ? <span>Neutral site</span> : null}</p>
      {g.completed && g.homeScore !== null ? (
        <div className="result"><p className="final">Final: {g.away} {g.awayScore}, {g.home} {g.homeScore}</p></div>
      ) : null}

      <div className="tape">
        <StatRow label="Record (W-D-L)" away={recText(A)} home={recText(H)} />

        <h3 className="group">Goals for, per match</h3>
        <StatRow label="All matches" away={cell(A, 'gf')} home={cell(H, 'gf')} />
        <StatRow label="At home" away={cell(A, 'homeGf', off)} home={cell(H, 'homeGf', on)} />
        <StatRow label="Away" away={cell(A, 'awayGf', on)} home={cell(H, 'awayGf', off)} />

        <h3 className="group">Goals against, per match</h3>
        <StatRow label="All matches" away={cell(A, 'ga')} home={cell(H, 'ga')} />
        <StatRow label="At home" away={cell(A, 'homeGa', off)} home={cell(H, 'homeGa', on)} />
        <StatRow label="Away" away={cell(A, 'awayGa', on)} home={cell(H, 'awayGa', off)} />

        <h3 className="group">{comp} results this season</h3>
        <div className="hist-pair">
          <SeasonResults team={g.away} games={games} exclude={g.id} onOpen={onOpen} />
          <SeasonResults team={g.home} games={games} exclude={g.id} onOpen={onOpen} />
        </div>
      </div>

      <details className="props">
        <summary>Player props</summary>
        <SoccerTeamProps name={g.away} players={players[g.away]} th={th} />
        <SoccerTeamProps name={g.home} players={players[g.home]} th={th} />
      </details>
    </article>
  );
}

// ---------- Team page ----------

function TeamView({ name, teams, games, players, th, total, onOpen, onClose, comp }) {
  const t = teams[name];
  const schedule = useMemo(() => games.filter((g) => g.home === name || g.away === name), [games, name]);
  if (!t) {
    return (
      <section className="teamview">
        <button type="button" className="back" onClick={onClose}>All matches</button>
        <p className="notice">No {comp} team named {name}.</p>
      </section>
    );
  }
  const splits = [
    ['Goals for, all', 'gf'], ['Goals for, at home', 'homeGf'], ['Goals for, away', 'awayGf'],
    ['Goals against, all', 'ga'], ['Goals against, at home', 'homeGa'], ['Goals against, away', 'awayGa'],
  ];
  return (
    <section className="teamview">
      <button type="button" className="back" onClick={onClose}>All matches</button>
      <header className="team-hero">
        {t.logo ? <img src={t.logo} alt="" width="56" height="56" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
        <div><h2 className="hero-name">{t.name}</h2></div>
      </header>
      <dl className="summary">
        <div><dt>Record (W-D-L)</dt><dd>{recText(t)}</dd></div>
        <div><dt>Matches</dt><dd>{t.games.all} <span className="muted">{t.games.home} home, {t.games.away} away</span></dd></div>
      </dl>
      <dl className="rankgrid">
        {splits.map(([label, k]) => (
          <div key={k}><dt>{label}</dt><dd><Ranked value={t.avg[k]} rank={t.ranks[k]} total={total} digits={2} /></dd></div>
        ))}
      </dl>

      <h3 className="section-h">Schedule</h3>
      <div className="table-wrap">
        <table className="sched">
          <thead><tr><th>Date</th><th>Opponent</th><th>Result</th></tr></thead>
          <tbody>
            {schedule.map((g) => {
              const r = resultFor(name, g);
              const done = g.completed && g.homeScore !== null;
              return (
                <tr key={g.id} className={done ? '' : 'upcoming'}>
                  <td>{dateLabel(g.date)}</td>
                  <td className="opp">
                    <span className="muted">{g.neutral || r.isHome ? 'vs' : '@'}</span>{' '}
                    {teams[r.opp] ? <button type="button" className="linkish" onClick={() => onOpen(r.opp)}>{r.opp}</button> : r.opp}
                  </td>
                  <td>{done ? <span className={r.r === 'W' ? 'win' : r.r === 'L' ? 'loss' : 'muted'}>{r.r} {r.gf}-{r.ga}</span> : <span className="muted">{kickoff(g, false)}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="section-h">Player props</h3>
      <SoccerTeamProps players={players[name]} th={th} />
    </section>
  );
}

// ---------- Top props for the day ----------

function TopProps({ games, teams, players, th, onOpen, comp, startedCount, lineups }) {
  const pools = useMemo(() => {
    const out = { goals: [], shots: [], sot: [], ga: [], cards: [] };
    for (const g of games) {
      const lu = lineups?.games?.[g.id];
      for (const [team, opp, isHome] of [[g.away, g.home, false], [g.home, g.away, true]]) {
        const who = { team, opp, at: g.neutral || isHome ? 'vs' : '@', when: g.startedTag || kickoff(g, false), started: Boolean(g.startedTag) };
        const side = lu?.teams?.[team];
        for (const p of soccerProps(players[team])) {
          const badge = lineupBadge(side, p);
          for (const k of ['goals', 'shots', 'sot', 'ga']) out[k].push({ ...who, badge, name: p.name, n: p.n, avg: p[k].avg, rungs: p[k].rungs });
        }
        for (const p of cardProps(players[team])) {
          out.cards.push({
            ...who, badge: lineupBadge(side, p), name: p.name, n: p.n, avg: p.avg, rungs: p.rungs, rungLabel: () => 'Booked',
            extra: `${p.yellows} yellow${p.reds ? `, ${p.reds} red` : ''}`,
          });
        }
      }
    }
    return out;
  }, [games, players, lineups]);

  // Players confirmed out of the XI (bench or not in the squad) drop below everyone else.
  const sorted = useMemo(() => {
    const byBench = (list) => list.filter((r) => r.n >= MIN_PLAYER_GAMES).map((r) => ({ ...r, s: benchScore(r, th) }))
      .sort((a, b) => Number(Boolean(a.badge?.dim)) - Number(Boolean(b.badge?.dim))
        || b.s.cleared - a.s.cleared || b.s.total - a.s.total || b.avg - a.avg);
    return Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, byBench(v)]));
  }, [pools, th]);

  if (!games.length) {
    return (
      <p className="notice">
        No upcoming matches to show with these filters.
        {startedCount ? ' Turn on “Include started games” to see players from matches already under way.' : ''}
      </p>
    );
  }
  return (
    <>
      <p className="muted tp-note">
        Top 6 players per team by shots (goals count double), ranked by how many of their benchmarks they clear at your
        highlight % or better (green), then by overall hit rate. Cards lists each team’s 3 most-booked players.
        {comp} matches only; players need {MIN_PLAYER_GAMES}+ appearances.
      </p>
      <LineupNote games={games} lineups={lineups} />
      <div className="tp-grid">
        <TopList title="Goals" list={sorted.goals} unit="goals/match" th={th} onOpen={onOpen} />
        <TopList title="Shots" list={sorted.shots} unit="shots/match" th={th} onOpen={onOpen} />
        <TopList title="Shots on target" list={sorted.sot} unit="on target/match" th={th} onOpen={onOpen} />
        <TopList title="Goals + assists" list={sorted.ga} unit="G+A/match" th={th} onOpen={onOpen} />
        <TopList title="Cards" list={sorted.cards} unit="cards/match" th={th} onOpen={onOpen} />
      </div>
    </>
  );
}

// How many of the shown matches have confirmed lineups (they're posted about an hour before kickoff).
function LineupNote({ games, lineups }) {
  const open = games.filter((g) => !g.completed);
  if (!open.length) return null;
  const done = open.filter((g) => lineups?.games?.[g.id]?.confirmed).length;
  const at = (lineups?.checkedAt || lineups?.updatedAt)
    ? new Date(lineups.checkedAt || lineups.updatedAt).toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <p className="muted lu-note">
      Confirmed lineups: {done} of {open.length} match{open.length === 1 ? '' : 'es'}.
      {done ? ' Starters are tagged; bench and left-out players drop to the bottom.' : ' Lineups usually come out about an hour before kickoff and are checked every 15 minutes.'}
      {at ? ` Last checked ${at} CT.` : ''}
    </p>
  );
}

// Re-checks lineups every 5 minutes while matches on the board kick off within the next 2 hours.
function useLiveLineups(compKey, initial, games) {
  const [lineups, setLineups] = useState(initial || null);
  useEffect(() => { setLineups(initial || null); }, [initial]);
  const soon = games.some((g) => !g.completed && g.start && Math.abs(Date.parse(g.start) - Date.now()) < 2 * 3600 * 1000);
  useEffect(() => {
    if (!compKey || !soon) return undefined;
    let alive = true;
    const load = () => fetch(`/api/lineups/${compKey}`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.games) setLineups(d); })
      .catch(() => {});
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, [compKey, soon]);
  return lineups;
}

// ---------- Page ----------

export default function Soccer({ data, title, slotMode = 'ucl', storageKey = 'ucledge' }) {
  const { teams, games, players, season, updatedAt } = data;
  const lineups = useLiveLineups(data.key, data.lineups, games);
  const comp = title || data.name || 'Champions League';
  const SLOTS = SLOT_SETS[slotMode] || SLOT_SETS.day;
  const dates = useMemo(() => [...new Set(games.map((g) => g.date))].sort(), [games]);
  // Start from the day the data was built (same on server and browser), then jump to the real today.
  const defaultDate = useMemo(() => {
    const built = dayFmt.format(new Date(updatedAt));
    return dates.find((d) => d >= built) ?? dates[dates.length - 1] ?? null;
  }, [dates, updatedAt]);

  const [date, setDate] = useState(defaultDate);
  const [view, setView] = useState('games');
  const [threshold, setThreshold] = useState(65);
  const [query, setQuery] = useState('');
  const [includeStarted, setIncludeStarted] = useState(false);
  const [teamView, setTeamView] = useState(null);
  const [now, setNow] = useState(null);
  const [today, setToday] = useState(null);
  const [hiddenSlots, setHiddenSlots] = useRememberedSet(`${storageKey}.hiddenSlots`);
  const savedScroll = useRef(0);

  useEffect(() => {
    const t = todayKey();
    setToday(t);
    setDate(dates.find((x) => x >= t) ?? dates[dates.length - 1] ?? null);
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [dates]);

  useEffect(() => {
    const read = () => {
      const m = window.location.hash.match(/^#team\/(.+)$/);
      const next = m ? decodeURIComponent(m[1]) : null;
      setTeamView(next);
      if (next) window.scrollTo(0, 0);
      else requestAnimationFrame(() => window.scrollTo(0, savedScroll.current));
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const openTeam = (name) => {
    if (!window.location.hash.startsWith('#team/')) savedScroll.current = window.scrollY;
    window.location.hash = `team/${encodeURIComponent(name)}`;
  };
  const closeTeam = () => { window.location.hash = ''; };

  const th = threshold / 100;
  const total = Object.keys(teams).length;
  const q = query.trim().toLowerCase();
  const teamMatches = useMemo(() => (q ? Object.keys(teams).filter((n) => n.toLowerCase().includes(q)).sort().slice(0, 8) : []), [q, teams]);
  const matchesQuery = (g) => !q || g.home.toLowerCase().includes(q) || g.away.toLowerCase().includes(q);
  const hasStarted = (g) => g.completed || (now !== null && Boolean(g.start) && Date.parse(g.start) <= now);

  const allDay = games.filter((g) => g.date === date);
  const dayIsDone = allDay.length > 0 && allDay.every((g) => g.completed);
  const dayGames = allDay.filter(matchesQuery);
  const openGames = dayIsDone ? dayGames : dayGames.filter((g) => !hasStarted(g));
  const startedGames = dayIsDone ? [] : dayGames.filter(hasStarted);
  const propGames = dayGames
    .filter((g) => dayIsDone || includeStarted || !hasStarted(g))
    .filter((g) => !hiddenSlots.has(slotOf(g, slotMode)))
    .map((g) => tagStarted(g, !dayIsDone && hasStarted(g)));
  const propStartedCount = dayIsDone ? 0 : allDay.filter(hasStarted).length;

  const card = (g) => <GameCard key={g.id} g={g} teams={teams} games={games} players={players} th={th} total={total} onOpen={openTeam} comp={comp} />;
  const updated = new Date(updatedAt).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <main className="wrap">
      <header className="top">
        <h1 className="title">{comp}</h1>
        <p className="sub">{season}–{String(season + 1).slice(2)} {comp}. Stats count {comp} matches only. Updated {updated} CT.</p>
      </header>

      <section className="controls" aria-label="Filters">
        {!teamView ? (
          <>
            <label>
              <span>Match day</span>
              <select value={date ?? ''} onChange={(e) => setDate(e.target.value)}>
                {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}{d === today ? ' (today)' : ''}</option>)}
              </select>
            </label>
            {view === 'props' ? <MultiSelect label="Kickoff" options={SLOTS} hidden={hiddenSlots} setHidden={setHiddenSlots} /> : null}
            {view === 'props' && propStartedCount ? <IncludeStarted checked={includeStarted} onChange={setIncludeStarted} /> : null}
          </>
        ) : null}
        <label>
          <span>Highlight at {threshold}%+</span>
          <input type="range" min="50" max="85" step="5" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
        </label>
        {!teamView ? (
          <label className="search">
            <span>Team</span>
            <input type="search" placeholder="Search a team" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        ) : null}
      </section>

      {teamView ? (
        <TeamView name={teamView} teams={teams} games={games} players={players} th={th} total={total} onOpen={openTeam} onClose={closeTeam} comp={comp} />
      ) : (
        <>
          {teamMatches.length ? (
            <div className="team-matches">
              <span className="muted">Open a team:</span>
              {teamMatches.map((n) => <button type="button" key={n} className="pill" onClick={() => openTeam(n)}>{n}</button>)}
            </div>
          ) : null}

          <div className="viewtabs" role="tablist" aria-label="View">
            <button type="button" role="tab" aria-selected={view === 'games'} className={view === 'games' ? 'on' : ''} onClick={() => setView('games')}>Matches</button>
            <button type="button" role="tab" aria-selected={view === 'props'} className={view === 'props' ? 'on' : ''} onClick={() => setView('props')}>Top props for the day</button>
          </div>

          {dates.length === 0 ? (
            <p className="notice">No {comp} matches posted yet.</p>
          ) : view === 'props' ? (
            <TopProps games={propGames} teams={teams} players={players} th={th} onOpen={openTeam} comp={comp} startedCount={propStartedCount} lineups={lineups} />
          ) : dayGames.length === 0 ? (
            <p className="notice">No matches for that team on this day.</p>
          ) : (
            <>
              {openGames.length ? <div className="games">{openGames.map(card)}</div> : <p className="notice">Every match shown for {dateLabel(date)} has kicked off. They’re below under Started or finished.</p>}
              <StartedSection items={startedGames} card={card} forceOpen={Boolean(q)} noun="match" nouns="matches" />
            </>
          )}
        </>
      )}

      <footer className="foot">
        Data from ESPN’s public scoreboard and match reports, including confirmed lineups (unofficial; it can change without notice).
        Rankings are among this season’s {comp} teams. A player’s matches are the ones he started or came on in.
      </footer>
    </main>
  );
}
