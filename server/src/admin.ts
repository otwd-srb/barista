import { Router } from 'express';
import { z } from 'zod';
import { pool, one, rows, tx } from './db.js';
import { AppError, allow, audit, companyState, notFound, parse, settings, uid } from './core.js';
import { email, makeLink, mailLink } from './links.js';
import { mailOn } from './mail.js';
import { announceLayout, setupCompany } from './company.js';

export const adminRouter = Router();
const r = adminRouter;
r.use('/admin', allow('SUPER_ADMIN'));
const id = z.uuid(), pid = (v: unknown) => { const p = id.safeParse(v); if (!p.success) throw notFound(); return p.data; };
const name = (m: string) => z.string({ error: m }).trim().min(1, m).max(120);

const COMPANY = `SELECT c.id, c.name, c.plan, c.pib, c.reg_no AS "regNo", c.address, c.email, c.phone, c.activated_at AS "activatedAt", c.created_at AS "createdAt",
  (SELECT count(*) FROM counts x WHERE x.company_id = c.id AND x.completed_at IS NOT NULL) AS completed, (SELECT count(*) FROM venues v WHERE v.company_id = c.id) AS venues, (SELECT count(*) FROM users u WHERE u.company_id = c.id) AS users FROM companies c`;
r.get('/admin/overview', async (_q, res) => {
  res.json({ ...await one(pool, `SELECT (SELECT count(*) FROM companies) AS companies, (SELECT count(*) FROM users WHERE role <> 'SUPER_ADMIN') AS users, (SELECT count(*) FROM counts WHERE completed_at IS NOT NULL) AS completed, (SELECT count(*) FROM feedback) AS feedback`), errors: (await one(pool, `SELECT count(*) AS n FROM error_log WHERE created_at > now() - interval '7 days'`))!.n });
});
r.get('/admin/companies', async (_q, res) => { res.json(await rows(pool, COMPANY + ' ORDER BY c.created_at DESC')); });
r.post('/admin/companies', async (req, res) => {
  const b = parse(z.object({ name: name('Unesi naziv firme.'), ownerName: name('Unesi ime vlasnika.'), email }), req.body), c = uid(), u = uid();
  await tx(async d => {
    await d.query('INSERT INTO companies (id, name, email) VALUES ($1,$2,$3)', [c, b.name, b.email]);
    await setupCompany(d, c);
    await d.query(`INSERT INTO users (id, company_id, role, name, email) VALUES ($1,$2,'OWNER',$3,$4)`, [u, c, b.ownerName, b.email]);
    await audit(d, { id: req.user.id, company_id: c }, 'company.created', 'company', c);
  }).catch(e => { if (e.code === '23505') throw new AppError(409, 'DUPLICATE', 'Ovaj email već ima nalog.', { email: 'Ovaj email već ima nalog.' }); throw e; });
  const link = await makeLink(pool, u, 'INVITE');
  res.status(201).json({ id: c, link, sent: await mailLink(b.email, 'INVITE', link) });
});
r.get('/admin/companies/:id', async (req, res) => {
  const c = pid(req.params.id), x = await one(pool, COMPANY + ' WHERE c.id = $1', [c]);
  if (!x) throw notFound();
  res.json({ ...x, layout: (await companyState(pool, c)).layout, people: await rows(pool, 'SELECT id, name, email, role, status FROM users WHERE company_id = $1 ORDER BY created_at', [c]), counts: await rows(pool, 'SELECT id, name, venue_name AS "venueName", status FROM counts WHERE company_id = $1 ORDER BY created_at DESC LIMIT 100', [c]) });
});
r.put('/admin/companies/:id/plan', async (req, res) => {
  const b = parse(z.object({ plan: z.enum(['TRIAL', 'PAID']) }), req.body), c = pid(req.params.id);
  if (!(await pool.query('UPDATE companies SET plan = $2 WHERE id = $1', [c, b.plan])).rowCount) throw notFound();
  await audit(pool, { id: req.user.id, company_id: c }, 'company.plan_changed', 'company', c, b);
  await announceLayout(c);
  res.json({ ok: true });
});
async function person(uidv: string) { const u = await one(pool, `SELECT * FROM users WHERE id = $1 AND role <> 'SUPER_ADMIN'`, [uidv]); if (!u) throw notFound(); return u; }
r.post('/admin/users/:id/link', async (req, res) => {
  const u = await person(pid(req.params.id));
  if (u.status === 'DEACTIVATED') throw new AppError(409, 'NOT_ACTIVE', 'Nalog je deaktiviran.');
  const kind = u.status === 'INVITED' ? 'INVITE' : 'RESET', link = await makeLink(pool, u.id, kind);
  await audit(pool, { id: req.user.id, company_id: u.company_id }, 'user.link_created', 'user', u.id, { kind });
  const sent = await mailLink(u.email, kind, link);
  // Kada email radi, link za lozinku ide samo korisniku.
  res.json({ sent, link: kind === 'INVITE' || !mailOn ? link : null });
});
r.put('/admin/users/:id/active', async (req, res) => {
  const b = parse(z.object({ active: z.boolean() }), req.body), u = await person(pid(req.params.id));
  await tx(async c => {
    await c.query(`UPDATE users SET status = CASE WHEN $2 THEN CASE WHEN password_hash IS NULL THEN 'INVITED' ELSE 'ACTIVE' END ELSE 'DEACTIVATED' END WHERE id = $1`, [u.id, b.active]);
    if (!b.active) await c.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    await audit(c, { id: req.user.id, company_id: u.company_id }, b.active ? 'user.activated' : 'user.deactivated', 'user', u.id);
  });
  res.json({ ok: true });
});
r.get('/admin/settings', async (_q, res) => { res.json(await settings(pool)); });
r.put('/admin/settings', async (req, res) => {
  const n = z.number({ error: 'Unesi ceo broj veći od nule.' }).int('Unesi ceo broj veći od nule.').min(1, 'Unesi ceo broj veći od nule.').max(9999), b = parse(z.object({ freeCounts: n, mode: z.enum(['ANY', 'COUNTS', 'MONTHS', 'OFF']), counts: n, months: n }), req.body);
  await tx(async c => {
    await c.query(`UPDATE settings SET value = $1 WHERE key = 'trial'`, [JSON.stringify({ freeCounts: b.freeCounts })]);
    await c.query(`UPDATE settings SET value = $1 WHERE key = 'layout'`, [JSON.stringify({ mode: b.mode, counts: b.counts, months: b.months })]);
    await audit(c, { id: req.user.id, company_id: null as any }, 'settings.changed', 'settings', undefined, b);
  });
  res.json({ ok: true });
});
r.get('/admin/analytics', async (_q, res) => {
  const ev = await rows(pool, `SELECT type, count(*) AS n, sum(value) AS total FROM product_events WHERE created_at > now() - interval '30 days' GROUP BY type`), n = (t: string) => ev.find(e => e.type === t)?.n ?? 0;
  const d = (await one(pool, `SELECT count(*) FILTER (WHERE value <= 15) AS a, count(*) FILTER (WHERE value > 15 AND value <= 30) AS b, count(*) FILTER (WHERE value > 30) AS c FROM product_events WHERE type = 'count_completed' AND created_at > now() - interval '30 days'`))!;
  res.json({ find: [['Skeniranje', n('find_scan')], ['Pretraga', n('find_search')], ['Glas', n('find_voice')], ['Iz liste', n('find_list')]], duration: [['Do 15 min', d.a], ['16 do 30 min', d.b], ['Preko 30 min', d.c]],
    weeks: (await rows(pool, `SELECT 4 - w AS week, (SELECT count(*) FROM counts WHERE completed_at > now() - make_interval(days => (w + 1) * 7) AND completed_at <= now() - make_interval(days => w * 7)) AS n FROM generate_series(0, 3) w ORDER BY 1`)).map(x => [`${x.week}. nedelja`, x.n]), sync: [['Uspešno', n('sync_ok')], ['Neuspešno', n('sync_failed')]] });
});
r.get('/admin/feedback', async (_q, res) => { res.json(await rows(pool, 'SELECT f.id, f.role, f.text, f.created_at AS "createdAt", c.name AS company FROM feedback f JOIN companies c ON c.id = f.company_id ORDER BY f.created_at DESC LIMIT 200')); });
r.get('/admin/log', async (_q, res) => { res.json({ audit: await rows(pool, 'SELECT a.id, a.action, a.data, a.created_at AS "createdAt", u.name AS "user", c.name AS company FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN companies c ON c.id = a.company_id ORDER BY a.id DESC LIMIT 200'), errors: await rows(pool, 'SELECT id, source, message, created_at AS "createdAt" FROM error_log ORDER BY id DESC LIMIT 100') }); });
