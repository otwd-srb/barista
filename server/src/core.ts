import { randomUUID, randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { z } from 'zod';
import { pool, one, rows, type Db } from './db.js';
import { config } from './config.js';

export type Role = 'SUPER_ADMIN' | 'OWNER' | 'MANAGER' | 'WAITER';
export interface User { id: string; company_id: string; role: Role; name: string; email: string; session: string }
declare global { namespace Express { interface Request { user: User } } }

export const uid = randomUUID;
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');

/** Greška koju korisnik sme da vidi. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const notFound = () => new AppError(404, 'NOT_FOUND', 'Podatak nije pronađen.');
export const forbidden = () => new AppError(403, 'FORBIDDEN', 'Nemaš dozvolu za ovu radnju.');
export const bad = (m: string, field?: string) => new AppError(422, 'VALIDATION', m, field ? { [field]: m } : undefined);

const derive = (p: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(p, salt, 64, (e, k) => e ? no(e) : ok(k)));
export async function hashPassword(p: string) { const s = randomBytes(16); return s.toString('hex') + ':' + (await derive(p, s)).toString('hex'); }
export async function checkPassword(p: string, h: string | null) {
  const [s, k] = (h || '00'.repeat(16) + ':' + '00'.repeat(64)).split(':');
  return timingSafeEqual(await derive(p, Buffer.from(s, 'hex')), Buffer.from(k, 'hex')) && !!h;
}

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const d: Record<string, string> = {};
  for (const i of r.error.issues) d[i.path.join('.')] ??= i.message;
  throw new AppError(422, 'VALIDATION', Object.values(d)[0] || 'Podaci nisu ispravni.', d);
}

export const audit = (db: Db, u: Pick<User, 'id' | 'company_id'> | null, action: string, entity?: string, id?: string, data?: unknown) =>
  db.query('INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, data) VALUES ($1,$2,$3,$4,$5,$6)', [u?.company_id ?? null, u?.id ?? null, action, entity ?? null, id ?? null, data ? JSON.stringify(data) : null]);
export const track = (db: Db, u: User, type: string, value = 1) => db.query('INSERT INTO product_events (company_id, user_id, type, value) VALUES ($1,$2,$3,$4)', [u.company_id, u.id, type, value]);
export const logError = (source: string, message: string) => pool.query('INSERT INTO error_log (source, message) VALUES ($1,$2)', [source, message.slice(0, 500)]).catch(() => { });

const COOKIE = 'popis_sesija', YEAR = 365 * 864e5;
const cookieOpts = { httpOnly: true, secure: config.url.startsWith('https'), sameSite: 'lax' as const, path: '/' };
const cookie = (req: Request) => (req.headers.cookie || '').split(/; */).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);

export async function startSession(res: Response, userId: string) {
  const t = secret();
  await pool.query('INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)', [uid(), userId, sha(t), new Date(Date.now() + YEAR)]);
  res.cookie(COOKIE, t, { ...cookieOpts, maxAge: YEAR });
}
export const endSession = (res: Response) => res.clearCookie(COOKIE, cookieOpts);

/** Sesija traje godinu dana od poslednje upotrebe, pa korisnik ostaje prijavljen. */
export const auth: RequestHandler = async (req, res, next) => {
  const t = cookie(req);
  const u = t && await one<User & { last_used_at: Date }>(pool, `SELECT u.id, u.company_id, u.role, u.name, u.email, s.id AS session, s.last_used_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'ACTIVE'`, [sha(t)]);
  if (!u) throw new AppError(401, 'UNAUTHENTICATED', 'Prijavi se ponovo.');
  if (Date.now() - +u.last_used_at > 864e5) {
    await pool.query('UPDATE sessions SET last_used_at = now(), expires_at = $2 WHERE id = $1', [u.session, new Date(Date.now() + YEAR)]);
    res.cookie(COOKIE, t, { ...cookieOpts, maxAge: YEAR });
  }
  req.user = u;
  next();
};

/** Zahtev koji menja podatke mora da nosi zaglavlje koje tuđi sajt ne može da pošalje. */
export const csrf = (req: Request, _res: Response, next: NextFunction) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-popis'] !== '1') throw new AppError(403, 'CSRF', 'Zahtev nije dozvoljen.');
  next();
};
export const allow = (...r: Role[]): RequestHandler => async (req, _res, next) => {
  if (!r.includes(req.user.role)) { await audit(pool, req.user, 'authz.denied', req.method, req.path); throw forbidden(); }
  next();
};

export const venueIds = async (db: Db, u: User): Promise<string[]> =>
  (await rows(db, u.role === 'OWNER' ? 'SELECT id FROM venues WHERE company_id = $1' : 'SELECT venue_id AS id FROM user_venues WHERE company_id = $1 AND user_id = $2', u.role === 'OWNER' ? [u.company_id] : [u.company_id, u.id])).map(r => r.id);
export async function needVenue(db: Db, u: User, id: string) { if (!(await venueIds(db, u)).includes(id)) throw notFound(); }

export interface Settings { trial: { freeCounts: number }; layout: { mode: 'ANY' | 'COUNTS' | 'MONTHS' | 'OFF'; counts: number; months: number } }
export const settings = async (db: Db) => Object.fromEntries((await rows(db, 'SELECT key, value FROM settings')).map(r => [r.key, r.value])) as unknown as Settings;

/** Stanje firme: broj uspešnih popisa i da li je otključan raspored artikala. */
export async function companyState(db: Db, id: string) {
  const s = await settings(db);
  const c = await one(db, `SELECT c.*, (SELECT count(*) FROM counts WHERE company_id = c.id AND completed_at IS NOT NULL) AS completed,
    (c.activated_at IS NOT NULL AND c.activated_at + make_interval(months => $2) <= now()) AS aged FROM companies c WHERE c.id = $1`, [id, s.layout.months]);
  if (!c) throw notFound();
  const byCounts = c.completed >= s.layout.counts && ['ANY', 'COUNTS'].includes(s.layout.mode), byMonths = c.aged && ['ANY', 'MONTHS'].includes(s.layout.mode);
  return { company: c, settings: s, layout: c.plan === 'PAID' && (byCounts || byMonths), reason: byCounts ? 'COUNTS' : 'MONTHS', trialUsed: c.plan === 'TRIAL' && c.completed >= s.trial.freeCounts };
}
