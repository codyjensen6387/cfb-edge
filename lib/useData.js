import { useEffect, useState } from 'react';

// Loads one tab's data file (public/data/<name>.json) the first time that tab opens,
// and keeps it for the rest of the visit so switching tabs back is instant.
const cache = new Map();

export function useData(name) {
  const [state, setState] = useState(() =>
    cache.has(name) ? { data: cache.get(name), status: cache.get(name) ? 'ready' : 'missing' } : { data: null, status: 'loading' }
  );
  useEffect(() => {
    if (!name) return undefined;
    if (cache.has(name)) {
      const d = cache.get(name);
      setState({ data: d, status: d ? 'ready' : 'missing' });
      return undefined;
    }
    let alive = true;
    setState({ data: null, status: 'loading' });
    fetch(`/data/${name}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        cache.set(name, d);
        if (alive) setState({ data: d, status: d ? 'ready' : 'missing' });
      })
      .catch(() => { if (alive) setState({ data: null, status: 'error' }); });
    return () => { alive = false; };
  }, [name]);
  return state;
}
