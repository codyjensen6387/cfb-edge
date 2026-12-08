// Shared helpers for the data jobs.
import fs from 'node:fs/promises';
import path from 'node:path';

// Reads .env.local when running on your own computer (Vercel provides the settings itself).
export async function loadEnvLocal(root = process.cwd()) {
  try {
    const text = await fs.readFile(path.join(root, '.env.local'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no .env.local */ }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs one job from the command line: `node scripts/fetch-xxx.mjs`.
export async function cli(job, ...args) {
  await loadEnvLocal();
  const { defaultStore } = await import('../lib/store.mjs');
  const store = defaultStore();
  console.log(`Saving to ${store.kind === 'neon' ? 'Neon (DATABASE_URL)' : 'data/local/'}`);
  try {
    await job({ store, log: console.log }, ...args);
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}
