import { Router } from 'express';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { pool, one, rows, tx, type Db } from './db.js';
import { AppError, allow, audit, bad, companyState, forbidden, needVenue, notFound, parse, track, uid, venueIds, type User } from './core.js';
import { makeLink, mailLink, email } from './links.js';
import { mailOn, sendMail } from './mail.js';
import { parseCsv, plain, toNumber } from './csv.js';
import { config } from './config.js';

export const companyRouter = Router();
const r = companyRouter, staff = allow('OWNER', 'MANAGER'), owner = allow('OWNER');
const text = (msg: string, max = 120) => z.string({ error: msg }).trim().min(1, msg).max(max, `Najviše ${max} znakova.`);
const id = z.uuid('Neispravan podatak.');
const pid = (v: unknown) => { const p = id.safeParse(v); if (!p.success) throw notFound(); return p.data; };
const unique = (field: string, msg: string) => (e: any) => { if (e?.code === '23505') throw new AppError(409, 'DUPLICATE', msg, { [field]: msg }); throw e; };

export async function notify(db: Db, companyId: string, userIds: string[], title: string, body: string, link: string) {
  for (const u of userIds) await db.query('INSERT INTO notifications (id, company_id, user_id, title, body, link) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), companyId, u, title, body, link]);
}
/** Vlasnik dobija obaveštenje i email samo jednom, kada se raspored artikala otključa. */
export async function announceLayout(companyId: string) {
  const s = await companyState(pool, companyId);
  if (!s.layout || s.company.layout_notified_at) return;
  const owners = await tx(async c => {
    if (!(await c.query('UPDATE companies SET layout_notified_at = now(), layout_reason = $2 WHERE id = $1 AND layout_notified_at IS NULL', [companyId, s.reason])).rowCount) return [];
    const o = await rows(c, `SELECT id, email FROM users WHERE company_id = $1 AND role = 'OWNER' AND status = 'ACTIVE'`, [companyId]);
    await notify(c, companyId, o.map(x => x.id), 'Dostupan je raspored artikala', 'Pogledaj kako radi', '/o-rasporedu');
    await audit(c, { id: null as any, company_id: companyId }, 'layout.unlocked', 'company', companyId, { reason: s.reason });
    return o;
  });
  for (const o of owners) void sendMail(o.email, 'Dostupan je raspored artikala', 'Sada možeš da označiš koji artikli stoje na kojoj lokaciji. Bez dodatnih troškova.', config.url + '/o-rasporedu', 'Pogledaj kako radi');
}

/* ---------- početna lista ---------- */
const seed = parseCsv(readFileSync(['../data/', '../../server/data/'].map(p => new URL(p + 'pocetna-lista-pica.csv', import.meta.url)).find(u => { try { readFileSync(u); return true; } catch { return false; } })!, 'utf8')).slice(1).map(x => x.cells);
export async function setupCompany(db: Db, companyId: string) {
  for (const n of ['kom', 'ml', 'l']) await db.query('INSERT INTO units (id, company_id, name) VALUES ($1,$2,$3)', [uid(), companyId, n]);
  for (const n of new Set(seed.map(x => x[5]))) await db.query('INSERT INTO groups (id, company_id, name) VALUES ($1,$2,$3)', [uid(), companyId, n]);
}
r.get('/onboarding', owner, (_req, res) => { res.json({ articles: seed.map(x => ({ name: x[1], unit: x[2], group: x[5] })) }); });
r.post('/onboarding', owner, async (req, res) => {
  const b = parse(z.object({ choice: z.enum(['ACCEPT', 'REJECT']) }), req.body), cid = req.user.company_id;
  await tx(async c => {
    if (!(await c.query('UPDATE companies SET onboarded = true WHERE id = $1 AND NOT onboarded', [cid])).rowCount) return;
    if (b.choice === 'ACCEPT') {
      const units = Object.fromEntries((await rows(c, 'SELECT name, id FROM units WHERE company_id = $1', [cid])).map(x => [x.name, x.id])), groups = Object.fromEntries((await rows(c, 'SELECT name, id FROM groups WHERE company_id = $1', [cid])).map(x => [x.name, x.id])), list = uid();
      await c.query('INSERT INTO count_lists (id, company_id, name) VALUES ($1,$2,$3)', [list, cid, 'Pića']);
      for (const [code, name, unit, , , group] of seed) {
        const a = uid();
        await c.query('INSERT INTO articles (id, company_id, code, name, unit_id) VALUES ($1,$2,$3,$4,$5)', [a, cid, code, name, units[unit]]);
        if (groups[group]) await c.query('INSERT INTO article_groups VALUES ($1,$2,$3)', [cid, a, groups[group]]);
        await c.query('INSERT INTO count_list_items VALUES ($1,$2,$3)', [cid, list, a]);
      }
    }
    await audit(c, req.user, 'company.onboarded', 'company', cid, b);
  });
  res.json({ ok: true });
});

/* ---------- firma ---------- */
r.get('/company', owner, async (req, res) => {
  const { company: c, settings: s } = await companyState(pool, req.user.company_id);
  res.json({ name: c.name, pib: c.pib, regNo: c.reg_no, address: c.address, email: c.email, phone: c.phone, plan: c.plan, completed: c.completed, freeCounts: s.trial.freeCounts });
});
const opt = z.string().trim().max(200).optional().transform(v => v || null);
r.put('/company', owner, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi naziv firme.'), pib: opt.refine(v => !v || /^\d{9}$/.test(v), 'PIB ima 9 cifara.'), regNo: opt.refine(v => !v || /^\d{8}$/.test(v), 'Registarski broj ima 8 cifara.'), address: opt, email, phone: opt }), req.body);
  await pool.query('UPDATE companies SET name=$2, pib=$3, reg_no=$4, address=$5, email=$6, phone=$7 WHERE id=$1', [req.user.company_id, b.name, b.pib, b.regNo, b.address, b.email, b.phone]);
  await audit(pool, req.user, 'company.updated');
  res.json({ ok: true });
});

/* ---------- lokali i lokacije ---------- */
r.get('/venues', staff, async (req, res) => {
  const ids = await venueIds(pool, req.user);
  res.json(await rows(pool, `SELECT v.id, v.name, v.address, COALESCE((SELECT json_agg(json_build_object('id', l.id, 'name', l.name, 'isDefault', l.is_default, 'assigned', (SELECT count(*) FROM location_articles la WHERE la.location_id = l.id)) ORDER BY l.created_at, l.name) FROM locations l WHERE l.venue_id = v.id), '[]') AS locations
    FROM venues v WHERE v.company_id = $1 AND v.id = ANY($2::uuid[]) ORDER BY v.created_at`, [req.user.company_id, ids]));
});
const venueBody = z.object({ name: text('Unesi naziv lokala.'), address: z.string().trim().max(200).default('') });
r.post('/venues', owner, async (req, res) => {
  const b = parse(venueBody, req.body), v = uid();
  await tx(async c => {
    await c.query('INSERT INTO venues (id, company_id, name, address) VALUES ($1,$2,$3,$4)', [v, req.user.company_id, b.name, b.address]);
    await c.query('INSERT INTO locations (id, company_id, venue_id, name, is_default) VALUES ($1,$2,$3,$4,true)', [uid(), req.user.company_id, v, 'Glavna lokacija']);
    await audit(c, req.user, 'venue.created', 'venue', v);
  }).catch(unique('name', 'Lokal sa ovim nazivom već postoji.'));
  res.status(201).json({ id: v });
});
r.put('/venues/:id', owner, async (req, res) => {
  const b = parse(venueBody, req.body), v = pid(req.params.id);
  if (!(await pool.query('UPDATE venues SET name=$3, address=$4 WHERE company_id=$1 AND id=$2', [req.user.company_id, v, b.name, b.address]).catch(unique('name', 'Lokal sa ovim nazivom već postoji.')) as any).rowCount) throw notFound();
  await audit(pool, req.user, 'venue.updated', 'venue', v);
  res.json({ ok: true });
});
const dupLoc = unique('name', 'Lokacija sa ovim nazivom već postoji.');
r.post('/venues/:id/locations', staff, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi naziv lokacije.') }), req.body), v = pid(req.params.id), l = uid();
  await needVenue(pool, req.user, v);
  await pool.query('INSERT INTO locations (id, company_id, venue_id, name) VALUES ($1,$2,$3,$4)', [l, req.user.company_id, v, b.name]).catch(dupLoc);
  await audit(pool, req.user, 'location.created', 'location', l);
  res.status(201).json({ id: l });
});
async function location(u: User, lid: string) {
  const l = await one(pool, 'SELECT * FROM locations WHERE company_id = $1 AND id = $2', [u.company_id, lid]);
  if (!l) throw notFound();
  await needVenue(pool, u, l.venue_id);
  return l;
}
r.put('/locations/:id', staff, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi naziv lokacije.') }), req.body), l = await location(req.user, pid(req.params.id));
  await pool.query('UPDATE locations SET name = $2, is_default = false WHERE id = $1', [l.id, b.name]).catch(dupLoc);
  await audit(pool, req.user, 'location.updated', 'location', l.id);
  res.json({ ok: true });
});

/* ---------- raspored artikala (otključava se) ---------- */
const layoutOn = async (u: User) => { if (!(await companyState(pool, u.company_id)).layout) throw new AppError(403, 'FEATURE_LOCKED', 'Raspored artikala još nije dostupan.'); };
r.get('/locations/:id/articles', owner, async (req, res) => {
  await layoutOn(req.user);
  const l = await location(req.user, pid(req.params.id));
  res.json((await rows(pool, 'SELECT article_id FROM location_articles WHERE location_id = $1', [l.id])).map(x => x.article_id));
});
r.put('/locations/:id/articles/:aid', owner, async (req, res) => {
  await layoutOn(req.user);
  const b = parse(z.object({ on: z.boolean() }), req.body), l = await location(req.user, pid(req.params.id)), a = await article(pool, req.user, pid(req.params.aid));
  await pool.query(b.on ? 'INSERT INTO location_articles VALUES ($1,$2,$3) ON CONFLICT DO NOTHING' : 'DELETE FROM location_articles WHERE company_id=$1 AND location_id=$2 AND article_id=$3', [req.user.company_id, l.id, a.id]);
  await audit(pool, req.user, 'layout.changed', 'location', l.id, { article: a.id, on: b.on });
  res.json({ ok: true });
});

/* ---------- korisnici ---------- */
const visibleUsers = async (u: User) => rows(pool, `SELECT u.id, u.name, u.email, u.role, u.status, COALESCE((SELECT json_agg(json_build_object('id', v.id, 'name', v.name) ORDER BY v.created_at) FROM venues v WHERE v.company_id = u.company_id AND (u.role = 'OWNER' OR EXISTS (SELECT 1 FROM user_venues uv WHERE uv.user_id = u.id AND uv.venue_id = v.id))), '[]') AS venues
  FROM users u WHERE u.company_id = $1 AND ($2::uuid[] IS NULL OR (u.role <> 'OWNER' AND EXISTS (SELECT 1 FROM user_venues uv WHERE uv.user_id = u.id AND uv.venue_id = ANY($2)))) ORDER BY u.created_at`, [u.company_id, u.role === 'OWNER' ? null : await venueIds(pool, u)]);
r.get('/users', staff, async (req, res) => { res.json(await visibleUsers(req.user)); });
/** Menadžer upravlja samo konobarima u svojim lokalima. */
async function managed(u: User, uid: string) {
  const t = (await visibleUsers(u)).find(x => x.id === uid);
  if (!t) throw notFound();
  if (t.id === u.id || t.role === 'OWNER' || (u.role === 'MANAGER' && t.role !== 'WAITER')) throw forbidden();
  return t;
}
async function sendInvite(to: string, userId: string) { const link = await makeLink(pool, userId, 'INVITE'); return { link, sent: await mailLink(to, 'INVITE', link) }; }
r.post('/users', staff, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi ime.', 80), email, role: z.enum(['MANAGER', 'WAITER']), venueIds: z.array(id).min(1, 'Izaberi lokal.') }), req.body), u = uid();
  if (b.role === 'MANAGER' && req.user.role !== 'OWNER') throw forbidden();
  for (const v of b.venueIds) await needVenue(pool, req.user, v);
  await tx(async c => {
    await c.query('INSERT INTO users (id, company_id, role, name, email) VALUES ($1,$2,$3,$4,$5)', [u, req.user.company_id, b.role, b.name, b.email]);
    for (const v of new Set(b.venueIds)) await c.query('INSERT INTO user_venues VALUES ($1,$2,$3)', [req.user.company_id, u, v]);
    await audit(c, req.user, 'user.invited', 'user', u, { role: b.role });
  }).catch(unique('email', 'Ovaj email već ima nalog.'));
  res.status(201).json({ id: u, ...await sendInvite(b.email, u) });
});
r.post('/users/:id/invite', staff, async (req, res) => {
  const u = await managed(req.user, pid(req.params.id));
  if (u.status !== 'INVITED') throw new AppError(409, 'ALREADY_ACTIVE', 'Ovaj korisnik je već prihvatio poziv.');
  await audit(pool, req.user, 'user.reinvited', 'user', u.id);
  res.json(await sendInvite(u.email, u.id));
});
r.post('/users/:id/reset-link', staff, async (req, res) => {
  if (mailOn) throw forbidden(); // Dok nema email servisa, link predaje vlasnik ili menadžer.
  const u = await managed(req.user, pid(req.params.id));
  if (u.status !== 'ACTIVE') throw new AppError(409, 'NOT_ACTIVE', 'Nalog nije aktivan.');
  await audit(pool, req.user, 'user.reset_link', 'user', u.id);
  res.json({ link: await makeLink(pool, u.id, 'RESET') });
});
r.put('/users/:id', staff, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi ime.', 80), venueIds: z.array(id).min(1, 'Izaberi lokal.') }), req.body), u = await managed(req.user, pid(req.params.id)), mine = await venueIds(pool, req.user);
  if (b.venueIds.some(v => !mine.includes(v))) throw notFound();
  await tx(async c => {
    await c.query('UPDATE users SET name = $2 WHERE id = $1', [u.id, b.name]);
    await c.query('DELETE FROM user_venues WHERE user_id = $1 AND venue_id = ANY($2::uuid[])', [u.id, mine]);
    for (const v of new Set(b.venueIds)) await c.query('INSERT INTO user_venues VALUES ($1,$2,$3)', [req.user.company_id, u.id, v]);
    await audit(c, req.user, 'user.updated', 'user', u.id);
  });
  res.json({ ok: true });
});
r.put('/users/:id/active', staff, async (req, res) => {
  const b = parse(z.object({ active: z.boolean() }), req.body), u = await managed(req.user, pid(req.params.id));
  await tx(async c => {
    await c.query(`UPDATE users SET status = CASE WHEN $2 THEN CASE WHEN password_hash IS NULL THEN 'INVITED' ELSE 'ACTIVE' END ELSE 'DEACTIVATED' END WHERE id = $1`, [u.id, b.active]);
    if (!b.active) { await c.query('DELETE FROM sessions WHERE user_id = $1', [u.id]); await c.query('UPDATE tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [u.id]); }
    await audit(c, req.user, b.active ? 'user.activated' : 'user.deactivated', 'user', u.id);
  });
  res.json({ ok: true });
});

/* ---------- jedinice i grupe ---------- */
r.get('/units', staff, async (req, res) => { res.json(await rows(pool, 'SELECT u.id, u.name, (SELECT count(*) FROM articles a WHERE a.unit_id = u.id) AS used FROM units u WHERE company_id = $1 ORDER BY name', [req.user.company_id])); });
r.post('/units', owner, async (req, res) => {
  const b = parse(z.object({ name: text('Unesi oznaku.', 20) }), req.body), i = uid();
  await pool.query('INSERT INTO units (id, company_id, name) VALUES ($1,$2,$3)', [i, req.user.company_id, b.name]).catch(unique('name', 'Ova jedinica već postoji.'));
  await audit(pool, req.user, 'unit.created', 'unit', i);
  res.status(201).json({ id: i });
});
const dupGroup = unique('name', 'Ova grupa već postoji.'), groupBody = z.object({ name: text('Unesi naziv.', 60) });
r.get('/groups', staff, async (req, res) => { res.json(await rows(pool, 'SELECT g.id, g.name, (SELECT count(*) FROM article_groups ag WHERE ag.group_id = g.id) AS used FROM groups g WHERE company_id = $1 ORDER BY name', [req.user.company_id])); });
r.post('/groups', staff, async (req, res) => {
  const b = parse(groupBody, req.body), i = uid();
  await pool.query('INSERT INTO groups (id, company_id, name) VALUES ($1,$2,$3)', [i, req.user.company_id, b.name]).catch(dupGroup);
  await audit(pool, req.user, 'group.created', 'group', i);
  res.status(201).json({ id: i });
});
r.put('/groups/:id', staff, async (req, res) => {
  const b = parse(groupBody, req.body), i = pid(req.params.id);
  if (!(await pool.query('UPDATE groups SET name = $3 WHERE company_id = $1 AND id = $2', [req.user.company_id, i, b.name]).catch(dupGroup) as any).rowCount) throw notFound();
  await audit(pool, req.user, 'group.updated', 'group', i);
  res.json({ ok: true });
});
r.delete('/groups/:id', staff, async (req, res) => {
  const b = parse(z.object({ moveTo: id.optional() }), req.body ?? {}), g = pid(req.params.id), cid = req.user.company_id;
  await tx(async c => {
    if (!await one(c, 'SELECT id FROM groups WHERE company_id = $1 AND id = $2 FOR UPDATE', [cid, g])) throw notFound();
    const used = (await one(c, 'SELECT count(*) AS n FROM article_groups WHERE group_id = $1', [g]))!.n;
    if (used) {
      if (!b.moveTo || b.moveTo === g) throw new AppError(409, 'GROUP_IN_USE', 'Prvo prebaci artikle u drugu grupu.');
      if (!await one(c, 'SELECT id FROM groups WHERE company_id = $1 AND id = $2', [cid, b.moveTo])) throw notFound();
      await c.query('INSERT INTO article_groups SELECT company_id, article_id, $3 FROM article_groups WHERE company_id = $1 AND group_id = $2 ON CONFLICT DO NOTHING', [cid, g, b.moveTo]);
      await c.query('DELETE FROM article_groups WHERE group_id = $1', [g]);
    }
    await c.query('DELETE FROM groups WHERE id = $1', [g]);
    await audit(c, req.user, 'group.deleted', 'group', g, { moved: used });
  });
  res.json({ ok: true });
});

/* ---------- artikli ---------- */
async function article(db: Db, u: User, aid: string) { const a = await one(db, 'SELECT * FROM articles WHERE company_id = $1 AND id = $2', [u.company_id, aid]); if (!a) throw notFound(); return a; }
r.get('/articles', staff, async (req, res) => {
  const ids = await venueIds(pool, req.user);
  res.json(await rows(pool, `SELECT a.id, a.code, a.name, a.barcode, a.active, a.unit_id AS "unitId", u.name AS unit,
    COALESCE((SELECT json_agg(json_build_object('id', g.id, 'name', g.name) ORDER BY g.name) FROM article_groups ag JOIN groups g ON g.id = ag.group_id WHERE ag.article_id = a.id), '[]') AS groups,
    COALESCE((SELECT json_object_agg(o.venue_id, o.quantity) FROM opening_stock o WHERE o.article_id = a.id AND o.venue_id = ANY($2::uuid[])), '{}') AS opening
    FROM articles a JOIN units u ON u.id = a.unit_id WHERE a.company_id = $1 ORDER BY a.name`, [req.user.company_id, ids]));
});
const qty = z.number({ error: 'Unesi broj, na primer 6,25.' }).min(0, 'Količina ne može biti negativna.').max(99999999, 'Količina je prevelika.').transform(n => Math.round(n * 1000) / 1000);
const barcode = z.string().trim().nullish().transform(v => v?.replace(/[\s-]/g, '') || null).refine(v => !v || /^[A-Za-z0-9]{6,40}$/.test(v), 'Barkod nije ispravan.');
const articleBody = z.object({ name: text('Unesi naziv.'), code: text('Unesi šifru.', 40), barcode, unitId: id, groupIds: z.array(id).max(20), opening: z.record(id, qty.nullable()).default({}) });
const dupArticle = (e: any) => { if (e?.code === '23505') { const b = e.constraint === 'articles_barcode', m = b ? 'Ovaj barkod već ima drugi artikal.' : 'Ova šifra već postoji.'; throw new AppError(409, 'DUPLICATE', m, { [b ? 'barcode' : 'code']: m }); } throw e; };
async function saveArticle(u: User, aid: string | null, body: unknown) {
  const b = parse(articleBody, body), cid = u.company_id, a = aid ?? uid();
  for (const v of Object.keys(b.opening)) await needVenue(pool, u, v);
  await tx(async c => {
    if (!await one(c, 'SELECT id FROM units WHERE company_id = $1 AND id = $2', [cid, b.unitId])) throw bad('Izaberi jedinicu mere.', 'unitId');
    if (aid) { await article(c, u, aid); await c.query('UPDATE articles SET name=$3, code=$4, barcode=$5, unit_id=$6, updated_at=now() WHERE company_id=$1 AND id=$2', [cid, a, b.name, b.code, b.barcode, b.unitId]); }
    else await c.query('INSERT INTO articles (id, company_id, name, code, barcode, unit_id) VALUES ($1,$2,$3,$4,$5,$6)', [a, cid, b.name, b.code, b.barcode, b.unitId]);
    await c.query('DELETE FROM article_groups WHERE article_id = $1', [a]);
    for (const g of new Set(b.groupIds)) { if (!await one(c, 'SELECT id FROM groups WHERE company_id = $1 AND id = $2', [cid, g])) throw notFound(); await c.query('INSERT INTO article_groups VALUES ($1,$2,$3)', [cid, a, g]); }
    for (const [v, q] of Object.entries(b.opening)) await setOpening(c, cid, v, a, q);
    await audit(c, u, aid ? 'article.updated' : 'article.created', 'article', a);
  }).catch(dupArticle);
  return a;
}
const setOpening = (c: Db, cid: string, v: string, a: string, q: number | null) => q == null ? c.query('DELETE FROM opening_stock WHERE company_id=$1 AND venue_id=$2 AND article_id=$3', [cid, v, a])
  : c.query('INSERT INTO opening_stock (company_id, venue_id, article_id, quantity) VALUES ($1,$2,$3,$4) ON CONFLICT (venue_id, article_id) DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now()', [cid, v, a, q]);
r.post('/articles', staff, async (req, res) => { res.status(201).json({ id: await saveArticle(req.user, null, req.body) }); });
r.put('/articles/:id', staff, async (req, res) => { res.json({ id: await saveArticle(req.user, pid(req.params.id), req.body) }); });
r.put('/articles/:id/active', staff, async (req, res) => {
  const b = parse(z.object({ active: z.boolean() }), req.body), a = await article(pool, req.user, pid(req.params.id));
  await pool.query('UPDATE articles SET active = $2, updated_at = now() WHERE id = $1', [a.id, b.active]);
  await audit(pool, req.user, b.active ? 'article.activated' : 'article.deactivated', 'article', a.id);
  res.json({ ok: true });
});

/* ---------- popisne liste ---------- */
const dupList = unique('name', 'Lista sa ovim nazivom već postoji.'), listBody = z.object({ name: text('Unesi naziv liste.', 80) });
r.get('/lists', staff, async (req, res) => {
  res.json(await rows(pool, `SELECT l.id, l.name, COALESCE((SELECT json_agg(i.article_id) FROM count_list_items i JOIN articles a ON a.id = i.article_id AND a.active WHERE i.list_id = l.id), '[]') AS "articleIds" FROM count_lists l WHERE company_id = $1 ORDER BY created_at`, [req.user.company_id]));
});
const list = async (u: User, lid: string) => { const l = await one(pool, 'SELECT id, name FROM count_lists WHERE company_id = $1 AND id = $2', [u.company_id, lid]); if (!l) throw notFound(); return l; };
r.post('/lists', staff, async (req, res) => {
  const b = parse(listBody, req.body), l = uid();
  await pool.query('INSERT INTO count_lists (id, company_id, name) VALUES ($1,$2,$3)', [l, req.user.company_id, b.name]).catch(dupList);
  await audit(pool, req.user, 'list.created', 'list', l);
  res.status(201).json({ id: l });
});
r.put('/lists/:id', staff, async (req, res) => {
  const b = parse(listBody, req.body), l = await list(req.user, pid(req.params.id));
  await pool.query('UPDATE count_lists SET name = $2 WHERE id = $1', [l.id, b.name]).catch(dupList);
  await audit(pool, req.user, 'list.updated', 'list', l.id);
  res.json({ ok: true });
});
r.delete('/lists/:id', staff, async (req, res) => {
  const l = await list(req.user, pid(req.params.id));
  await pool.query('DELETE FROM count_lists WHERE id = $1', [l.id]);
  await audit(pool, req.user, 'list.deleted', 'list', l.id, { name: l.name });
  res.json({ ok: true });
});
r.put('/lists/:id/articles/:aid', staff, async (req, res) => {
  const b = parse(z.object({ on: z.boolean() }), req.body), l = await list(req.user, pid(req.params.id)), a = await article(pool, req.user, pid(req.params.aid));
  await pool.query(b.on ? 'INSERT INTO count_list_items VALUES ($1,$2,$3) ON CONFLICT DO NOTHING' : 'DELETE FROM count_list_items WHERE company_id=$1 AND list_id=$2 AND article_id=$3', [req.user.company_id, l.id, a.id]);
  await audit(pool, req.user, 'list.changed', 'list', l.id, { article: a.id, on: b.on });
  res.json({ ok: true });
});

/* ---------- uvoz ---------- */
const importBody = z.object({ kind: z.enum(['STOCK', 'LIST']), venueId: id.optional(), csv: z.string().max(5_000_000, 'Fajl je prevelik.') });
const COLS: [string, string][] = [['code', 'Šifra'], ['name', 'Naziv'], ['unit', 'Jedinica mere'], ['quantity', 'Količina'], ['barcode', 'Barkod']];
async function readImport(db: Db, u: User, csv: string) {
  const [head, ...data] = parseCsv(csv), h = (head?.cells || []).map(plain), idx = Object.fromEntries([...COLS, ['group', 'Grupa']].map(([k, n]) => [k, h.indexOf(plain(n))]));
  const missing = COLS.filter(([k]) => idx[k] < 0).map(c => c[1]);
  if (missing.length) throw new AppError(422, 'CSV_COLUMNS', `U fajlu nedostaju kolone: ${missing.join(', ')}.`);
  if (!data.length) throw new AppError(422, 'CSV_EMPTY', 'Fajl nema nijedan artikal.');
  if (data.length > 5000) throw new AppError(422, 'CSV_TOO_LONG', 'Fajl može da ima najviše 5.000 artikala.');
  const units = new Map((await rows(db, 'SELECT id, name FROM units WHERE company_id = $1', [u.company_id])).map(x => [plain(x.name), x.id]));
  const arts = await rows(db, 'SELECT id, code, barcode, active FROM articles WHERE company_id = $1', [u.company_id]), byCode = new Map(arts.map(a => [a.code, a])), byBar = new Map(arts.filter(a => a.barcode).map(a => [a.barcode, a.code]));
  const codes = new Set<string>(), bars = new Set<string>();
  return data.map(({ line, cells }) => {
    const g = (k: string) => idx[k] < 0 ? '' : cells[idx[k]] || '', code = g('code'), name = g('name'), unit = g('unit'), bc = barcode.safeParse(g('barcode')), quantity = toNumber(g('quantity')), old = byCode.get(code), b = bc.success ? bc.data : null;
    const error = !code ? 'Šifra je prazna.' : code.length > 40 ? 'Šifra je predugačka.' : codes.has(code) ? 'Šifra se ponavlja u fajlu.' : !name ? 'Naziv je prazan.' : name.length > 120 ? 'Naziv je predugačak.' : !units.has(plain(unit)) ? `Jedinica mere „${unit}“ nije definisana.` : quantity == null ? 'Količina nije ispravan broj.' : !bc.success ? 'Barkod nije ispravan.' : b && (bars.has(b) || (byBar.has(b) && byBar.get(b) !== code)) ? 'Barkod već ima drugi artikal.' : null;
    codes.add(code); if (b) bars.add(b);
    return { line, code, name, unit, quantity, barcode: b, group: g('group').slice(0, 60), exists: !!old, articleId: old?.id as string | undefined, unitId: units.get(plain(unit)) as string, error };
  });
}
r.post('/import/preview', staff, async (req, res) => {
  const b = parse(importBody, req.body), x = await readImport(pool, req.user, b.csv);
  res.json({ rows: x.length, created: x.filter(i => !i.error && !i.exists).length, existing: x.filter(i => !i.error && i.exists).length, errors: x.filter(i => i.error).length, items: [...x.filter(i => i.error), ...x.filter(i => !i.error)].slice(0, 200).map(({ articleId, unitId, ...i }) => i) });
});
r.post('/import', staff, async (req, res) => {
  const b = parse(importBody, req.body), cid = req.user.company_id;
  if (b.kind === 'STOCK') { if (!b.venueId) throw bad('Izaberi lokal.', 'venueId'); await needVenue(pool, req.user, b.venueId); }
  const out = await tx(async c => {
    await c.query('SELECT id FROM companies WHERE id = $1 FOR UPDATE', [cid]);
    const x = await readImport(c, req.user, b.csv);
    if (x.some(i => i.error)) throw new AppError(422, 'CSV_ERRORS', 'Fajl ima greške. Ništa nije sačuvano.');
    const groups = new Map((await rows(c, 'SELECT id, name FROM groups WHERE company_id = $1', [cid])).map(g => [plain(g.name), g.id]));
    let listId: string | null = null;
    if (b.kind === 'LIST') {
      listId = uid();
      const d = new Date().toLocaleDateString('sr-Latn-RS', { timeZone: 'Europe/Belgrade' }), n = (await one(c, `SELECT count(*) AS n FROM count_lists WHERE company_id = $1 AND name LIKE $2`, [cid, `Uvoz ${d}%`]))!.n;
      await c.query('INSERT INTO count_lists (id, company_id, name) VALUES ($1,$2,$3)', [listId, cid, `Uvoz ${d}${n ? ` (${n + 1})` : ''}`]);
    }
    for (const i of x) {
      const a = i.articleId ?? uid();
      if (!i.articleId) await c.query('INSERT INTO articles (id, company_id, code, name, barcode, unit_id) VALUES ($1,$2,$3,$4,$5,$6)', [a, cid, i.code, i.name, i.barcode, i.unitId]);
      else if (i.barcode) await c.query('UPDATE articles SET barcode = $2 WHERE id = $1 AND barcode IS NULL', [a, i.barcode]);
      if (i.group) {
        let g = groups.get(plain(i.group));
        if (!g) { g = uid(); await c.query('INSERT INTO groups (id, company_id, name) VALUES ($1,$2,$3)', [g, cid, i.group]); groups.set(plain(i.group), g); }
        await c.query('INSERT INTO article_groups VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [cid, a, g]);
      }
      if (listId) await c.query('INSERT INTO count_list_items VALUES ($1,$2,$3)', [cid, listId, a]);
      else await setOpening(c, cid, b.venueId!, a, i.quantity);
    }
    const created = x.filter(i => !i.exists).length, im = uid();
    await c.query('INSERT INTO imports (id, company_id, user_id, kind, rows, created, updated) VALUES ($1,$2,$3,$4,$5,$6,$7)', [im, cid, req.user.id, b.kind, x.length, created, x.length - created]);
    await audit(c, req.user, 'import.done', 'import', im, { rows: x.length });
    await track(c, req.user, 'import');
    return { rows: x.length, created, existing: x.length - created, listId };
  });
  res.status(201).json(out);
});
r.get('/imports', staff, async (req, res) => { res.json(await rows(pool, 'SELECT i.id, i.kind, i.rows, i.created, i.updated AS existing, i.created_at AS "createdAt", u.name AS "user" FROM imports i JOIN users u ON u.id = i.user_id WHERE i.company_id = $1 ORDER BY i.created_at DESC LIMIT 50', [req.user.company_id])); });

/* ---------- obaveštenja i utisci ---------- */
r.get('/notifications', staff, async (req, res) => { res.json(await rows(pool, 'SELECT id, title, body, link, read_at IS NULL AS unread, created_at AS "createdAt" FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id])); });
r.post('/notifications/read', staff, async (req, res) => { await pool.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]); res.json({ ok: true }); });
r.post('/feedback', allow('OWNER', 'MANAGER', 'WAITER'), async (req, res) => {
  const b = parse(z.object({ text: text('Napiši utisak.', 2000) }), req.body);
  await pool.query('INSERT INTO feedback (id, company_id, user_id, role, text) VALUES ($1,$2,$3,$4,$5)', [uid(), req.user.company_id, req.user.id, req.user.role, b.text]);
  res.status(201).json({ ok: true });
});
