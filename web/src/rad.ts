// Rad bez interneta: svaki unos se prvo upiše u telefon, pa se šalje čim ima veze.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { useSyncExternalStore } from 'react';
import { ApiError, get, Offline, post } from './api';
import { novId } from './util';

export interface Stavka { id: string; code: string; name: string; barcode: string | null; unit: string }
export interface Unos { q: number; comment: string; at: string; sync: boolean }
export interface Lok { id: string; name: string; status: 'WAITING' | 'ACTIVE' | 'DONE'; comment: string; mine: boolean; userName: string | null; assigned: string[]; unosi: Map<string, Unos> }
export interface RadPopis { id: string; name: string; venueName: string; createdAt: string; locations: Lok[]; items: Stavka[] }
interface Paket { counts: (Omit<RadPopis, 'locations'> & { locations: Omit<Lok, 'unosi'>[]; entries: { locId: string; articleId: string; quantity: number; comment: string; at: string }[] })[]; catalog: Stavka[] }
export type Nacin = 'SCAN' | 'SEARCH' | 'VOICE' | 'LIST';
export interface Op { opId: string; type: 'START' | 'ENTRY' | 'ADD_ITEM' | 'COMMENT' | 'DONE' | 'REOPEN'; countId: string; locId: string; articleId?: string; quantity?: number; comment?: string; at: string; via?: Nacin }
/** PENDING čeka slanje, SENT je poslat ali još nije u preuzetom stanju, REJECTED server nije prihvatio. */
export interface Red { seq?: number; userId: string; op: Op; state: 'PENDING' | 'SENT' | 'REJECTED'; message?: string; label: string; unit?: string }
interface Baza extends DBSchema { ops: { key: number; value: Red; indexes: { user: string } }; kv: { key: string; value: any } }

let db: Promise<IDBPDatabase<Baza>> | null = null;
const baza = () => db ??= openDB<Baza>('popis', 1, { upgrade(d) { d.createObjectStore('ops', { keyPath: 'seq', autoIncrement: true }).createIndex('user', 'userId'); d.createObjectStore('kv'); } }).catch(e => { db = null; throw e; });
export const kvGet = async <T>(k: string): Promise<T | undefined> => (await baza()).get('kv', k);
export const kvSet = async (k: string, v: unknown) => { await (await baza()).put('kv', v, k); };
export const kvDel = async (k: string) => { await (await baza()).delete('kv', k); };

export interface Stanje { spremno: boolean; veza: boolean; salje: boolean; greska: string; popisi: RadPopis[]; katalog: Stavka[]; redovi: Red[] }
let S: Stanje = { spremno: false, veza: navigator.onLine, salje: false, greska: '', popisi: [], katalog: [], redovi: [] };
let paket: Paket = { counts: [], catalog: [] }, ko = '', osvezava: Promise<void> | null = null, slanje: Promise<number> | null = null;
const slusaoci = new Set<() => void>();
const set = (x: Partial<Stanje>) => { S = { ...S, ...x }; slusaoci.forEach(f => f()); };
export const useRad = () => useSyncExternalStore(f => { slusaoci.add(f); return () => slusaoci.delete(f); }, () => S);
export const veza = (v: boolean) => { if (v !== S.veza) set({ veza: v }); };
export const naCekanju = (s: Stanje) => s.redovi.filter(r => r.state === 'PENDING').length;
export const odbijeni = (s: Stanje) => s.redovi.filter(r => r.state === 'REJECTED');

/** Stanje sa servera preko kog su primenjeni unosi iz telefona. */
export function slozi(p: Paket, redovi: Red[]): RadPopis[] {
  const out: RadPopis[] = p.counts.map(({ entries, ...c }) => ({ ...c, items: [...c.items], locations: c.locations.map(l => ({ ...l, unosi: new Map(entries.filter(e => e.locId === l.id).sort((a, b) => a.at.localeCompare(b.at)).map(e => [e.articleId, { q: e.quantity, comment: e.comment, at: e.at, sync: true }])) })) }));
  for (const { op: o, state } of redovi) {
    if (state === 'REJECTED') continue;
    const c = out.find(x => x.id === o.countId), l = c?.locations.find(x => x.id === o.locId);
    if (!c || !l) continue;
    if (o.type === 'DONE') l.status = 'DONE';
    else if (o.type === 'COMMENT') l.comment = o.comment ?? '';
    else if (o.type === 'ADD_ITEM') { const a = p.catalog.find(x => x.id === o.articleId); if (a && !c.items.some(x => x.id === a.id)) c.items.push(a); }
    else { if (o.type === 'REOPEN' || l.status === 'WAITING') l.status = 'ACTIVE'; if (o.type === 'ENTRY') { l.unosi.delete(o.articleId!); l.unosi.set(o.articleId!, { q: o.quantity!, comment: o.comment ?? '', at: o.at, sync: state === 'SENT' }); } }
  }
  return out;
}
const prikazi = (redovi = S.redovi, x: Partial<Stanje> = {}) => set({ redovi, popisi: slozi(paket, redovi), katalog: paket.catalog, ...x });
const ucitaj = async () => (await (await baza()).getAllFromIndex('ops', 'user', ko)).sort((a, b) => a.seq! - b.seq!);

export async function pokreni(userId: string) {
  if (ko === userId) return;
  ko = userId; paket = await kvGet<Paket>('rad:' + userId).catch(() => undefined) ?? { counts: [], catalog: [] };
  if (ko !== userId) return;
  prikazi(await ucitaj().catch(() => []), { spremno: false });
  void navigator.storage?.persist?.().catch(() => { });
  await sinhronizuj().catch(() => { });
  set({ spremno: true });
}
export function zaustavi() { ko = ''; paket = { counts: [], catalog: [] }; set({ spremno: false, popisi: [], katalog: [], redovi: [], greska: '' }); }

/** Prvo čuva u telefon. Tek kad je upis uspeo, unos se prikazuje i šalje. */
export async function zapisi(o: Omit<Op, 'opId' | 'at'>, label: string, unit?: string) {
  const r: Red = { userId: ko, op: { ...o, opId: novId(), at: new Date().toISOString() }, state: 'PENDING', label, unit };
  try { r.seq = await (await baza()).add('ops', r); } catch { throw new Error('Unos nije sačuvan. Oslobodi prostor na telefonu i pokušaj ponovo.'); }
  prikazi([...S.redovi, r]);
  void sinhronizuj().catch(() => { });
}
export async function ponovo(r: Red) { const { message, ...x } = r; await (await baza()).put('ops', { ...x, state: 'PENDING' }); prikazi(await ucitaj()); await sinhronizuj(); }
export async function obrisi(r: Red) { await (await baza()).delete('ops', r.seq!); prikazi(await ucitaj()); }

export function osvezi(): Promise<void> {
  return osvezava ??= (async () => {
    const u = ko; if (!u) return;
    const gotovi = (await ucitaj()).filter(r => r.state === 'SENT').map(r => r.seq!), p = await get<Paket>('/work');
    if (u !== ko) return;
    // Poslati unosi se uklanjaju iz telefona tek kad je sačuvano stanje sa servera koje ih sadrži.
    const t = (await baza()).transaction(['ops', 'kv'], 'readwrite'); void t.objectStore('kv').put(p, 'rad:' + u); for (const s of gotovi) void t.objectStore('ops').delete(s); await t.done;
    paket = p; prikazi(await ucitaj());
  })().finally(() => { osvezava = null; });
}
async function posalji() {
  const u = ko, uredjaj = await kvGet<string>('uredjaj') ?? novId(); await kvSet('uredjaj', uredjaj);
  let n = 0;
  for (; ;) {
    const deo = (await ucitaj()).filter(r => r.state === 'PENDING').slice(0, 100);
    if (!deo.length || u !== ko) break;
    const { results } = await post<{ results: { opId: string; status: string; message?: string }[] }>('/sync', { deviceId: uredjaj, userId: u, ops: deo.map(r => r.op) }), t = (await baza()).transaction('ops', 'readwrite');
    let obradjeno = 0;
    for (const r of deo) { const x = results.find(y => y.opId === r.op.opId); if (!x) continue; obradjeno++; const ok = x.status === 'ACCEPTED'; if (ok) n++; void t.store.put({ ...r, state: ok ? 'SENT' : 'REJECTED', message: ok ? undefined : x.message }); }
    await t.done; prikazi(await ucitaj());
    if (!obradjeno) break;
  }
  await osvezava?.catch(() => { }); await osvezi();
  return n;
}
/** Vraća broj poslatih unosa. Istovremeni pozivi dele isto slanje. */
export function sinhronizuj(): Promise<number> {
  if (!ko) return Promise.resolve(0);
  return slanje ??= (async () => {
    set({ salje: true });
    try { const n = navigator.locks ? await navigator.locks.request('popis-slanje', posalji) as number : await posalji(); set({ greska: '' }); return n; }
    catch (e) { set({ greska: e instanceof Offline ? '' : e instanceof ApiError ? e.message : 'Slanje nije uspelo. Unosi su sačuvani na telefonu.' }); throw e; }
  })().finally(() => { slanje = null; set({ salje: false }); if (S.veza && !S.greska && naCekanju(S)) setTimeout(() => void sinhronizuj().catch(() => { }), 300); });
}
addEventListener('online', () => void sinhronizuj().catch(() => { }));
addEventListener('offline', () => veza(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden && ko) void sinhronizuj().catch(() => { }); });
let krug = 0;
setInterval(() => { krug++; if (!document.hidden && ko && (naCekanju(S) || !S.veza || krug % 4 === 0)) void sinhronizuj().catch(() => { }); }, 15000);
