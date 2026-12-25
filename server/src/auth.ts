import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, one, tx, rows, type Db } from './db.js';
import { AppError, audit, auth, bad, checkPassword, companyState, endSession, hashPassword, parse, sha, startSession, venueIds, type User } from './core.js';
import { mailOn } from './mail.js';
import { email, mailLink, makeLink, type Kind } from './links.js';
import { announceLayout } from './company.js';

const readToken = (db: Db, token: string, kind: Kind, lock = false) => one<{ id: string; user_id: string; name: string; email: string; status: string; company_id: string; role: string }>(db,
  `SELECT t.id, t.user_id, u.name, u.email, u.status, u.company_id, u.role FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.kind = $2 AND t.used_at IS NULL AND t.expires_at > now() AND u.status <> 'DEACTIVATED'${lock ? ' FOR UPDATE OF t' : ''}`, [sha(token), kind]);
const gone = () => new AppError(410, 'LINK_EXPIRED', 'Ovaj link više ne važi.');
async function activate(db: Db, t: { user_id: string; company_id: string; role: string }) {
  await db.query(`UPDATE users SET status = 'ACTIVE', email_verified_at = CASE WHEN $2 THEN now() ELSE email_verified_at END WHERE id = $1`, [t.user_id, mailOn]);
  if (t.role === 'OWNER') await db.query('UPDATE companies SET activated_at = COALESCE(activated_at, now()) WHERE id = $1', [t.company_id]);
}

const password = z.string({ error: 'Unesi lozinku.' }).min(1, 'Unesi lozinku.').max(200, 'Lozinka je predugačka.');

export const authRouter = Router();
const limit = (n: number) => rateLimit({ windowMs: 15 * 60e3, limit: n, standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_LIMIT, handler: (_q, _s, next) => next(new AppError(429, 'TOO_MANY', 'Previše pokušaja. Probaj ponovo za 15 minuta.')) });
const strict = limit(20);

authRouter.post('/login', strict, async (req, res) => {
  const b = parse(z.object({ email, password }), req.body);
  const u = await one(pool, 'SELECT * FROM users WHERE lower(email) = $1', [b.email]);
  if (!await checkPassword(b.password, u?.password_hash ?? null) || u!.status !== 'ACTIVE') {
    await audit(pool, u ?? null, 'auth.login_failed');
    throw new AppError(401, 'BAD_LOGIN', u?.status === 'INVITED' && u.password_hash ? 'Prvo potvrdi email.' : 'Email ili lozinka nisu tačni.');
  }
  await startSession(res, u.id);
  await audit(pool, u as User, 'auth.login');
  res.json({ ok: true });
});
authRouter.post('/logout', auth, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE id = $1', [req.user.session]);
  await audit(pool, req.user, 'auth.logout');
  endSession(res);
  res.json({ ok: true });
});
authRouter.get('/me', auth, async (req, res) => {
  const { id, name, email, role, company_id } = req.user;
  if (role === 'SUPER_ADMIN') return void res.json({ id, name, email, role, mailOn });
  if (role === 'OWNER') await announceLayout(company_id);
  const s = await companyState(pool, company_id), ids = await venueIds(pool, req.user);
  const venues = await rows(pool, 'SELECT id, name FROM venues WHERE company_id = $1 AND id = ANY($2::uuid[]) ORDER BY created_at', [company_id, ids]);
  const unread = await one(pool, 'SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [id]);
  res.json({ id, name, email, role, mailOn, venues, unread: unread!.n, layout: s.layout, company: { id: company_id, name: s.company.name, onboarded: s.company.onboarded, ...(role === 'OWNER' ? { plan: s.company.plan, completed: s.company.completed, freeCounts: s.settings.trial.freeCounts } : {}), trialUsed: s.trialUsed } });
});
authRouter.post('/password', auth, strict, async (req, res) => {
  const b = parse(z.object({ current: password, password }), req.body);
  const u = await one(pool, 'SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!await checkPassword(b.current, u!.password_hash)) throw bad('Trenutna lozinka nije tačna.', 'current');
  await tx(async c => {
    await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await hashPassword(b.password)]);
    await c.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.user.session]);
    await audit(c, req.user, 'auth.password_changed');
  });
  res.json({ ok: true });
});
authRouter.post('/forgot', strict, async (req, res) => {
  const b = parse(z.object({ email }), req.body);
  if (mailOn) {
    const u = await one(pool, `SELECT id, email FROM users WHERE lower(email) = $1 AND status = 'ACTIVE'`, [b.email]);
    // Bez čekanja, da vreme odgovora ne otkrije da li nalog postoji.
    if (u) void makeLink(pool, u.id, 'RESET').then(l => mailLink(u.email, 'RESET', l)).catch(() => { });
  }
  res.json({ mailOn });
});
authRouter.get('/link/:kind/:token', limit(60), async (req, res) => {
  const kind = parse(z.enum(['INVITE', 'RESET']), req.params.kind), t = await readToken(pool, String(req.params.token), kind);
  if (!t) throw gone();
  const c = t.company_id && await one(pool, 'SELECT name FROM companies WHERE id = $1', [t.company_id]);
  res.json({ name: t.name, email: t.email, company: c?.name });
});
authRouter.post('/invite/:token', strict, async (req, res) => {
  const b = parse(z.object({ password }), req.body), h = await hashPassword(b.password);
  const r = await tx(async c => {
    const t = await readToken(c, String(req.params.token), 'INVITE', true);
    if (!t) throw gone();
    await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [t.user_id, h]);
    await audit(c, { id: t.user_id, company_id: t.company_id }, 'auth.invite_accepted');
    // Poziv se troši tek kad je nalog aktivan, pa izgubljen email za potvrdu ne zaključava korisnika.
    if (mailOn) return { email: t.email, link: await makeLink(c, t.user_id, 'VERIFY') };
    await c.query('UPDATE tokens SET used_at = now() WHERE id = $1', [t.id]);
    await activate(c, t);
    return { email: t.email, link: null };
  });
  if (r.link && !await mailLink(r.email, 'VERIFY', r.link)) throw new AppError(502, 'MAIL_FAILED', 'Email za potvrdu nije poslat. Pokušaj ponovo.');
  res.json({ verify: !!r.link, email: r.email });
});
authRouter.post('/verify/:token', strict, async (req, res) => {
  await tx(async c => {
    const t = await readToken(c, String(req.params.token), 'VERIFY', true);
    if (!t) throw gone();
    await c.query('UPDATE tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [t.user_id]);
    await activate(c, t);
    await audit(c, { id: t.user_id, company_id: t.company_id }, 'auth.email_verified');
  });
  res.json({ ok: true });
});
authRouter.post('/reset/:token', strict, async (req, res) => {
  const b = parse(z.object({ password }), req.body), h = await hashPassword(b.password);
  await tx(async c => {
    const t = await readToken(c, String(req.params.token), 'RESET', true);
    if (!t) throw gone();
    await c.query('UPDATE tokens SET used_at = now() WHERE id = $1', [t.id]);
    await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [t.user_id, h]);
    await c.query('DELETE FROM sessions WHERE user_id = $1', [t.user_id]);
    await audit(c, { id: t.user_id, company_id: t.company_id }, 'auth.password_reset');
  });
  res.json({ ok: true });
});
