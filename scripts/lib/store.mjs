// Where the data lives. Each piece (a site file like "ucl.json", or a running state file like
// "ucl/state-2026.json") is one JSON document under its file name.
//
// - Neon (Postgres) when DATABASE_URL is set: the live site and the 15-minute updater use this.
//   The first time a document is missing, it's copied once from the last snapshot committed to
//   GitHub (data/ in this repo), so nothing has to be pulled again from scratch.
// - Files otherwise (`npm run data` on your own computer): data/local/, falling back to data/.

import fs from 'node:fs/promises';
import path from 'node:path';

const SEED_BASE = process.env.DATA_SEED_URL || 'https://raw.githubusercontent.com/codyjensen6387/cfb-edge/main/data';

export function fileStore(root = process.cwd()) {
  const out = path.join(root, 'data', 'local');
  const repo = path.join(root, 'data');
  const read = async (file) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; } };
  return {
    kind: 'files',
    async get(key) { return (await read(path.join(out, key))) ?? (await read(path.join(repo, key))); },
    async put(key, value) {
      const file = path.join(out, key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(value));
    },
  };
}

let ready = null;
export function neonStore(url = process.env.DATABASE_URL) {
  let sql = null;
  const db = async () => {
    if (!sql) {
      const { neon } = await import('@neondatabase/serverless');
      // Next.js caches fetch() calls by default, and Neon's driver queries over fetch, so without
      // this a route can keep getting the first answer it ever got (stale data, empty job status).
      sql = neon(url, { fetchOptions: { cache: 'no-store' } });
    }
    ready ||= sql.query(`CREATE TABLE IF NOT EXISTS docs (
      key TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`).catch((e) => { ready = null; throw e; });
    await ready;
    return sql;
  };
  const put = async (key, value) => {
    const s = await db();
    await s.query(
      'INSERT INTO docs (key, body, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET body = EXCLUDED.body, updated_at = now()',
      [key, typeof value === 'string' ? value : JSON.stringify(value)],
    );
  };
  // Raw text, for serving to the browser without parsing and re-encoding a large file.
  const getText = async (key, { seed = true } = {}) => {
    const s = await db();
    const rows = await s.query('SELECT body FROM docs WHERE key = $1', [key]);
    if (rows.length) return rows[0].body;
    if (!seed) return null;
    try {
      const res = await fetch(`${SEED_BASE}/${key}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const text = await res.text();
      JSON.parse(text); // only keep it if it's real JSON
      await put(key, text);
      return text;
    } catch { return null; }
  };
  return {
    kind: 'neon',
    getText,
    async get(key, opts) { const t = await getText(key, opts); return t ? JSON.parse(t) : null; },
    put,
  };
}

export function defaultStore() {
  return process.env.DATABASE_URL ? neonStore() : fileStore();
}
