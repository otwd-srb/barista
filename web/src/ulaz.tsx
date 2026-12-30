import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, post } from './api';
import { Cekaj, Dugme, Greska, Ik, Li, Nota, Polje, poruka, Prazno, Tabovi, useForma, Znak } from './ui';

const Okvir = ({ n, children, foot }: { n?: string; children: ReactNode; foot?: ReactNode }) => <div id="app"><main className="main nar">{n && <div className="top"><h1>{n}</h1></div>}<div className="body">{children}</div>{foot && <div className="foot">{foot}</div>}</main></div>;
const F = ({ on, children }: { on: () => unknown; children: ReactNode }) => <form className="auth" style={{ margin: 0, padding: 0 }} onSubmit={e => { e.preventDefault(); void on(); }}>{children}</form>;

export function Prijava({ usao }: { usao: () => Promise<void> }) {
  const [email, setE] = useState(''), [password, setP] = useState(''), f = useForma();
  return <Okvir><div className="auth"><div className="big"><Znak /><b>Barelo</b></div>
    <F on={() => f.uradi(async () => { await post('/auth/login', { email, password }); await usao(); })}><Polje l="Email" v={email} set={setE} type="email" auto="username" err={f.err.email} /><Polje l="Lozinka" v={password} set={setP} type="password" auto="current-password" err={f.err.password} /><Greska t={f.err._} /><Dugme k="p big" disabled={f.radi}>Prijavi se</Dugme></F>
    <Link className="lnk" to="/zaboravljena-lozinka">Zaboravljena lozinka</Link></div></Okvir>;
}
export function Zaborav() {
  const [email, setE] = useState(''), [r, setR] = useState<{ mailOn: boolean } | null>(null), f = useForma();
  return <Okvir n="Nova lozinka">{r ? <>{r.mailOn ? <Nota k="ok" i="ok">Ako nalog postoji, na email smo poslali link za novu lozinku.</Nota> : <Nota k="blue" i="poruka">Zatraži link za novu lozinku od vlasnika ili menadžera. Oni ga prave na tvom nalogu, u delu Korisnici.</Nota>}</> : <><p>Unesi email svog naloga.</p><F on={() => f.uradi(async () => setR(await post('/auth/forgot', { email })))}><Polje l="Email" v={email} set={setE} type="email" auto="username" err={f.err.email} /><Greska t={f.err._} /><Dugme k="p" disabled={f.radi}>Dalje</Dugme></F></>}<Link className="lnk" to="/">Nazad na prijavu</Link></Okvir>;
}

let instal: any = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instal = e; dispatchEvent(new Event('instal')); });
const jePWA = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
function Instaliraj({ dalje }: { dalje: () => void }) {
  const [os, setOs] = useState<'Android' | 'iPhone'>(/iPhone|iPad|Mac/.test(navigator.userAgent) ? 'iPhone' : 'Android'), [p, setP] = useState(!!instal);
  useEffect(() => { const f = () => setP(true); addEventListener('instal', f); return () => removeEventListener('instal', f); }, []);
  return <Okvir n="Instaliraj aplikaciju" foot={<Dugme k={p ? 'big' : 'p big'} on={dalje}>Dalje</Dugme>}><p>Postavi Barelo na početni ekran, da ga otvaraš jednim dodirom.</p><Tabovi o={['Android', 'iPhone']} v={os} on={setOs} />
    {p && os === 'Android' ? <Dugme k="p big" i="uvoz" on={async () => { await instal.prompt(); await instal.userChoice; instal = null; setP(false); }}>Instaliraj</Dugme> : null}
    <div className="list">{(os === 'Android' ? [[p ? 'Dodirni „Instaliraj“' : 'Otvori meni u Chrome-u', p ? 'Telefon će pitati za potvrdu.' : 'Dodirni tri tačke i izaberi „Instaliraj aplikaciju“.'], ['Potvrdi instalaciju', 'Ikona se pojavljuje na početnom ekranu.']] : [['Otvori ovaj link u Safariju', 'Dodirni dugme za deljenje.'], ['Izaberi „Dodaj na početni ekran“', 'Zatim dodirni „Dodaj“.']]).map(x => <Li key={x[0]} b={x[0]} s={x[1]} />)}</div></Okvir>;
}
export function Lozinka({ vrsta }: { vrsta: 'INVITE' | 'RESET' }) {
  const { token = '' } = useParams(), go = useNavigate(), poziv = vrsta === 'INVITE', f = useForma();
  const [i, setI] = useState<{ name: string; email: string; company?: string } | null>(null), [err, setErr] = useState(''), [k, setK] = useState(poziv && !jePWA() ? 0 : 1), [a, setA] = useState(''), [b, setB] = useState(''), [kraj, setKraj] = useState('');
  const load = () => { setErr(''); get(`/auth/link/${vrsta}/${token}`).then(setI, e => setErr(e.code === 'LINK_EXPIRED' ? 'X' : e.message)); };
  useEffect(load, [token]);
  if (err === 'X') return <Okvir n={poziv ? 'Poziv' : 'Nova lozinka'}><Prazno i="upoz" n="Ovaj link više ne važi"><p className="mut">Zamoli onoga ko ti ga je poslao da napravi nov.</p><Dugme to="/">Na prijavu</Dugme></Prazno></Okvir>;
  if (!i) return <Okvir><Cekaj err={err} load={load} /></Okvir>;
  if (kraj) return <Okvir>{kraj === 'verify' ? <Prazno i="poruka" n="Potvrdi email"><p className="mut">Poslali smo link na {i.email}. Otvori ga da potvrdiš nalog.</p></Prazno> : <Prazno i="ok" n={poziv ? 'Nalog je napravljen' : 'Lozinka je promenjena'}><p className="mut">Prijavi se jednom. Posle toga ostaješ prijavljen.</p><Dugme k="p" on={() => go('/', { replace: true })}>Prijavi se</Dugme></Prazno>}</Okvir>;
  if (!k) return <Instaliraj dalje={() => setK(1)} />;
  const posalji = () => { if (a !== b) return f.setErr({ b: 'Lozinke nisu iste.' }); return f.uradi(async () => { const r = await post(`/auth/${poziv ? 'invite' : 'reset'}/${token}`, { password: a }); setKraj(r.verify ? 'verify' : 'ok'); }); };
  return <Okvir n={poziv ? 'Napravi lozinku' : 'Nova lozinka'}>{poziv && i.company && <p>Zdravo, {i.name}. Pozvan si u firmu <b>{i.company}</b>.</p>}<p>Nalog: <b>{i.email}</b></p>
    <F on={posalji}><input type="hidden" autoComplete="username" value={i.email} readOnly /><Polje l="Lozinka" v={a} set={setA} type="password" auto="new-password" err={f.err.password} /><Polje l="Ponovi lozinku" v={b} set={setB} type="password" auto="new-password" err={f.err.b} /><Greska t={f.err._} /><Dugme k="p big" disabled={f.radi}>{poziv ? 'Napravi nalog' : 'Sačuvaj'}</Dugme></F></Okvir>;
}
export function Potvrda() {
  const { token } = useParams(), go = useNavigate(), [ok, setOk] = useState(false), [err, setErr] = useState('');
  return <Okvir>{ok ? <Prazno i="ok" n="Email je potvrđen"><Dugme k="p" on={() => go('/', { replace: true })}>Prijavi se</Dugme></Prazno> : <Prazno i="poruka" n="Potvrdi email"><Greska t={err} /><Dugme k="p big" on={async () => { try { await post('/auth/verify/' + token); setOk(true); } catch (e) { setErr((e as Error).message); } }}>Potvrdi</Dugme></Prazno>}</Okvir>;
}
export function PrvaLista({ gotovo }: { gotovo: () => Promise<void> }) {
  const go = useNavigate(), idi = async (choice: string, put: string, t?: string) => { try { await post('/onboarding', { choice }); await gotovo(); go(put, { replace: true }); if (t) poruka(t); } catch (e) { poruka((e as Error).message); } };
  const [vidi, setV] = useState<{ name: string; unit: string; group: string }[] | null>(null);
  return <Okvir n="Dobro došli u Barelo"><p>Pripremili smo listu pića, da ne kucaš sve ispočetka.</p>
    {([['Prihvati listu', 'Odmah možeš da pokreneš prvi popis.', 'ok', () => idi('ACCEPT', '/', 'Lista „Pića“ je spremna')], ['Uredi listu', 'Promeni nazive i jedinice mere.', 'lista', () => idi('ACCEPT', '/artikli')], ['Uvezi svoj CSV', 'Šifra, naziv, jedinica mere, količina, barkod.', 'uvoz', () => idi('REJECT', '/uvoz')], ['Napravi svoju listu', 'Počni od prazne liste.', 'plus', () => idi('REJECT', '/liste')]] as const).map(x => <button key={x[0]} className="op" onClick={x[3]}><Ik n={x[2]} /><span className="t"><b>{x[0]}</b><small>{x[1]}</small></span></button>)}
    {vidi ? <div className="list">{vidi.map(x => <Li key={x.name} b={x.name} s={x.group}><span className="mut">{x.unit}</span></Li>)}</div> : <button className="lnk" onClick={() => get('/onboarding').then(r => setV(r.articles), e => poruka(e.message))}>Pogledaj šta je na listi</button>}</Okvir>;
}
