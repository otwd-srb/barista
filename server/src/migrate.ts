import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tx, rows, pool } from './db.js';

const dir = ['../migrations/', '../../server/migrations/'].map(p => fileURLToPath(new URL(p, import.meta.url))).find(existsSync)!;

export async function migrate() {
  return tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await rows(c, 'SELECT name FROM migrations')).map(r => r.name)), ran: string[] = [];
    for (const f of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query(await readFile(dir + f, 'utf8'));
      await c.query('INSERT INTO migrations (name) VALUES ($1)', [f]);
      ran.push(f);
    }
    return ran;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  migrate().then(r => { console.log(r.length ? 'Primenjene migracije: ' + r.join(', ') : 'Baza je već ažurna.'); return pool.end(); })
    .catch(e => { console.error('Migracija nije uspela:', e.message); process.exit(1); });
}
