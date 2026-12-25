import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(20, Number); // bigint i count(*)
export const pool = new pg.Pool({ connectionString: config.db, max: 8 });
pool.on('error', e => console.error('Baza:', e.message));

export type Db = Pick<pg.PoolClient, 'query'>;
export const rows = async <T = any>(db: Db, sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as T[];
export const one = async <T = any>(db: Db, sql: string, p: unknown[] = []) => (await rows<T>(db, sql, p))[0] as T | undefined;

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => { });
    throw e;
  } finally { c.release(); }
}
