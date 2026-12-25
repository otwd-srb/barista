import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://popis:popis@localhost:5432/popis_test';
delete process.env.SMTP_HOST;
// Testovi brišu bazu, zato rade samo nad bazom čije ime se završava na _test.
if (!new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL mora da vodi na bazu čije se ime završava na _test.');
const { pool } = await import('../src/db.js'), { migrate } = await import('../src/migrate.js'), { createApp } = await import('../src/app.js'), { hashPassword, uid } = await import('../src/core.js');

let srv: Server, base = '';
type R = { status: number; body: any; text: string; headers: Headers };
class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'X-Popis': '1' }): Promise<R> {
    const r = await fetch(base + path, { method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) this.cookie = c.split(';')[0];
    const text = await r.text(); let j: any = null; try { j = JSON.parse(text); } catch { /* fajl */ }
    return { status: r.status, body: j, text, headers: r.headers };
  }
  get = (p: string) => this.call('GET', p);
  post = (p: string, b: unknown = {}) => this.call('POST', p, b);
  put = (p: string, b: unknown = {}) => this.call('PUT', p, b);
  del = (p: string, b: unknown = {}) => this.call('DELETE', p, b);
}
const ok = (r: R) => { assert.ok(r.status < 300, `${r.status} ${r.text}`); return r.body; };
const no = (r: R, status: number, code?: string) => { assert.equal(r.status, status, r.text); if (code) assert.equal(r.body.error.code, code); };
async function join(link: string, email: string, password = 'a') {
  const c = new Client(); ok(await c.post('/auth/invite/' + link.split('/').pop(), { password })); ok(await c.post('/auth/login', { email, password })); return c;
}

const admin = new Client();
interface Firm { id: string; owner: Client; manager: Client; waiter: Client; waiterId: string; managerId: string; venue: any; list: string; arts: any[] }
async function firm(n: string): Promise<Firm> {
  const f = ok(await admin.post('/admin/companies', { name: 'Firma ' + n, ownerName: 'Vlasnik ' + n, email: `v${n}@test.rs` })), owner = await join(f.link, `v${n}@test.rs`);
  ok(await owner.post('/onboarding', { choice: 'ACCEPT' })); ok(await owner.post('/venues', { name: 'Lokal ' + n }));
  const [venue] = ok(await owner.get('/venues'));
  const m = ok(await owner.post('/users', { name: 'Menadžer', email: `m${n}@test.rs`, role: 'MANAGER', venueIds: [venue.id] })), w = ok(await owner.post('/users', { name: 'Konobar', email: `k${n}@test.rs`, role: 'WAITER', venueIds: [venue.id] }));
  return { id: f.id, owner, manager: await join(m.link, `m${n}@test.rs`), waiter: await join(w.link, `k${n}@test.rs`), waiterId: w.id, managerId: m.id, venue, list: ok(await owner.get('/lists'))[0].id, arts: ok(await owner.get('/articles')) };
}
let A: Firm, B: Firm;
const newCount = async (f: Firm, start = true, by = f.manager) => {
  const v = ok(await f.owner.get('/venues'))[0], { id } = ok(await by.post('/counts', { name: 'Popis', venueId: v.id, listId: f.list, assign: Object.fromEntries(v.locations.map((l: any) => [l.id, f.waiterId])), start }));
  return ok(await f.owner.get('/counts/' + id));
};
const op = (c: any, type: string, x: object = {}) => ({ opId: uid(), type, countId: c.id, locId: c.locations[0].id, at: new Date().toISOString(), ...x });
const sync = async (c: Client, userId: string, ...ops: unknown[]) => ok(await c.post('/sync', { deviceId: 'd', userId, ops })).results;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'); await migrate();
  await pool.query(`INSERT INTO users (id, role, name, email, password_hash, status) VALUES ($1,'SUPER_ADMIN','Admin','admin@test.rs',$2,'ACTIVE')`, [uid(), await hashPassword('a')]);
  srv = createApp().listen(0); await new Promise(r => srv.once('listening', r)); base = `http://localhost:${(srv.address() as any).port}/api/v1`;
  ok(await admin.post('/auth/login', { email: 'admin@test.rs', password: 'a' }));
  A = await firm('a'); B = await firm('b');
});
after(async () => { srv.close(); await pool.end(); });

test('prijava, sesija i zaštita zahteva', async () => {
  const c = new Client();
  no(await c.post('/auth/login', { email: 'va@test.rs', password: 'x' }), 401, 'BAD_LOGIN'); no(await c.post('/auth/login', { email: 'nema@test.rs', password: 'x' }), 401, 'BAD_LOGIN');
  no(await c.get('/counts'), 401); no(await A.owner.call('POST', '/venues', { name: 'X' }, {}), 403, 'CSRF');
  ok(await c.post('/auth/login', { email: ' VA@test.rs ', password: 'a' })); ok(await c.get('/auth/me')); const old = c.cookie; ok(await c.post('/auth/logout')); c.cookie = old; no(await c.get('/auth/me'), 401);
  const h = await fetch(base + '/health'); assert.equal(h.status, 200); assert.match(h.headers.get('content-security-policy')!, /default-src 'self'/);
});
test('pozivi i link za lozinku važe samo jednom', async () => {
  const w = ok(await A.owner.post('/users', { name: 'Novi', email: 'novi@test.rs', role: 'WAITER', venueIds: [A.venue.id] })), t = w.link.split('/').pop();
  const w2 = ok(await A.manager.post(`/users/${w.id}/invite`)); no(await new Client().post('/auth/invite/' + t, { password: 'a' }), 410);
  const c = await join(w2.link, 'novi@test.rs'); no(await new Client().post('/auth/invite/' + w2.link.split('/').pop(), { password: 'b' }), 410);
  const r = ok(await A.manager.post(`/users/${w.id}/reset-link`)).link.split('/').pop(); ok(await new Client().post('/auth/reset/' + r, { password: 'nova' }));
  no(await c.get('/auth/me'), 401); no(await new Client().post('/auth/reset/' + r, { password: 'x' }), 410);
  const c2 = new Client(); ok(await c2.post('/auth/login', { email: 'novi@test.rs', password: 'nova' })); ok(await A.owner.put(`/users/${w.id}/active`, { active: false })); no(await c2.get('/auth/me'), 401); no(await c2.post('/auth/login', { email: 'novi@test.rs', password: 'nova' }), 401);
  no(await A.owner.post('/users', { name: 'Isti', email: 'NOVI@test.rs', role: 'WAITER', venueIds: [A.venue.id] }), 409);
});
test('prava po ulozi', async () => {
  const { waiter: w, manager: m, owner: o } = A;
  for (const p of ['/venues', '/users', '/articles', '/lists', '/groups', '/units', '/imports', '/notifications', '/company', '/admin/overview', '/admin/companies']) no(await w.get(p), 403);
  for (const p of ['/company', '/onboarding', '/admin/overview', '/admin/settings', '/admin/log']) no(await m.get(p), 403);
  for (const p of ['/admin/overview', '/admin/feedback', '/admin/analytics']) no(await o.get(p), 403);
  no(await m.post('/venues', { name: 'X' }), 403); no(await m.post('/units', { name: 'g' }), 403); no(await m.post('/users', { name: 'M', email: 'm2@test.rs', role: 'MANAGER', venueIds: [A.venue.id] }), 403);
  no(await o.post('/users', { name: 'M', email: 'm2@test.rs', role: 'OWNER', venueIds: [A.venue.id] }), 422); no(await m.put(`/users/${A.managerId}/active`, { active: false }), 403);
  no(await o.put(`/admin/companies/${A.id}/plan`, { plan: 'PAID' }), 403); no(await w.post('/counts', {}), 403); no(await admin.get('/articles'), 403);
});
test('menadžer ne vidi lokal koji mu nije dodeljen', async () => {
  const v = ok(await A.owner.post('/venues', { name: 'Drugi' })).id, l = ok(await A.owner.get('/venues')).find((x: any) => x.id === v).locations[0].id;
  assert.equal(ok(await A.manager.get('/venues')).length, 1); no(await A.manager.post(`/venues/${v}/locations`, { name: 'X' }), 404); no(await A.manager.put(`/locations/${l}`, { name: 'X' }), 404);
  no(await A.manager.post('/counts', { name: 'P', venueId: v, listId: A.list, assign: {}, start: false }), 404); no(await A.manager.post('/import', { kind: 'STOCK', venueId: v, csv: 'x' }), 404);
  const { id } = ok(await A.owner.post('/counts', { name: 'P', venueId: v, listId: A.list, assign: {}, start: false })); no(await A.manager.get('/counts/' + id), 404); no(await A.manager.post(`/counts/${id}/start`), 404);
  no(await A.owner.put(`/counts/${id}/locations/${ok(await A.owner.get('/counts/' + id)).locations[0].id}`, { userId: A.waiterId }), 422);
});
test('firma A ne može do podataka firme B', async () => {
  const b = await newCount(B), a = A.owner, g = ok(await B.owner.get('/groups'))[0].id, unit = ok(await B.owner.get('/units'))[0].id, art = B.arts[0].id, loc = B.venue.locations[0].id;
  await sync(B.waiter, B.waiterId, op(b, 'ENTRY', { articleId: art, quantity: 3 }));
  for (const c of [A.owner, A.manager]) {
    for (const p of [`/counts/${b.id}`]) no(await c.get(p), 404);
    no(await c.get(`/counts/${b.id}/export.csv`), 404); no(await c.post(`/counts/${b.id}/complete`), 404); no(await c.put(`/counts/${b.id}/comments`, { venueComment: 'x' }), 404); no(await c.put(`/counts/${b.id}/locations/${b.locations[0].id}`, { userId: A.waiterId }), 404);
    no(await c.put(`/groups/${g}`, { name: 'x' }), 404); no(await c.del(`/groups/${g}`), 404); no(await c.put(`/lists/${B.list}`, { name: 'x' }), 404); no(await c.del(`/lists/${B.list}`), 404); no(await c.put(`/lists/${A.list}/articles/${art}`, { on: true }), 404); no(await c.put(`/lists/${B.list}/articles/${A.arts[0].id}`, { on: true }), 404);
    no(await c.put(`/articles/${art}/active`, { active: false }), 404); no(await c.put(`/locations/${loc}`, { name: 'x' }), 404); no(await c.post(`/venues/${B.venue.id}/locations`, { name: 'x' }), 404);
    no(await c.put(`/users/${B.waiterId}/active`, { active: false }), 404); no(await c.put(`/users/${B.waiterId}`, { name: 'x', venueIds: [A.venue.id] }), 404); no(await c.post(`/users/${B.waiterId}/reset-link`), 404); no(await c.post(`/users/${B.waiterId}/invite`), 404);
    no(await c.post('/users', { name: 'x', email: 'x@test.rs', role: 'WAITER', venueIds: [B.venue.id] }), 404);
    no(await c.post('/articles', { name: 'x', code: 'x', unitId: unit, groupIds: [] }), 422); no(await c.post('/articles', { name: 'x', code: 'x', unitId: ok(await a.get('/units'))[0].id, groupIds: [g] }), 404); no(await c.post('/articles', { name: 'x', code: 'x', unitId: ok(await a.get('/units'))[0].id, groupIds: [], opening: { [B.venue.id]: 1 } }), 404);
    no(await c.post('/counts', { name: 'x', venueId: B.venue.id, listId: A.list, assign: {}, start: false }), 404); no(await c.post('/counts', { name: 'x', venueId: A.venue.id, listId: B.list, assign: {}, start: false }), 404); no(await c.post('/counts', { name: 'x', venueId: A.venue.id, listId: A.list, assign: { [loc]: null }, start: false }), 404);
    no(await c.post('/counts', { name: 'x', venueId: A.venue.id, listId: A.list, assign: { [A.venue.locations[0].id]: B.waiterId }, start: true }), 422);
    no(await c.post('/import', { kind: 'STOCK', venueId: B.venue.id, csv: 'x' }), 404);
  }
  no(await a.put(`/venues/${B.venue.id}`, { name: 'x' }), 404); no(await a.post(`/counts/${b.id}/lock`), 404);
  const [r] = await sync(A.waiter, A.waiterId, op(b, 'ENTRY', { articleId: art, quantity: 99 })); assert.equal(r.status, 'REJECTED'); assert.equal(r.code, 'NOT_FOUND');
  no(await A.waiter.post('/sync', { deviceId: 'd', userId: B.waiterId, ops: [] }), 403);
  assert.equal(ok(await B.owner.get('/counts/' + b.id)).entries[0].quantity, 3);
  for (const x of ok(await a.get('/articles'))) assert.ok(!B.arts.some(y => y.id === x.id)); assert.ok(!ok(await a.get('/users')).some((u: any) => u.id === B.waiterId)); assert.ok(!ok(await a.get('/counts')).some((x: any) => x.id === b.id));
  ok(await B.manager.post(`/counts/${b.id}/complete`));
});
test('ceo tok popisa sa sinhronizacijom', async () => {
  const [x, y] = A.arts; ok(await A.manager.put(`/articles/${x.id}`, { name: x.name, code: x.code, barcode: '8600001234567', unitId: x.unitId, groupIds: x.groups.map((g: any) => g.id), opening: { [A.venue.id]: 10 } }));
  ok(await A.manager.post(`/venues/${A.venue.id}/locations`, { name: 'Šank' }));
  const c = await newCount(A, false); assert.equal(c.status, 'CREATED'); assert.equal(ok(await A.waiter.get('/counts')).length, 0); assert.equal(ok(await A.waiter.get('/work')).counts.length, 0);
  assert.equal((await sync(A.waiter, A.waiterId, op(c, 'START')))[0].code, 'COUNT_CLOSED'); ok(await A.manager.post(`/counts/${c.id}/start`)); no(await A.manager.post(`/counts/${c.id}/start`), 409);
  const e = op(c, 'ENTRY', { articleId: x.id, quantity: 6.25, via: 'SCAN' });
  assert.deepEqual((await sync(A.waiter, A.waiterId, e, e)).map((r: any) => r.status), ['ACCEPTED', 'ACCEPTED']); await Promise.all([sync(A.waiter, A.waiterId, e), sync(A.waiter, A.waiterId, e)]);
  await sync(A.waiter, A.waiterId, op(c, 'ENTRY', { articleId: x.id, quantity: 7.5 }), e, op(c, 'COMMENT', { comment: 'Otvorena flaša' }), op(c, 'ENTRY', { articleId: x.id, quantity: 1, locId: c.locations[1].id }));
  let d = ok(await A.owner.get('/counts/' + c.id)); assert.deepEqual(d.entries.map((z: any) => z.quantity).sort(), [1, 7.5]); assert.equal(d.items.find((i: any) => i.id === x.id).opening, 10); assert.equal(d.locations[0].status, 'ACTIVE');
  const m = ok(await A.manager.get('/counts/' + c.id)); assert.ok(!('opening' in m.items[0]) && !('companyComment' in m)); const w = ok(await A.waiter.get('/counts/' + c.id)); assert.ok(!('opening' in w.items[0]) && !('venueComment' in w));
  // Artikal van liste: prvo se odbija, pa se dodaje samo ako postoji u katalogu.
  const nov = ok(await A.manager.post('/articles', { name: 'Novo piće', code: 'N1', unitId: x.unitId, groupIds: [] })).id;
  assert.deepEqual((await sync(A.waiter, A.waiterId, op(c, 'ENTRY', { articleId: nov, quantity: 1 }), op(c, 'ADD_ITEM', { articleId: nov }), op(c, 'ADD_ITEM', { articleId: nov }), op(c, 'ENTRY', { articleId: nov, quantity: 2 }), op(c, 'ADD_ITEM', { articleId: B.arts[0].id }))).map((r: any) => r.code ?? r.status), ['NOT_ON_LIST', 'ACCEPTED', 'ACCEPTED', 'ACCEPTED', 'ARTICLE_UNKNOWN']);
  assert.equal((await sync(A.waiter, A.waiterId, op(c, 'ENTRY', { articleId: x.id, quantity: -1 }), { opId: 'x' }))[0].code, 'VALIDATION');
  await sync(A.waiter, A.waiterId, op(c, 'DONE')); assert.equal((await sync(A.waiter, A.waiterId, op(c, 'ENTRY', { articleId: y.id, quantity: 1 })))[0].code, 'LOCATION_DONE'); await sync(A.waiter, A.waiterId, op(c, 'REOPEN'), op(c, 'ENTRY', { articleId: y.id, quantity: 0 }), op(c, 'DONE'));
  // Dodela drugoj osobi: raniji unosi ostaju, a zakasneli unos se odbija i može ponovo da se pošalje.
  const late = op(c, 'ENTRY', { articleId: y.id, quantity: 4, locId: c.locations[1].id }); ok(await A.manager.put(`/counts/${c.id}/locations/${c.locations[1].id}`, { userId: A.managerId })); assert.equal((await sync(A.waiter, A.waiterId, late))[0].code, 'NOT_ASSIGNED'); assert.equal(ok(await A.waiter.get('/counts/' + c.id)).locations.length, 1);
  ok(await A.manager.put(`/counts/${c.id}/locations/${c.locations[1].id}`, { userId: A.waiterId })); assert.equal((await sync(A.waiter, A.waiterId, late))[0].status, 'ACCEPTED');
  ok(await A.manager.put(`/counts/${c.id}/comments`, { venueComment: 'Uredno', companyComment: 'ne sme' })); assert.equal(ok(await A.owner.get('/counts/' + c.id)).companyComment, '');
  no(await A.manager.get(`/counts/${c.id}/export.csv`), 409); ok(await A.manager.post(`/counts/${c.id}/complete`)); assert.equal((await sync(A.waiter, A.waiterId, op(c, 'ENTRY', { articleId: x.id, quantity: 1 })))[0].code, 'COUNT_CLOSED');
  assert.equal(ok(await A.owner.get('/notifications'))[0].title, 'Popis je završen');
  // Kasnija izmena kataloga ne menja istoriju.
  ok(await A.manager.put(`/articles/${x.id}`, { name: 'Drugo ime', code: x.code, barcode: '8600001234567', unitId: x.unitId, groupIds: [] })); d = ok(await A.owner.get('/counts/' + c.id)); assert.equal(d.items.find((i: any) => i.id === x.id).name, x.name);
  const csv = await A.manager.get(`/counts/${c.id}/export.csv`); assert.match(csv.text.replace('\ufeff', '').split('\r\n')[0], /^Šifra;Barkod;Naziv;Jedinica mere;Količina;Datum;Lokal;Lokacija;Popisivač$/); assert.match(csv.text, /;7,5;/); assert.equal(csv.text.trim().split('\r\n').length, 6);
  const pdf = await A.owner.get(`/counts/${c.id}/export.pdf`); assert.equal(pdf.status, 200); assert.ok(pdf.text.startsWith('%PDF')); no(await A.waiter.get(`/counts/${c.id}/export.csv`), 403);
  no(await A.manager.post(`/counts/${c.id}/lock`), 403); ok(await A.owner.post(`/counts/${c.id}/lock`)); no(await A.owner.put(`/counts/${c.id}/comments`, { venueComment: 'x' }), 409); ok(await admin.get(`/counts/${c.id}/export.csv`));
});
test('uvoz iz CSV-a', async () => {
  const head = 'Šifra;Naziv;Jedinica mere;Količina;Barkod;Grupa\n', o = A.owner, V = A.venue.id;
  no(await o.post('/import/preview', { kind: 'STOCK', csv: 'Šifra;Naziv\n1;x' }), 422, 'CSV_COLUMNS');
  const badCsv = head + 'C1;Prvo;kom;6,25;;\nC1;Duplo;kom;1;;\nC2;Treće;pakla;1;;\nC3;Četvrto;kom;abc;;\n'; assert.equal(ok(await o.post('/import/preview', { kind: 'STOCK', csv: badCsv })).errors, 3); no(await o.post('/import', { kind: 'STOCK', venueId: V, csv: badCsv }), 422, 'CSV_ERRORS'); assert.ok(!ok(await o.get('/articles')).some((a: any) => a.code === 'C1'));
  const good = head + 'C1;Prvo;kom;6,25;;Nova grupa\nC2;"Drugo; sa znakom";ML;0;8601111111111;\n'; assert.deepEqual([ok(await o.post('/import', { kind: 'STOCK', venueId: V, csv: good })).created, ok(await o.post('/import', { kind: 'LIST', csv: good })).existing], [2, 2]);
  const a = ok(await o.get('/articles')).find((x: any) => x.code === 'C1'); assert.equal(a.opening[V], 6.25); assert.equal(a.groups[0].name, 'Nova grupa'); const l = ok(await o.get('/lists')).find((x: any) => x.name.startsWith('Uvoz')); assert.equal(l.articleIds.length, 2); ok(await o.post('/import', { kind: 'LIST', csv: good }));
});
test('grupe se brišu tek posle prebacivanja', async () => {
  const [g, h] = ok(await A.owner.get('/groups')).filter((x: any) => x.used); no(await A.owner.del(`/groups/${g.id}`), 409, 'GROUP_IN_USE'); ok(await A.owner.del(`/groups/${g.id}`, { moveTo: h.id })); assert.ok(ok(await A.owner.get('/groups')).find((x: any) => x.id === h.id).used >= Math.max(g.used, h.used));
});
test('besplatni popisi i raspored artikala', async () => {
  const loc = A.venue.locations[0].id; no(await A.owner.get(`/locations/${loc}/articles`), 403, 'FEATURE_LOCKED');
  ok(await admin.put('/admin/settings', { freeCounts: 1, mode: 'COUNTS', counts: 1, months: 6 })); const v = ok(await A.owner.get('/venues'))[0];
  no(await A.owner.post('/counts', { name: 'x', venueId: v.id, listId: A.list, assign: {}, start: false }), 402, 'TRIAL_USED'); assert.equal(ok(await A.owner.get('/auth/me')).layout, false);
  ok(await admin.put(`/admin/companies/${A.id}/plan`, { plan: 'PAID' })); assert.equal(ok(await A.owner.get('/auth/me')).layout, true); ok(await A.owner.get('/auth/me'));
  assert.equal(ok(await A.owner.get('/notifications')).filter((n: any) => n.title === 'Dostupan je raspored artikala').length, 1); no(await A.manager.get(`/locations/${loc}/articles`), 403);
  ok(await A.owner.put(`/locations/${loc}/articles/${A.arts[0].id}`, { on: true })); no(await A.owner.put(`/locations/${loc}/articles/${B.arts[0].id}`, { on: true }), 404); no(await A.owner.put(`/locations/${B.venue.locations[0].id}/articles/${A.arts[0].id}`, { on: true }), 404);
  await newCount(A); assert.ok(ok(await A.waiter.get('/work')).counts[0].locations.some((l: any) => l.assigned[0] === A.arts[0].id));
});
test('super admin: pregledi rade', async () => {
  for (const p of ['/admin/overview', '/admin/companies', '/admin/companies/' + A.id, '/admin/settings', '/admin/analytics', '/admin/feedback', '/admin/log']) ok(await admin.get(p));
  ok(await A.waiter.post('/feedback', { text: 'Radi odlično' })); assert.equal(ok(await admin.get('/admin/feedback'))[0].text, 'Radi odlično'); no(await admin.post('/admin/companies', { name: 'x', ownerName: 'x', email: 'va@test.rs' }), 409);
  const own = ok(await admin.get('/admin/companies/' + A.id)).people.find((p: any) => p.role === 'OWNER'); assert.match(ok(await admin.post(`/admin/users/${own.id}/link`)).link, /nova-lozinka/);
});
