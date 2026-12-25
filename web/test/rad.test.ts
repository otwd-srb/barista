import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as any, def = (k: string, v: unknown) => Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
def('navigator', { onLine: true }); def('addEventListener', () => { }); def('document', { hidden: false, addEventListener: () => { } }); def('setInterval', () => 0);

/** Mali server: pamti primljene opId i vraća stanje, kao prava aplikacija. */
const s = { net: true, izgubiOdgovor: false, odbij: '', primljeno: new Map<string, any>(), poziva: 0 };
const odg = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
def('fetch', async (u: string, o: any) => {
  if (!s.net) throw new TypeError('mreža');
  if (u.endsWith('/work')) return odg({ counts: [{ id: 'c', name: 'P', venueName: 'L', createdAt: '', items: [{ id: 'a', name: 'A', unit: 'kom' }], locations: [{ id: 'l', name: 'Šank', status: 'ACTIVE', comment: '', mine: true, userName: 'K', assigned: [] }], entries: [...s.primljeno.values()].filter(x => x.type === 'ENTRY').map(x => ({ locId: 'l', articleId: x.articleId, quantity: x.quantity, comment: '', at: x.at })).slice(-1) }], catalog: [] });
  s.poziva++; const { ops } = JSON.parse(o.body);
  const results = ops.map((x: any) => s.odbij ? { opId: x.opId, status: 'REJECTED', message: s.odbij } : (s.primljeno.has(x.opId) || s.primljeno.set(x.opId, x), { opId: x.opId, status: 'ACCEPTED' }));
  if (s.izgubiOdgovor) { s.izgubiOdgovor = false; throw new TypeError('prekid'); }
  return odg({ results });
});
const R = await import('../src/rad.ts'), { hooks } = await import('../src/api.ts');
hooks(R.veza, () => { });
const { openDB } = await import('idb'), uBazi = async () => (await openDB('popis', 1)).getAll('ops');
const unos = (q: number) => R.zapisi({ type: 'ENTRY', countId: 'c', locId: 'l', articleId: 'a', quantity: q }, 'A', 'kom'), cekaj = async () => { for (let i = 0; i < 5; i++) { await R.sinhronizuj().catch(() => { }); await new Promise(r => setTimeout(r, 5)); } };

test('unos bez interneta ostaje u telefonu i šalje se kada se veza vrati', async () => {
  await R.pokreni('u1'); s.net = false; await unos(6.25); await cekaj();
  assert.equal((await uBazi())[0].state, 'PENDING'); assert.equal(s.primljeno.size, 0);
  s.net = true; await cekaj(); assert.equal(s.primljeno.size, 1); assert.equal((await uBazi()).length, 0);
});
test('izgubljen odgovor servera ne pravi dupli unos i ne gubi podatak', async () => {
  s.izgubiOdgovor = true; const pre = s.primljeno.size; await unos(7); await cekaj();
  assert.equal(s.primljeno.size, pre + 1); assert.equal((await uBazi()).length, 0);
});
test('odbijen unos ostaje sačuvan i može ponovo da se pošalje', async () => {
  s.odbij = 'Popis je već završen.'; await unos(9); await cekaj();
  const [r] = await uBazi(); assert.equal(r.state, 'REJECTED'); assert.equal(r.op.quantity, 9); assert.equal(r.message, s.odbij);
  s.odbij = ''; await R.ponovo(r); await cekaj(); assert.equal((await uBazi()).length, 0); assert.equal([...s.primljeno.values()].at(-1).quantity, 9);
});
test('unosi jednog korisnika ne šalju se pod drugim', async () => {
  s.net = false; await unos(3); await cekaj(); R.zaustavi(); s.net = true; const pre = s.primljeno.size;
  await R.pokreni('u2'); await cekaj(); assert.equal(s.primljeno.size, pre); assert.equal((await uBazi()).length, 1);
  R.zaustavi(); await R.pokreni('u1'); await cekaj(); assert.equal(s.primljeno.size, pre + 1);
});
test('poslednji unos zamenjuje raniji, odbijeni se ne prikazuje kao količina', () => {
  const p: any = { counts: [{ id: 'c', items: [], locations: [{ id: 'l', status: 'WAITING', comment: '' }], entries: [{ locId: 'l', articleId: 'a', quantity: 1, comment: '', at: '1' }] }], catalog: [] }, red = (q: number, state: string): any => ({ state, op: { type: 'ENTRY', countId: 'c', locId: 'l', articleId: 'a', quantity: q, at: '2' } });
  const l = R.slozi(p, [red(5, 'PENDING'), red(8, 'SENT'), red(99, 'REJECTED')])[0].locations[0]; assert.equal(l.unosi.get('a')!.q, 8); assert.equal(l.status, 'ACTIVE');
});
test('pretraga bez kvačica, po izgovoru i po barkodu', async () => {
  const { nadji, poBarkodu, ubroj } = await import('../src/util.ts'), L = [{ name: "Jack Daniel's 0,7 l", code: '1', barcode: '0012345678905' }, { name: 'Šljivovica', code: '2', barcode: null }];
  assert.equal(nadji(L, 'džek danijels')[0].code, '1'); assert.equal(nadji(L, 'Шљивовица')[0].code, '2'); assert.equal(nadji(L, 'sljiv')[0].code, '2'); assert.equal(nadji(L, 'nema toga').length, 0); assert.equal(poBarkodu(L, '012345678905')!.code, '1'); assert.equal(ubroj('6,25'), 6.25); assert.equal(ubroj('6,2511'), null); assert.equal(ubroj('-1'), null);
});
