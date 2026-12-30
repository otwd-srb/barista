import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, get } from './api';
import { mn } from './util';
import { naCekanju, odbijeni, useRad } from './rad';

const IK = {
  popis: 'M9 4h6v3H9zM9 5H6v16h12V5h-3M9 12l2 2 4-4', sat: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2', osoba: 'M12 4a4 4 0 1 0 .01 0M4 21c0-5 4-7 8-7s8 2 8 7', kuca: 'M3 11l9-8 9 8M5 10v11h14V10M10 21v-6h4v6', flasa: 'M10 2h4v5c0 3 3 3 3 7v8H7v-8c0-4 3-4 3-7zM7 15h10', lista: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01', lokal: 'M4 10v11h16V10M2 10l2-6h16l2 6zM10 21v-6h4v6', ljudi: 'M9 4a4 4 0 1 0 .01 0M2 21c0-5 3-7 7-7s7 2 7 7M16 4a4 4 0 0 1 0 8M22 21c0-4-2-6-4-6.500', mreza: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', kofer: 'M3 7h18v13H3zM9 7V4h6v3M3 13h18', jos: 'M5 12h.01M12 12h.01M19 12h.01', graf: 'M4 20V10M10 20V4M16 20v-7M21 20H3', poruka: 'M4 4h16v12H9l-5 5z', levo: 'M15 5l-7 7 7 7', desno: 'M9 5l7 7-7 7',
  nema: 'M3 3l18 18M8.500 16a5 5 0 0 1 6 0M5 12a10 10 0 0 1 4-2.500M12 20h.01M15 9.500A10 10 0 0 1 19 12M2 8a15 15 0 0 1 4-2.500M11 5a15 15 0 0 1 11 3', veza: 'M8.500 16a5 5 0 0 1 7 0M5 12a10 10 0 0 1 14 0M2 8a15 15 0 0 1 20 0M12 20h.01', tema: 'M12 3a9 9 0 1 0 .01 0M12 3v18M12 8l6-2M12 13h9M12 18l6 0', krug: 'M4 12a8 8 0 1 0 3-6.200L4 8M4 3v5h5', sken: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8v8M12 8v8M16 8v8', lupa: 'M11 4a7 7 0 1 0 .01 0M16 16l5 5', mik: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11a7 7 0 0 0 14 0M12 18v3', ok: 'M5 12l5 5 9-10', kljuc: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3', upoz: 'M12 3l10 18H2zM12 10v4M12 17.500h.01', plus: 'M12 5v14M5 12h14', zvono: 'M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4', stampa: 'M7 8V3h10v5M7 17H3V8h18v9h-4M7 14h10v7H7z', uvoz: 'M12 3v12M7 10l5 5 5-5M4 20h16', link: 'M9 15l6-6M10 7l2-2a4 4 0 0 1 6 6l-2 2M14 17l-2 2a4 4 0 0 1-6-6l2-2', tacka: 'M12 9a3 3 0 1 0 .01 0', svetlo: 'M13 2L5 14h6l-1 8 8-12h-6z'
};
export type Ikona = keyof typeof IK;
export const Ik = ({ n }: { n: Ikona }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={IK[n]} /></svg>;

/* ---------- korisnik ---------- */
export type Uloga = 'SUPER_ADMIN' | 'OWNER' | 'MANAGER' | 'WAITER';
export interface Ja { id: string; name: string; email: string; role: Uloga; mailOn: boolean; venues: { id: string; name: string }[]; unread: number; layout: boolean; company: { id: string; name: string; onboarded: boolean; plan?: 'TRIAL' | 'PAID'; completed?: number; freeCounts?: number; trialUsed: boolean } }
export const JaCtx = createContext<{ ja: Ja; osveziJa: () => Promise<void>; odjavi: () => Promise<void> }>(null!);
export const useJa = () => useContext(JaCtx);
export const ULOGE: Record<Uloga, string> = { SUPER_ADMIN: 'Super admin', OWNER: 'Vlasnik', MANAGER: 'Menadžer', WAITER: 'Konobar' };
export interface Osoba { id: string; name: string; email: string; role: Uloga; status: 'INVITED' | 'ACTIVE' | 'DEACTIVATED'; venues: { id: string; name: string }[] }

/** Četvrti podatak: 1 = na telefonu ide u „Još“, 2 = samo na telefonu. */
type Stavka = [string, string, Ikona, (1 | 2)?];
export const NAV: Record<Uloga, Stavka[]> = {
  WAITER: [['/', 'Popis', 'popis'], ['/istorija', 'Istorija', 'sat'], ['/nalog', 'Nalog', 'osoba']],
  MANAGER: [['/', 'Pregled', 'kuca'], ['/popisi', 'Popisi', 'popis'], ['/artikli', 'Artikli', 'flasa'], ['/liste', 'Popisne liste', 'lista', 1], ['/lokali', 'Lokali', 'lokal', 1], ['/korisnici', 'Korisnici', 'ljudi', 1], ['/nalog', 'Nalog', 'osoba', 1], ['/jos', 'Još', 'jos', 2]],
  OWNER: [['/', 'Pregled', 'kuca'], ['/popisi', 'Popisi', 'popis'], ['/artikli', 'Artikli', 'flasa'], ['/liste', 'Popisne liste', 'lista', 1], ['/lokali', 'Lokali', 'lokal', 1], ['/korisnici', 'Korisnici', 'ljudi', 1], ['/raspored', 'Raspored artikala', 'mreza', 1], ['/firma', 'Firma', 'kofer', 1], ['/nalog', 'Nalog', 'osoba', 1], ['/jos', 'Još', 'jos', 2]],
  SUPER_ADMIN: [['/', 'Pregled', 'kuca'], ['/firme', 'Firme', 'kofer'], ['/analitika', 'Analitika', 'graf'], ['/utisci', 'Utisci', 'poruka', 1], ['/dnevnik', 'Dnevnik i greške', 'sat', 1], ['/podesavanja', 'Podešavanja', 'mreza', 1], ['/nalog', 'Nalog', 'osoba', 1], ['/jos', 'Još', 'jos', 2]]
};
const RODITELJ: [string, string][] = [['/rad', '/popisi'], ['/grupe', '/artikli'], ['/jedinice', '/artikli'], ['/uvoz', '/artikli'], ['/lozinka', '/nalog'], ['/utisak', '/nalog']];
export const meni = (ja: Ja) => NAV[ja.role].filter(n => n[0] !== '/raspored' || ja.layout);

export function useNazad() {
  const go = useNavigate(), { pathname } = useLocation();
  return useCallback(() => { if (history.state?.idx > 0) go(-1); else go(RODITELJ.find(r => pathname.startsWith(r[0]))?.[1] ?? '/' + (pathname.split('/').length > 2 ? pathname.split('/')[1] : ''), { replace: true }); }, [go, pathname]);
}

/** Okvir ekrana: meni sa strane na računaru, dole na telefonu. */
export function Strana({ n, d, foot, uz, bez, children }: { n?: string; d?: ReactNode; foot?: ReactNode; uz?: boolean; bez?: boolean; children: ReactNode }) {
  const { ja } = useJa(), rad = useRad(), { pathname } = useLocation(), nazad = useNazad(), m = meni(ja), koren = m.some(x => x[0] === pathname);
  const put = RODITELJ.find(r => pathname.startsWith(r[0]))?.[1] ?? '/' + pathname.split('/')[1], uJos = m.some(x => x[0] === put && x[3] === 1);
  const cur = (x: Stavka, tel?: boolean) => x[0] === (tel && uJos ? '/jos' : put) || (ja.role === 'WAITER' && x[0] === '/' && pathname.startsWith('/rad')) ? 'page' as const : undefined;
  const ceka = naCekanju(rad), no = odbijeni(rad).length;
  useEffect(() => { document.title = n ? n + ', Barelo' : 'Barelo'; }, [n]);
  return <div id="app">
    <nav className="side" aria-label="Glavni meni"><div className="nm"><b>Barelo</b><span>{ja.role === 'SUPER_ADMIN' ? 'Super admin' : ja.company.name}</span></div>{m.filter(x => x[3] !== 2).map(x => <Link key={x[0]} to={x[0]} aria-current={cur(x)}><Ik n={x[2]} />{x[1]}</Link>)}</nav>
    <main className={'main' + (uz ? ' nar' : '')}>
      {!rad.veza && <div className="off" role="status"><Ik n="nema" />Bez interneta. {ceka ? `${ceka} ${mn(ceka, 'unos čeka', 'unosa čekaju', 'unosa čeka')} slanje.` : ja.role === 'WAITER' || pathname.startsWith('/rad') ? 'Možeš normalno da radiš.' : 'Podaci možda nisu najnoviji.'}</div>}
      {no > 0 && pathname !== '/sinhronizacija' && <Link className="off" style={{ background: 'var(--badb)', color: 'var(--bad)' }} to="/sinhronizacija"><Ik n="upoz" />{no} {mn(no, 'unos nije prihvaćen', 'unosa nisu prihvaćena', 'unosa nije prihvaćeno')}. Pogledaj</Link>}
      {n && <div className="top">{koren ? null : <button className="ib back" onClick={nazad} aria-label="Nazad"><Ik n="levo" /></button>}<h1>{n}</h1>{d}</div>}
      <div className="body">{children}</div>
      {foot && <div className="foot">{foot}</div>}
      {!bez && <nav className="nav" aria-label="Meni">{m.filter(x => x[3] !== 1).map(x => <Link key={x[0]} to={x[0]} aria-current={cur(x, true)}><Ik n={x[2]} />{x[1]}</Link>)}</nav>}
    </main></div>;
}

/* ---------- sitni delovi ---------- */
export function Dugme({ k = '', i, to, on, children, ...o }: { k?: string; i?: Ikona; to?: string; on?: () => unknown; children: ReactNode; disabled?: boolean; form?: string; type?: 'submit' | 'button'; 'aria-label'?: string; 'aria-pressed'?: boolean }) {
  const [radi, setRadi] = useState(false), s = <>{i && <Ik n={i} />}{children}</>;
  if (to) return <Link className={'btn ' + k} to={to}>{s}</Link>;
  const klik = on && (async () => { const p = on(); if (p instanceof Promise) { setRadi(true); try { await p; } catch (e) { poruka((e as Error).message); } finally { setRadi(false); } } });
  return <button className={'btn ' + k} type={o.type ?? (on ? 'button' : 'submit')} {...o} disabled={o.disabled || radi} aria-busy={radi} onClick={klik}>{s}</button>;
}
export const ST: Record<string, [string, Ikona, string]> = { CREATED: ['', 'tacka', 'Kreiran'], IN_PROGRESS: ['blue', 'sat', 'U toku'], COMPLETED: ['ok', 'ok', 'Završen'], LOCKED: ['', 'kljuc', 'Zaključan'], WAITING: ['', 'tacka', 'Čeka'], ACTIVE_LOC: ['blue', 'sat', 'U toku'], DONE: ['ok', 'ok', 'Završeno'], ACTIVE: ['ok', 'ok', 'Aktivan'], INVITED: ['warn', 'sat', 'Pozvan'], DEACTIVATED: ['', 'nema', 'Deaktiviran'] };
export const St = ({ s, lok }: { s: string; lok?: boolean }) => { const x = ST[lok && s === 'ACTIVE' ? 'ACTIVE_LOC' : s]; return <span className={'st ' + x[0]}><Ik n={x[1]} />{x[2]}</span>; };
export const Nota = ({ k = '', i = 'upoz', children }: { k?: string; i?: Ikona; children: ReactNode }) => <div className={'note ' + k}><Ik n={i} /><div>{children}</div></div>;
export const Prazno = ({ i, n, children }: { i: Ikona; n: string; children?: ReactNode }) => <div className="empty"><Ik n={i} /><h2>{n}</h2>{children}</div>;
export const Pruga = ({ a, b }: { a: number; b: number }) => <div className="pr" role="img" aria-label={`${a} od ${b}`}><i style={{ width: b ? Math.min(100, a / b * 100) + '%' : 0 }} /></div>;
export const Tabovi = <T extends string>({ o, v, on }: { o: readonly (T | [T, string])[]; v: T; on: (x: T) => void }) => <div className="tabs" role="group">{o.map(x => { const [k, t] = Array.isArray(x) ? x : [x, x]; return <button key={k} type="button" aria-pressed={k === v} onClick={() => on(k)}>{t}</button>; })}</div>;
export function Li({ b, s, to, on, children, prvo }: { b: ReactNode; s?: ReactNode; to?: string; on?: () => void; children?: ReactNode; prvo?: ReactNode }) {
  const x = <>{prvo}<span className="t"><b>{b}</b>{s ? <small>{s}</small> : null}</span>{children}</>;
  return to ? <Link className="li" to={to}>{x}</Link> : on ? <button type="button" className="li" onClick={on}>{x}</button> : <div className="li">{x}</div>;
}
export const Kol = ({ q, jm }: { q: string; jm: string }) => <span className="q">{q} <small>{jm}</small></span>;
export const Prekidac = ({ on, set, children }: { on: boolean; set: () => unknown; children: ReactNode }) => <button type="button" className="sw" role="switch" aria-checked={on} onClick={() => { void Promise.resolve(set()).catch(e => poruka(e.message)); }}><span className="t">{children}</span><i /></button>;

interface PoljeP { l: string; v: string; set: (v: string) => void; err?: string; h?: string; op?: boolean; full?: boolean; type?: string; mode?: 'decimal' | 'numeric' | 'email' | 'tel'; auto?: string; red?: number; disabled?: boolean; fokus?: boolean }
export function Polje({ l, v, set, err, h, op, full, type = 'text', mode, auto = 'off', red, disabled, fokus }: PoljeP) {
  const id = useId(), o = { className: 'in', id, value: v, disabled, autoFocus: fokus, 'aria-invalid': !!err, 'aria-describedby': err || h ? id + 'o' : undefined, onChange: (e: { target: { value: string } }) => set(e.target.value) };
  return <label className={'f' + (full ? ' full' : '')} htmlFor={id}><span>{l}{op ? '' : ' *'}</span>{red ? <textarea {...o} rows={red} /> : <input {...o} type={type} inputMode={mode} autoComplete={auto} autoCapitalize={type === 'email' ? 'none' : undefined} />}{err ? <span className="err" id={id + 'o'}>{err}</span> : h ? <small id={id + 'o'}>{h}</small> : null}</label>;
}
export const Izbor = ({ l, v, set, o, err }: { l: string; v: string; set: (v: string) => void; o: [string, string][]; err?: string }) => <label className="f"><span>{l}</span><select className="in" value={v} onChange={e => set(e.target.value)}>{o.map(x => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select>{err && <span className="err">{err}</span>}</label>;
export const Pretraga = ({ v, set, ph, children }: { v: string; set: (v: string) => void; ph: string; children?: ReactNode }) => <div className={'srch' + (children ? ' v' : '')}><Ik n="lupa" /><input className="in" type="search" value={v} onChange={e => set(e.target.value)} placeholder={ph} aria-label={ph} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />{children}</div>;

/* ---------- poruka na dnu ---------- */
let javi: (t: string) => void = () => { };
export const poruka = (t: string) => javi(t);
export function Poruke() {
  const [t, set] = useState(''), tm = useRef(0);
  useEffect(() => { javi = x => { set(x); clearTimeout(tm.current); tm.current = window.setTimeout(() => set(''), 3200); }; }, []);
  return <div id="toast" role="status" aria-live="polite">{t}</div>;
}

/* ---------- prozor sa pitanjem ---------- */
export function Prozor({ n, zatvori, ok, k = 'p', uradi, children }: { n: string; zatvori: () => void; ok?: string; k?: string; uradi?: () => unknown; children?: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null), id = useId(), [radi, setRadi] = useState(false), [err, setErr] = useState('');
  useEffect(() => { const d = r.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog className="dlg" ref={r} aria-labelledby={id} onCancel={e => { e.preventDefault(); if (!radi) zatvori(); }} onClick={e => { if (e.target === r.current && !radi) zatvori(); }}>
    <form onSubmit={async e => { e.preventDefault(); if (!uradi || radi) return; setRadi(true); setErr(''); try { await uradi(); } catch (x) { setErr((x as Error).message); } finally { setRadi(false); } }}>
      <h2 id={id}>{n}</h2>{children}{err && <p className="err" role="alert">{err}</p>}
      <div className="row w">{ok && <button className={`btn ${k} gr`} disabled={radi} aria-busy={radi}>{ok}</button>}<button type="button" className="btn gr" onClick={zatvori} disabled={radi}>{ok ? 'Odustani' : 'Zatvori'}</button></div>
    </form></dialog>;
}
export function useProzor() {
  const [f, set] = useState<((z: () => void) => ReactNode) | null>(null), z = useCallback(() => set(null), []);
  return [f?.(z) ?? null, useCallback((x: (z: () => void) => ReactNode) => set(() => x), [])] as const;
}
/** Prozor sa jednim poljem, za nazive. */
export function Upit({ n, l, v = '', zatvori, uradi }: { n: string; l: string; v?: string; zatvori: () => void; uradi: (v: string) => Promise<unknown> }) {
  const [t, set] = useState(v);
  return <Prozor n={n} zatvori={zatvori} ok="Sačuvaj" uradi={async () => { await uradi(t); zatvori(); }}><Polje l={l} v={t} set={set} fokus /></Prozor>;
}

/* ---------- podaci ---------- */
export function useData<T>(p: string | null, svaki = 0) {
  const [d, set] = useState<T | null>(null), [err, setErr] = useState(''), tek = useRef(p); tek.current = p;
  const load = useCallback(async () => { if (!p) return; try { const x = await get<T>(p); if (tek.current === p) { set(x); setErr(''); } } catch (e) { if (tek.current === p) setErr((e as Error).message); } }, [p]);
  useEffect(() => { set(null); setErr(''); void load(); }, [load]);
  useEffect(() => { if (!svaki) return; const t = setInterval(() => { if (!document.hidden) void load(); }, svaki); return () => clearInterval(t); }, [load, svaki]);
  return { d, err, load, set };
}
export const Cekaj = ({ err, load }: { err?: string; load?: () => unknown }) => err ? <Prazno i="upoz" n="Podaci nisu učitani"><p className="mut">{err}</p>{load && <Dugme i="krug" on={load}>Pokušaj ponovo</Dugme>}</Prazno> : <div className="spin" role="status"><span className="sr">Učitavanje</span></div>;
/** Greške po poljima sa servera i zaštita od dvostrukog slanja. */
export function useForma() {
  const [err, setErr] = useState<Record<string, string>>({}), [radi, setRadi] = useState(false), z = useRef(false);
  const uradi = async (f: () => Promise<unknown>) => {
    if (z.current) return; z.current = true; setRadi(true); setErr({});
    try { await f(); } catch (e) { const d = e instanceof ApiError ? e.details ?? {} : {}; setErr({ ...d, _: Object.keys(d).length ? '' : (e as Error).message }); } finally { z.current = false; setRadi(false); }
  };
  return { err, setErr, radi, uradi };
}
export const Greska = ({ t }: { t?: string }) => t ? <p className="err" role="alert">{t}</p> : null;

export function Flasa({ q, k = 'bb' }: { q: number | null; k?: 'bb' | 'bot' }) {
  const id = useId(), f = q == null ? 0 : q % 1 || (q > 0 ? 1 : 0), h = 128 * f, P = 'M31 8h18v44c0 18 19 20 19 46v86a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8V98c0-26 19-28 19-46z';
  return <svg className={k} viewBox="0 0 80 200" aria-hidden="true"><defs><clipPath id={id}><path d={P} /></clipPath></defs><g clipPath={`url(#${id})`}><rect className="fl" width="80" height="200" /><rect className="lv" y={192 - h - (f === 1 ? 26 : 0)} width="80" height={h + 30} fill="#d98a1f" /><rect x="18" y="96" width="7" height="80" rx="3" fill="#fff" opacity=".4" /></g><path d={P} fill="none" stroke={k === 'bot' ? '#fff' : 'var(--ink)'} strokeWidth="4" /><rect x="28" y="2" width="24" height="14" rx="3" fill={k === 'bot' ? '#ffd634' : 'var(--ink)'} /></svg>;
}
export const Znak = ({ w = 46 }: { w?: number }) => <svg viewBox="0 0 24 32" width={w} height={w * 1.35} aria-hidden="true"><path d="M9 1h6v7c0 3 5 4 5 9v11a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V17c0-5 5-6 5-9z" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M6 19h12v9a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z" fill="#ffd634" /></svg>;
export async function kopiraj(t: string) { try { await navigator.clipboard.writeText(t); poruka('Link je kopiran'); } catch { poruka('Kopiranje nije uspelo. Označi link i kopiraj ga ručno.'); } }
export const LinkZaSlanje = ({ link }: { link: string }) => <><input className="in" readOnly value={link} aria-label="Link" onFocus={e => e.target.select()} /><div className="row w"><Dugme k="p gr" i="link" on={() => kopiraj(link)}>Kopiraj link</Dugme>{'share' in navigator && <Dugme k="gr" i="poruka" on={() => { void navigator.share({ url: link }).catch(() => { }); }}>Podeli</Dugme>}</div></>;

export function promeniTemu() { const r = document.documentElement, d = r.dataset.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'), n = d === 'dark' ? 'light' : 'dark'; r.dataset.theme = n; try { localStorage.setItem('tema', n); } catch { /* bez pamćenja */ } }
