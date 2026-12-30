import { config } from './config.js';
import { pool, one } from './db.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';
import { audit, hashPassword, uid } from './core.js';

if (!config.db) { console.error('Nedostaju podaci za bazu: DB_NAME, DB_USER i DB_PASSWORD (ili DATABASE_URL).'); process.exit(1); }
if (config.prod && !config.url.startsWith('https://')) { console.error('APP_URL u produkciji mora da počinje sa https://'); process.exit(1); }

try {
  const m = await migrate();
  if (m.length) console.log('Primenjene migracije:', m.join(', '));
  const { ADMIN_EMAIL: e, ADMIN_PASSWORD: p } = process.env;
  if (e && p && !await one(pool, `SELECT 1 AS x FROM users WHERE role = 'SUPER_ADMIN'`)) {
    const id = uid();
    await pool.query(`INSERT INTO users (id, role, name, email, password_hash, status, email_verified_at) VALUES ($1,'SUPER_ADMIN','Super admin',$2,$3,'ACTIVE',now())`, [id, e.trim().toLowerCase(), await hashPassword(p)]);
    await audit(pool, null, 'admin.created', 'user', id);
    console.log('Napravljen je nalog super admina. Obriši ADMIN_PASSWORD iz podešavanja.');
  }
} catch (e) { console.error('Pokretanje nije uspelo:', (e as Error).message); process.exit(1); }

// cPanel (Passenger) prosleđuje putanju umesto broja porta.
createApp().listen(/^\d+$/.test(config.port) ? Number(config.port) : config.port, () => console.log('Barelo radi.'));
