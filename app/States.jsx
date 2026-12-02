// Placeholder screens while a tab's data loads, or when it isn't there.

export function Loading({ label }) {
  return <main className="wrap"><p className="muted loading">Loading {label}…</p></main>;
}

export function NoData({ label }) {
  return (
    <main className="wrap">
      <h1 className="title">{label}</h1>
      <p className="notice">
        No {label} data yet. On GitHub, open the Actions tab, choose Update data, and tap Run workflow.
        The site rebuilds with data a couple of minutes after it finishes.
      </p>
    </main>
  );
}

export function LoadError({ label }) {
  return (
    <main className="wrap">
      <h1 className="title">{label}</h1>
      <p className="notice">Couldn’t load the {label} data. Check your connection and reload the page.</p>
    </main>
  );
}
