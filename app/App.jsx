'use client';

import { useEffect, useState } from 'react';
import Board from './Board';
import Hoops from './Hoops';
import Soccer from './Soccer';
import Nations from './Nations';
import Lines from './Lines';
import { useData } from '@/lib/useData';
import { Loading, NoData, LoadError } from './States';

const SPORT_KEY = 'edge.sport';
const TABS = [
  { key: 'cfb', label: 'Football' },
  { key: 'cbb', label: 'Basketball' },
  { key: 'ucl', label: 'UCL' },
  { key: 'epl', label: 'EPL' },
  { key: 'nations', label: 'Nations League' },
  { key: 'lines', label: 'Line Movement' },
];

// Shows a tab once its data file has loaded.
function DataGate({ file, label, children }) {
  const { data, status } = useData(file);
  if (status === 'loading') return <Loading label={label} />;
  if (status === 'error') return <LoadError label={label} />;
  if (!data) return <NoData label={label} />;
  return children(data);
}

export default function App() {
  const [sport, setSport] = useState('cfb');
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SPORT_KEY);
      if (TABS.some((t) => t.key === saved)) setSport(saved);
    } catch { /* default to football */ }
  }, []);
  const choose = (s) => {
    setSport(s);
    try { localStorage.setItem(SPORT_KEY, s); } catch { /* ignore */ }
    if (window.location.hash) window.location.hash = '';
    window.scrollTo(0, 0);
  };

  return (
    <>
      <nav className="sportbar" aria-label="Sport">
        <p className="brand">Cody’s Sports Trends</p>
        <div className="sportwrap viewtabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={sport === t.key} className={sport === t.key ? 'on' : ''} onClick={() => choose(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      {sport === 'cfb' ? <DataGate file="season" label="College Football">{(d) => <Board data={d} />}</DataGate> : null}
      {sport === 'cbb' ? <DataGate file="cbb" label="College Basketball">{(d) => <Hoops data={d} />}</DataGate> : null}
      {sport === 'ucl' ? <DataGate file="ucl" label="Champions League">{(d) => <Soccer data={d} title="Champions League" />}</DataGate> : null}
      {sport === 'epl' ? (
        <DataGate file="epl" label="Premier League">
          {(d) => <Soccer data={d} title="Premier League" slotMode="epl" storageKey="epledge" />}
        </DataGate>
      ) : null}
      {sport === 'nations' ? <Nations /> : null}
      {sport === 'lines' ? <Lines /> : null}
    </>
  );
}
