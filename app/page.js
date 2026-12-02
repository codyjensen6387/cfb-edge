import App from './App';

export const dynamic = 'force-static';

// Each tab loads its own data file from /data/<name>.json (see scripts/copy-data.mjs),
// so the page itself stays small no matter how much data a sport has.
export default function Page() {
  return <App />;
}
