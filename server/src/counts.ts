import { Router } from 'express';
import { z } from 'zod';
import { pool, one, rows, tx, type Db } from './db.js';
import { AppError, allow, audit, companyState, forbidden, needVenue, notFound, parse, track, uid, venueIds, type User } from './core.js';
import { announceLayout, notify } from './company.js';
import { toCsv, toPdf } from './report.js';

export const countsRouter = Router();
const r = countsRouter, staff = allow('OWNER', 'MANAGER'), all = allow('OWNER', 'MANAGER', 'WAITER');
const id = z.uuid('Neispravan podatak.');
const pid = (v: unknown) => { const p = id.safeParse(v); if (!p.success) throw notFound(); return p.data; };
const state = (m: string) => new AppError(409, 'BAD_STATE', m);

/** Popis koji korisnik sme da vidi: vlasnik sve u firmi, menadžer svoje lokale, konobar one u kojima učestvuje. */
async function visible(db: Db, u: User, cid: string, lock = false) {
  const c = await one(db, `SELECT * FROM counts WHERE id = $1${u.role === 'SUPER_ADMIN' ? '' : ' AND company_id = $2'}${lock ? ' FOR UPDATE' : ''}`, u.role === 'SUPER_ADMIN' ? [cid] : [cid, u.company_id]);
  if (!c) throw notFound();
  if (u.role === 'MANAGER' && !(await venueIds(db, u)).includes(c.venue_id)) throw notFound();
  if (u.role === 'WAITER' && !await one(db, 'SELECT 1 AS x FROM count_locations WHERE count_id = $1 AND user_id = $2 LIMIT 1', [cid, u.id])) throw notFound();
  return c;
}

const SUMMARY = `SELECT c.id, c.name, c.status, c.venue_id AS "venueId", c.venue_name AS "venueName", c.created_at AS "createdAt", c.completed_at AS "completedAt",
  (SELECT count(*) FROM count_items i WHERE i.count_id = c.id) AS total, (SELECT count(DISTINCT article_id) FROM count_entries e WHERE e.count_id = c.id) AS counted,
  (SELECT count(*) FROM count_locations l WHERE l.count_id = c.id) AS locations, (SELECT count(*) FROM count_locations l WHERE l.count_id = c.id AND l.status = 'DONE') AS done FROM counts c`;
r.get('/counts', all, async (req, res) => {
  const u = req.user, w = u.role === 'OWNER' ? '' : u.role === 'MANAGER' ? 'AND c.venue_id IN (SELECT venue_id FROM user_venues WHERE user_id = $2)' : `AND c.status <> 'CREATED' AND EXISTS (SELECT 1 FROM count_locations l WHERE l.count_id = c.id AND l.user_id = $2)`;
  res.json(await rows(pool, `${SUMMARY} WHERE c.company_id = $1 ${w} ORDER BY c.created_at DESC LIMIT 200`, w ? [u.company_id, u.id] : [u.company_id]));
});

export async function detail(db: Db, u: User, cid: string) {
  const c = await visible(db, u, cid), own = u.role === 'WAITER';
  const locations = await rows(db, `SELECT l.id, l.location_id AS "locationId", l.name, l.status, l.comment, l.user_id AS "userId", x.name AS "userName" FROM count_locations l LEFT JOIN users x ON x.id = l.user_id JOIN locations o ON o.id = l.location_id WHERE l.count_id = $1 ${own ? 'AND l.user_id = $2' : ''} ORDER BY o.created_at, l.name`, own ? [cid, u.id] : [cid]);
  const items = await rows(db, `SELECT article_id AS id, code, name, barcode, unit, groups${u.role === 'OWNER' ? ', opening' : ''} FROM count_items WHERE count_id = $1 ORDER BY name`, [cid]);
  const entries = await rows(db, `SELECT e.count_location_id AS "locId", e.article_id AS "articleId", e.quantity, e.comment, e.user_id AS "userId", x.name AS "userName", e.client_at AS at FROM count_entries e JOIN users x ON x.id = e.user_id JOIN count_locations l ON l.id = e.count_location_id WHERE e.count_id = $1 ${own ? 'AND l.user_id = $2' : ''} ORDER BY e.updated_at`, own ? [cid, u.id] : [cid]);
  return { id: c.id, name: c.name, status: c.status, venueId: c.venue_id, venueName: c.venue_name, createdAt: c.created_at, completedAt: c.completed_at, lockedAt: c.locked_at, companyId: c.company_id,
    ...(own ? {} : { venueComment: c.venue_comment }), ...(u.role === 'OWNER' ? { companyComment: c.company_comment } : {}), locations, items, entries };
}
r.get('/counts/:id', all, async (req, res) => { res.json(await detail(pool, req.user, pid(req.params.id))); });

/** Osoba sme da popisuje ako je aktivna i ima pristup lokalu. */
async function needCounter(db: Db, companyId: string, venueId: string, userId: string) {
  if (!await one(db, `SELECT id FROM users u WHERE id = $2 AND company_id = $1 AND status = 'ACTIVE' AND (role = 'OWNER' OR EXISTS (SELECT 1 FROM user_venues v WHERE v.user_id = u.id AND v.venue_id = $3))`, [companyId, userId, venueId])) throw new AppError(422, 'VALIDATION', 'Izabrana osoba nema pristup ovom lokalu.');
}
r.post('/counts', staff, async (req, res) => {
  const b = parse(z.object({ name: z.string({ error: 'Unesi naziv popisa.' }).trim().min(1, 'Unesi naziv popisa.').max(120), venueId: id, listId: id, assign: z.record(id, id.nullable()), start: z.boolean() }), req.body), u = req.user, cid = uid();
  await needVenue(pool, u, b.venueId);
  await tx(async c => {
    // Zaključavanje firme sprečava da se ograničenje zaobiđe istovremenim zahtevima.
    await c.query('SELECT id FROM companies WHERE id = $1 FOR UPDATE', [u.company_id]);
    if ((await companyState(c, u.company_id)).trialUsed) throw new AppError(402, 'TRIAL_USED', 'Iskorišćeni su besplatni popisi.');
    const v = await one(c, 'SELECT name FROM venues WHERE id = $1', [b.venueId]), l = await one(c, 'SELECT id FROM count_lists WHERE company_id = $1 AND id = $2', [u.company_id, b.listId]);
    if (!l) throw notFound();
    const locs = await rows(c, 'SELECT id, name FROM locations WHERE venue_id = $1 ORDER BY created_at', [b.venueId]);
    if (Object.keys(b.assign).some(k => !locs.some(x => x.id === k))) throw notFound();
    if (b.start && locs.some(x => !b.assign[x.id])) throw state('Dodeli svaku lokaciju pre pokretanja.');
    for (const p of new Set(Object.values(b.assign))) if (p) await needCounter(c, u.company_id, b.venueId, p);
    await c.query(`INSERT INTO counts (id, company_id, venue_id, venue_name, list_id, name, status, created_by, started_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $7 = 'IN_PROGRESS' THEN now() END)`, [cid, u.company_id, b.venueId, v!.name, b.listId, b.name, b.start ? 'IN_PROGRESS' : 'CREATED', u.id]);
    for (const x of locs) await c.query('INSERT INTO count_locations (id, company_id, count_id, location_id, name, user_id) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), u.company_id, cid, x.id, x.name, b.assign[x.id] ?? null]);
    if (!await addItems(c, cid, 'i.list_id = $2', b.listId, null)) throw state('Popisna lista je prazna.');
    await audit(c, u, 'count.created', 'count', cid);
    if (b.start) { await audit(c, u, 'count.started', 'count', cid); await track(c, u, 'count_started'); }
  });
  res.status(201).json({ id: cid });
});
/** Kopira podatke artikla u popis, da kasnije izmene kataloga ne promene istoriju. */
async function addItems(db: Db, cid: string, where: string, value: string, by: string | null) {
  return (await db.query(`INSERT INTO count_items (count_id, article_id, code, name, barcode, unit, groups, opening, added_by)
    SELECT c.id, a.id, a.code, a.name, a.barcode, n.name, COALESCE((SELECT string_agg(g.name, ', ' ORDER BY g.name) FROM article_groups ag JOIN groups g ON g.id = ag.group_id WHERE ag.article_id = a.id), ''), o.quantity, $3::uuid
    FROM counts c JOIN articles a ON a.company_id = c.company_id AND a.active JOIN units n ON n.id = a.unit_id LEFT JOIN opening_stock o ON o.article_id = a.id AND o.venue_id = c.venue_id
    ${where.startsWith('i.') ? 'JOIN count_list_items i ON i.article_id = a.id' : ''} WHERE c.id = $1 AND ${where} ON CONFLICT DO NOTHING`, [cid, value, by]) as any).rowCount as number;
}
r.post('/counts/:id/start', staff, async (req, res) => {
  const cid = pid(req.params.id);
  await tx(async c => {
    const p = await visible(c, req.user, cid, true);
    if (p.status !== 'CREATED') throw state('Popis je već pokrenut.');
    if (await one(c, 'SELECT 1 AS x FROM count_locations WHERE count_id = $1 AND user_id IS NULL LIMIT 1', [cid])) throw state('Dodeli svaku lokaciju pre pokretanja.');
    await c.query(`UPDATE counts SET status = 'IN_PROGRESS', started_at = now() WHERE id = $1`, [cid]);
    await audit(c, req.user, 'count.started', 'count', cid); await track(c, req.user, 'count_started');
  });
  res.json({ ok: true });
});
r.put('/counts/:id/locations/:lid', staff, async (req, res) => {
  const b = parse(z.object({ userId: id.nullable() }), req.body), cid = pid(req.params.id), lid = pid(req.params.lid);
  await tx(async c => {
    const p = await visible(c, req.user, cid, true), l = await one(c, 'SELECT * FROM count_locations WHERE count_id = $1 AND id = $2 FOR UPDATE', [cid, lid]);
    if (!l) throw notFound();
    if (!['CREATED', 'IN_PROGRESS'].includes(p.status)) throw state('Popis je završen.');
    if (p.status === 'IN_PROGRESS' && !b.userId) throw state('Izaberi ko popisuje lokaciju.');
    if (b.userId) await needCounter(c, p.company_id, p.venue_id, b.userId);
    await c.query(`UPDATE count_locations SET user_id = $2, status = CASE WHEN user_id IS DISTINCT FROM $2 AND status = 'ACTIVE' THEN 'WAITING' ELSE status END WHERE id = $1`, [lid, b.userId]);
    await audit(c, req.user, 'count.location_assigned', 'count', cid, { location: lid, user: b.userId });
  });
  res.json({ ok: true });
});
r.put('/counts/:id/comments', staff, async (req, res) => {
  const t = z.string().trim().max(2000, 'Komentar je predugačak.'), b = parse(z.object({ venueComment: t, companyComment: t.optional() }), req.body), cid = pid(req.params.id);
  await tx(async c => {
    const p = await visible(c, req.user, cid, true);
    if (p.status === 'LOCKED') throw state('Popis je zaključan.');
    await c.query('UPDATE counts SET venue_comment = $2, company_comment = COALESCE($3, company_comment) WHERE id = $1', [cid, b.venueComment, req.user.role === 'OWNER' ? b.companyComment ?? null : null]);
    await audit(c, req.user, 'count.commented', 'count', cid);
  });
  res.json({ ok: true });
});
r.post('/counts/:id/complete', staff, async (req, res) => {
  const cid = pid(req.params.id);
  const p = await tx(async c => {
    const p = await visible(c, req.user, cid, true);
    if (p.status !== 'IN_PROGRESS') throw state('Popis nije u toku.');
    await c.query(`UPDATE counts SET status = 'COMPLETED', completed_at = now(), completed_by = $2 WHERE id = $1`, [cid, req.user.id]);
    const missing = (await one(c, 'SELECT count(*) AS n FROM count_items i WHERE count_id = $1 AND NOT EXISTS (SELECT 1 FROM count_entries e WHERE e.count_id = i.count_id AND e.article_id = i.article_id)', [cid]))!.n;
    await audit(c, req.user, 'count.completed', 'count', cid, { missing });
    await track(c, req.user, 'count_completed', Math.max(1, Math.round((Date.now() - +p.started_at) / 60e3)));
    const o = await rows(c, `SELECT id FROM users WHERE company_id = $1 AND role = 'OWNER' AND id <> $2`, [p.company_id, req.user.id]);
    await notify(c, p.company_id, o.map(x => x.id), 'Popis je završen', `${p.name}, ${p.venue_name}`, `/popisi/${cid}`);
    return p;
  });
  await announceLayout(p.company_id);
  res.json({ ok: true });
});
r.post('/counts/:id/lock', allow('OWNER', 'SUPER_ADMIN'), async (req, res) => {
  const cid = pid(req.params.id);
  await tx(async c => {
    const p = await visible(c, req.user, cid, true);
    if (p.status !== 'COMPLETED') throw state('Samo završen popis može da se zaključa.');
    await c.query(`UPDATE counts SET status = 'LOCKED', locked_at = now(), locked_by = $2 WHERE id = $1`, [cid, req.user.id]);
    await audit(c, { ...req.user, company_id: p.company_id }, 'count.locked', 'count', cid);
  });
  res.json({ ok: true });
});
r.get('/counts/:id/export.:format', allow('OWNER', 'MANAGER', 'SUPER_ADMIN'), async (req, res) => {
  const f = parse(z.enum(['csv', 'pdf']), req.params.format), d = await detail(pool, req.user, pid(req.params.id));
  if (!['COMPLETED', 'LOCKED'].includes(d.status)) throw state('Izvoz je dostupan kada se popis završi.');
  const company = (await one(pool, 'SELECT name FROM companies WHERE id = $1', [d.companyId]))!.name, file = `popis-${new Date(d.completedAt).toISOString().slice(0, 10)}.${f}`;
  await audit(pool, { ...req.user, company_id: d.companyId }, 'count.exported', 'count', d.id, { format: f });
  res.setHeader('Content-Disposition', `${req.query.pregled ? 'inline' : 'attachment'}; filename="${file}"`);
  if (f === 'csv') return void res.type('text/csv; charset=utf-8').send(toCsv(d));
  res.type('application/pdf').send(await toPdf(d, company));
});

/* ---------- rad na telefonu i sinhronizacija ---------- */
r.get('/work', all, async (req, res) => {
  const u = req.user;
  const active = await rows(pool, `SELECT DISTINCT c.id, c.name, c.venue_name AS "venueName", c.created_at AS "createdAt" FROM counts c JOIN count_locations l ON l.count_id = c.id WHERE c.company_id = $1 AND l.user_id = $2 AND c.status = 'IN_PROGRESS' ORDER BY c.created_at DESC`, [u.company_id, u.id]);
  const layout = (await companyState(pool, u.company_id)).layout;
  for (const c of active) {
    c.locations = await rows(pool, `SELECT l.id, l.name, l.status, CASE WHEN l.user_id = $2 THEN l.comment ELSE '' END AS comment, l.user_id = $2 AS mine, x.name AS "userName", ${layout ? `COALESCE((SELECT json_agg(la.article_id) FROM location_articles la WHERE la.location_id = l.location_id), '[]')` : `'[]'::json`} AS assigned FROM count_locations l LEFT JOIN users x ON x.id = l.user_id JOIN locations o ON o.id = l.location_id WHERE l.count_id = $1 ORDER BY o.created_at, l.name`, [c.id, u.id]);
    c.items = await rows(pool, 'SELECT article_id AS id, code, name, barcode, unit FROM count_items WHERE count_id = $1 ORDER BY name', [c.id]);
    c.entries = await rows(pool, 'SELECT e.count_location_id AS "locId", e.article_id AS "articleId", e.quantity, e.comment, e.client_at AS at FROM count_entries e JOIN count_locations l ON l.id = e.count_location_id WHERE e.count_id = $1 AND l.user_id = $2', [c.id, u.id]);
  }
  const catalog = active.length ? await rows(pool, 'SELECT a.id, a.code, a.name, a.barcode, n.name AS unit FROM articles a JOIN units n ON n.id = a.unit_id WHERE a.company_id = $1 AND a.active ORDER BY a.name', [u.company_id]) : [];
  res.json({ counts: active, catalog });
});

const op = z.object({
  opId: id, type: z.enum(['START', 'ENTRY', 'ADD_ITEM', 'COMMENT', 'DONE', 'REOPEN']), countId: id, locId: id, articleId: id.optional(),
  quantity: z.number().min(0).max(99999999).transform(n => Math.round(n * 1000) / 1000).optional(), comment: z.string().trim().max(1000).optional(), at: z.coerce.date(), via: z.enum(['SCAN', 'SEARCH', 'VOICE', 'LIST']).optional()
});
type Op = z.output<typeof op>;
const reject = (code: string, m: string) => new AppError(409, code, m);

/** Izvršava jednu radnju sa telefona. Ponovljen opId se prepoznaje i ne izvršava drugi put. */
async function apply(c: Db, u: User, o: Op, device: string) {
  if (await one(c, 'SELECT 1 AS x FROM count_ops WHERE op_id = $1', [o.opId])) return;
  const p = await one(c, 'SELECT id, status, list_id FROM counts WHERE id = $1 AND company_id = $2 FOR SHARE', [o.countId, u.company_id]);
  const l = p && await one(c, 'SELECT * FROM count_locations WHERE id = $1 AND count_id = $2 FOR UPDATE', [o.locId, o.countId]);
  if (!p || !l) throw reject('NOT_FOUND', 'Popis više ne postoji.');
  if (l.user_id !== u.id) throw reject('NOT_ASSIGNED', 'Ova lokacija više nije dodeljena tebi.');
  if (p.status !== 'IN_PROGRESS') throw reject('COUNT_CLOSED', 'Popis je već završen.');
  if (l.status === 'DONE' && !['REOPEN', 'DONE', 'START'].includes(o.type)) throw reject('LOCATION_DONE', 'Lokacija je već završena.');
  let previous: number | null = null;
  const activate = () => c.query(`UPDATE count_locations SET status = 'ACTIVE', done_at = NULL WHERE id = $1`, [l.id]);
  if (o.type === 'START') { if (l.status === 'WAITING') await activate(); }
  else if (o.type === 'REOPEN') await activate();
  else if (o.type === 'DONE') { if (l.status !== 'DONE') await c.query(`UPDATE count_locations SET status = 'DONE', done_at = now() WHERE id = $1`, [l.id]); }
  else if (o.type === 'COMMENT') await c.query('UPDATE count_locations SET comment = $2 WHERE id = $1', [l.id, o.comment ?? '']);
  else {
    if (!o.articleId) throw reject('VALIDATION', 'Nedostaje artikal.');
    if (o.type === 'ADD_ITEM') {
      if (!await addItems(c, p.id, 'a.id = $2', o.articleId, u.id) && !await one(c, 'SELECT 1 AS x FROM count_items WHERE count_id = $1 AND article_id = $2', [p.id, o.articleId])) throw reject('ARTICLE_UNKNOWN', 'Artikal više nije u katalogu.');
      if (p.list_id) await c.query('INSERT INTO count_list_items VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [u.company_id, p.list_id, o.articleId]);
      await audit(c, u, 'count.item_added', 'count', p.id, { article: o.articleId });
    } else {
      if (o.quantity == null) throw reject('VALIDATION', 'Nedostaje količina.');
      if (!await one(c, 'SELECT 1 AS x FROM count_items WHERE count_id = $1 AND article_id = $2', [p.id, o.articleId])) throw reject('NOT_ON_LIST', 'Artikal nije na popisnoj listi.');
      previous = (await one(c, 'SELECT quantity FROM count_entries WHERE count_location_id = $1 AND article_id = $2', [l.id, o.articleId]))?.quantity ?? null;
      await c.query('INSERT INTO count_entries (count_id, count_location_id, article_id, quantity, comment, user_id, client_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (count_location_id, article_id) DO UPDATE SET quantity = EXCLUDED.quantity, comment = EXCLUDED.comment, user_id = EXCLUDED.user_id, client_at = EXCLUDED.client_at, updated_at = now()', [p.id, l.id, o.articleId, o.quantity, o.comment ?? '', u.id, o.at]);
      if (l.status === 'WAITING') await activate();
      if (o.via) await track(c, u, 'find_' + o.via.toLowerCase());
    }
  }
  await c.query(`INSERT INTO count_ops (op_id, company_id, count_id, count_location_id, user_id, device_id, type, article_id, quantity, previous, comment, result, client_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ACCEPTED',$12)`, [o.opId, u.company_id, p.id, l.id, u.id, device, o.type, o.articleId ?? null, o.quantity ?? null, previous, o.comment ?? null, o.at]);
}
r.post('/sync', all, async (req, res) => {
  const b = parse(z.object({ deviceId: z.string().max(60), userId: id, ops: z.array(z.unknown()).max(200) }), req.body);
  // Unosi pripadaju onome ko ih je napravio, i kada se na istom telefonu prijavi neko drugi.
  if (b.userId !== req.user.id) throw forbidden();
  const results: { opId: unknown; status: 'ACCEPTED' | 'REJECTED'; code?: string; message?: string }[] = [];
  for (const raw of b.ops) {
    const opId = (raw as any)?.opId, p = op.safeParse(raw);
    if (!p.success) { results.push({ opId, status: 'REJECTED', code: 'VALIDATION', message: 'Unos nije ispravan.' }); continue; }
    try { await tx(c => apply(c, req.user, p.data, b.deviceId)); results.push({ opId, status: 'ACCEPTED' }); }
    catch (e) {
      if ((e as any).code === '23505' && (e as any).constraint === 'count_ops_pkey') { results.push({ opId, status: 'ACCEPTED' }); continue; }
      if (!(e instanceof AppError)) throw e; // Prolazna greška: telefon čuva unos i šalje ga ponovo.
      results.push({ opId, status: 'REJECTED', code: e.code, message: e.message });
      await audit(pool, req.user, 'sync.rejected', 'count', p.data.countId, { opId, code: e.code });
    }
  }
  const no = results.filter(x => x.status === 'REJECTED').length;
  if (results.length > no) await track(pool, req.user, 'sync_ok');
  if (no) await track(pool, req.user, 'sync_failed', no);
  res.json({ results });
});
