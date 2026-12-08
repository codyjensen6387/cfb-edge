// Copies the newest copy of each data file (data/ from the GitHub Action, or data/local/ from
// `npm run data`) into public/data/, so each tab downloads only the file it needs.
// Runs automatically before `npm run build` and `npm run dev`.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FILES = ['season', 'cbb', 'ucl', 'epl', 'unl', 'cnl', 'afcon'];
// The site's built-in snapshot, used only when the database isn't reachable.
const outDir = path.join(ROOT, 'public', 'data');
fs.mkdirSync(outDir, { recursive: true });

const copied = [];
for (const name of FILES) {
  let best = null, bestText = null;
  for (const dir of ['data', path.join('data', 'local')]) {
    try {
      const text = fs.readFileSync(path.join(ROOT, dir, `${name}.json`), 'utf8');
      const d = JSON.parse(text);
      if (!best || String(d.updatedAt) > String(best.updatedAt)) { best = d; bestText = text; }
    } catch { /* not there yet */ }
  }
  const target = path.join(outDir, `${name}.json`);
  if (bestText) { fs.writeFileSync(target, bestText); copied.push(`${name} (${Math.round(bestText.length / 1024)} KB)`); }
  else fs.rmSync(target, { force: true });
}
console.log(`Data for the site: ${copied.length ? copied.join(', ') : 'none yet'}`);
