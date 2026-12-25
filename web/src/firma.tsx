import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { post, put } from './api';
import { Cekaj, Dugme, Flasa, Greska, Ik, Izbor, Li, LinkZaSlanje, meni, Polje, poruka, Prazno, Prekidac, promeniTemu, Prozor, Pruga, St, Strana, Tabovi, ULOGE, Upit, useData, useForma, useJa, useNazad, useProzor, type Osoba } from './ui';
import { naCekanju, sinhronizuj, useRad } from './rad';
import type { Lokal } from './popisi';
import { mn, vreme } from './util';

export function Lokali() {
  const { ja, osveziJa } = useJa(), { d, err, load } = useData<Lokal[]>('/venues'), [prozor, otvori] = useProzor(), go = useNavigate(), v = ja.role === 'OWNER';
  const nov = () => otvori(z => <Upit n="Nov lokal" l="Naziv lokala" zatvori={z} uradi={async x => { const r = await post('/venues', { name: x }); await osveziJa(); go('/lokali/' + r.id); poruka('Lokal je dodat'); }} />);
  return <Strana n="Lokali" d={v && <Dugme k="p s" i="plus" on={nov}>Nov lokal</Dugme>}>{prozor}{!d ? <Cekaj err={err} load={load} /> : d.length ? <div className="list">{d.map(l => <Li key={l.id} b={l.name} s={l.address} to={'/lokali/' + l.id}><span className="mut sm">{l.locations.length} {mn(l.locations.length, 'lokacija', 'lokacije', 'lokacija')}</span><Ik n="desno" /></Li>)}</div> : <Prazno i="lokal" n="Još nema lokala"><p className="mut">Lokal je kafić, restoran ili klub u kom se radi popis.</p></Prazno>}</Strana>;
}
export function LokalStr() {
  const { id } = useParams(), { ja, osveziJa } = useJa(), V = useData<Lokal[]>('/venues'), U = useData<Osoba[]>('/users'), [n, setN] = useState(''), f = useForma(), [prozor, otvori] = useProzor(), l = V.d?.find(x => x.id === id);
  if (!V.d || !U.d) return <Strana n="Lokal"><Cekaj err={V.err || U.err} load={() => Promise.all([V.load(), U.load()])} /></Strana>;
  if (!l) return <Strana n="Lokal"><Prazno i="lokal" n="Lokal nije pronađen" /></Strana>;
  const K = U.d.filter(k => k.role !== 'OWNER' && k.venues.some(v => v.id === id));
  return <Strana n={l.name} d={ja.role === 'OWNER' && <Dugme k="s" on={() => otvori(z => <IzmenaLokala l={l} zatvori={z} load={async () => { await V.load(); await osveziJa(); }} />)}>Izmeni</Dugme>}>{prozor}{l.address && <p className="mut">{l.address}</p>}<div className="two"><section><h2>Lokacije</h2>{l.locations.some(x => x.isDefault) && <p className="mut sm">Lokal je automatski dobio jednu lokaciju. Preimenuj je ili dodaj nove.</p>}<div className="list">{l.locations.map(x => <div className="li" key={x.id}><span className="t"><b>{x.name}</b>{ja.layout && x.assigned > 0 && <small>{x.assigned} raspoređenih artikala</small>}</span><Dugme k="s" on={() => otvori(z => <Upit n="Naziv lokacije" l="Naziv" v={x.name} zatvori={z} uradi={async v => { await put('/locations/' + x.id, { name: v }); await V.load(); }} />)}>Preimenuj</Dugme></div>)}</div><form className="row" style={{ alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); void f.uradi(async () => { await post(`/venues/${l.id}/locations`, { name: n }); setN(''); await V.load(); }); }}><div className="gr"><Polje l="Nova lokacija" v={n} set={setN} err={f.err.name || f.err._} /></div><Dugme k="p" disabled={f.radi}>Dodaj</Dugme></form></section>
    <section><h2>Konobari i menadžeri</h2><div className="list">{K.length ? K.map(k => <Li key={k.id} b={k.name} s={ULOGE[k.role]} to={'/korisnici/' + k.id}><St s={k.status} /></Li>) : <p className="mut" style={{ padding: '14px 0' }}>Još nema korisnika.</p>}</div><Dugme i="plus" to="/korisnici/pozovi">Pozovi korisnika</Dugme></section></div></Strana>;
}
function IzmenaLokala({ l, zatvori, load }: { l: Lokal; zatvori: () => void; load: () => Promise<void> }) {
  const [name, setN] = useState(l.name), [address, setA] = useState(l.address);
  return <Prozor n="Izmeni lokal" ok="Sačuvaj" zatvori={zatvori} uradi={async () => { await put('/venues/' + l.id, { name, address }); await load(); zatvori(); }}><Polje l="Naziv lokala" v={name} set={setN} /><Polje l="Adresa" op v={address} set={setA} /></Prozor>;
}

export function Korisnici() {
  const { d, err, load } = useData<Osoba[]>('/users'), [t, setT] = useState(''), L = d?.filter(k => !t || k.role === t);
  return <Strana n="Korisnici" d={<Dugme k="p s" i="plus" to="/korisnici/pozovi">Pozovi</Dugme>}>{!L ? <Cekaj err={err} load={load} /> : <><Tabovi o={[['', 'Svi'], ['MANAGER', 'Menadžeri'], ['WAITER', 'Konobari']]} v={t} on={setT} />{L.length ? <div><div className="hd"><span>Korisnik</span><span>Lokali</span><span>Uloga</span><span>Status</span></div><div className="list">{L.map(k => <Li key={k.id} b={k.name} s={k.email} to={'/korisnici/' + k.id}><span className="x">{k.venues.map(v => v.name).join(', ')}</span><span className="x">{ULOGE[k.role]}</span><span className="e"><St s={k.status} /></span></Li>)}</div></div> : <Prazno i="ljudi" n="Nema korisnika" />}</>}</Strana>;
}
export function Korisnik() {
  const { id } = useParams(), { ja } = useJa(), D = useData<Osoba[]>('/users'), [prozor, otvori] = useProzor(), [link, setLink] = useState(''), k = D.d?.find(x => x.id === id);
  if (!k) return <Strana n="Korisnik" uz>{D.d ? <Prazno i="osoba" n="Korisnik nije pronađen" /> : <Cekaj err={D.err} load={D.load} />}</Strana>;
  const upravlja = k.id !== ja.id && k.role !== 'OWNER' && (ja.role === 'OWNER' || k.role === 'WAITER'), aktiv = async (active: boolean) => { await put(`/users/${k.id}/active`, { active }); await D.load(); poruka('Sačuvano'); };
  return <Strana n={k.name} uz>{prozor}<div><St s={k.status} /></div><dl className="dl"><dt>Email</dt><dd>{k.email}</dd><dt>Uloga</dt><dd>{ULOGE[k.role]}</dd><dt>Lokali</dt><dd>{k.venues.map(v => v.name).join(', ') || 'Nijedan'}</dd></dl>
    {upravlja && <>{link && <LinkZaSlanje link={link} />}{k.status === 'INVITED' && <Dugme k={link ? '' : 'p'} i="link" on={async () => { const r = await post(`/users/${k.id}/invite`); setLink(r.link); poruka(r.sent ? 'Poziv je ponovo poslat na email' : 'Napravljen je nov link. Raniji više ne važi.'); }}>{ja.mailOn ? 'Pošalji poziv ponovo' : 'Napravi nov link poziva'}</Dugme>}{k.status === 'ACTIVE' && !ja.mailOn && <Dugme i="kljuc" on={async () => { setLink((await post(`/users/${k.id}/reset-link`)).link); poruka('Link važi 2 sata'); }}>Napravi link za novu lozinku</Dugme>}
      <Dugme on={() => otvori(z => <Izmena k={k} zatvori={z} load={D.load} />)}>Izmeni ime i lokale</Dugme><Dugme k="d" on={() => k.status === 'DEACTIVATED' ? aktiv(true) : otvori(z => <Prozor n="Deaktivirati nalog?" ok="Deaktiviraj" zatvori={z} uradi={async () => { await aktiv(false); z(); }}><p>{k.name} više neće moći da se prijavi. Dosadašnji popisi ostaju.</p></Prozor>)}>{k.status === 'DEACTIVATED' ? 'Aktiviraj nalog' : 'Deaktiviraj nalog'}</Dugme></>}</Strana>;
}
const Lokaliz = ({ v, set }: { v: string[]; set: (v: string[]) => void }) => { const { ja } = useJa(); return <div><p style={{ fontWeight: 600 }}>Lokali</p>{ja.venues.map(x => <Prekidac key={x.id} on={v.includes(x.id)} set={() => set(v.includes(x.id) ? v.filter(y => y !== x.id) : [...v, x.id])}>{x.name}</Prekidac>)}</div>; };
function Izmena({ k, zatvori, load }: { k: Osoba; zatvori: () => void; load: () => Promise<void> }) {
  const [name, setN] = useState(k.name), [v, setV] = useState(k.venues.map(x => x.id));
  return <Prozor n="Izmeni korisnika" ok="Sačuvaj" zatvori={zatvori} uradi={async () => { await put('/users/' + k.id, { name, venueIds: v }); await load(); zatvori(); }}><Polje l="Ime" v={name} set={setN} /><Lokaliz v={v} set={setV} /></Prozor>;
}
export function Pozovi() {
  const { ja } = useJa(), f = useForma(), [name, setN] = useState(''), [email, setE] = useState(''), [role, setR] = useState('WAITER'), [v, setV] = useState(ja.venues.slice(0, 1).map(x => x.id)), [r, setRez] = useState<{ link: string; sent: boolean } | null>(null);
  if (!ja.venues.length) return <Strana n="Pozovi korisnika" uz><Prazno i="lokal" n="Prvo dodaj lokal"><p className="mut">Korisnik se poziva u lokal.</p><Dugme k="p" to="/lokali">Na lokale</Dugme></Prazno></Strana>;
  if (r) return <Strana n="Pozovi korisnika" uz bez><Prazno i="ok" n={r.sent ? 'Poziv je poslat' : 'Poziv je spreman'}><p className="mut">{r.sent ? 'Link možeš da pošalješ i preko Vibera, WhatsAppa ili SMS-a.' : 'Pošalji link preko Vibera, WhatsAppa ili SMS-a.'} Važi 7 dana.</p></Prazno><LinkZaSlanje link={r.link} /><Dugme to="/korisnici">Na korisnike</Dugme></Strana>;
  return <Strana n="Pozovi korisnika" uz bez foot={<Dugme k="p" disabled={f.radi} on={() => f.uradi(async () => setRez(await post('/users', { name, email, role, venueIds: v })))}>{ja.mailOn ? 'Pošalji poziv' : 'Napravi poziv'}</Dugme>}><Polje l="Ime" v={name} set={setN} err={f.err.name} /><Polje l="Email" type="email" v={email} set={setE} err={f.err.email} />{ja.role === 'OWNER' ? <Izbor l="Uloga" v={role} set={setR} o={[['WAITER', 'Konobar'], ['MANAGER', 'Menadžer']]} /> : <p>Uloga: <b>Konobar</b></p>}{ja.venues.length > 1 ? <Lokaliz v={v} set={setV} /> : <p>Lokal: <b>{ja.venues[0].name}</b></p>}<Greska t={f.err.venueIds || f.err._} /></Strana>;
}

export function Firma() {
  const D = useData<Record<string, any>>('/company'), { osveziJa } = useJa(), f = useForma(), [x, setX] = useState<Record<string, string>>({}), c = D.d;
  if (!c) return <Strana n="Firma" bez><Cekaj err={D.err} load={D.load} /></Strana>;
  const p = (l: string, k: string, o = {}) => <Polje l={l} v={x[k] ?? c[k] ?? ''} set={v => setX({ ...x, [k]: v })} err={f.err[k]} {...o} />;
  return <Strana n="Firma" bez foot={<Dugme k="p" disabled={f.radi} on={() => f.uradi(async () => { const b: Record<string, string> = {}; for (const k of ['name', 'pib', 'regNo', 'address', 'email', 'phone']) b[k] = x[k] ?? c[k] ?? ''; await put('/company', b); await osveziJa(); poruka('Podaci firme su sačuvani'); })}>Sačuvaj</Dugme>}><div className="fg frm">{p('Naziv firme', 'name', { full: true })}{p('PIB', 'pib', { op: true, mode: 'numeric' })}{p('Registarski broj', 'regNo', { op: true, mode: 'numeric' })}{p('Adresa', 'address', { op: true, full: true })}{p('Email', 'email', { type: 'email' })}{p('Telefon', 'phone', { op: true, type: 'tel' })}</div><Greska t={f.err._} />{c.plan === 'TRIAL' && <div className="frm"><p style={{ marginBottom: 8 }}><b>{Math.min(c.completed, c.freeCounts)} od {c.freeCounts}</b> besplatnih popisa iskorišćeno</p><Pruga a={c.completed} b={c.freeCounts} /></div>}</Strana>;
}
export const ORasporedu = () => { const { ja } = useJa(); return <Strana n="Raspored artikala" uz><section className="hero"><Flasa q={.75} k="bot" /><h2>Dostupan ti je raspored artikala</h2><p>Bez dodatnih troškova.</p></section><div className="list"><Li b="Označi šta stoji gde" s="Na primer, žestoka pića su na šanku." /><Li b="Konobar prvo vidi te artikle" s="I zna koliko mu je ostalo." /><Li b="Nije obavezno" s="Neraspoređeni artikli rade kao i do sada." /></div>{ja.layout && <Dugme k="p" to="/raspored">Napravi raspored</Dugme>}</Strana>; };
export function Obavestenja() {
  const { osveziJa } = useJa(), { d, err, load } = useData<{ id: string; title: string; body: string; link: string; unread: boolean; createdAt: string }[]>('/notifications');
  useEffect(() => { if (d?.some(x => x.unread)) void post('/notifications/read').then(osveziJa).catch(() => { }); }, [d]);
  return <Strana n="Obaveštenja">{!d ? <Cekaj err={err} load={load} /> : d.length ? <div className="list">{d.map(o => <Li key={o.id} b={(o.unread ? '● ' : '') + o.title} s={`${o.body}. ${vreme(o.createdAt)}`} to={o.link}><Ik n="desno" /></Li>)}</div> : <Prazno i="zvono" n="Nema obaveštenja" />}</Strana>;
}

export const Jos = () => { const { ja } = useJa(); return <Strana n="Još"><div className="list">{meni(ja).filter(n => n[3] === 1).map(n => <Li key={n[0]} to={n[0]} b={n[1]} prvo={<Ik n={n[2]} />}><Ik n="desno" /></Li>)}</div></Strana>; };
export function Nalog() {
  const { ja, odjavi } = useJa(), s = useRad(), [prozor, otvori] = useProzor(), n = naCekanju(s), sa = ja.role === 'SUPER_ADMIN';
  const odjava = () => otvori(z => n ? <Prozor n="Imaš neposlate unose" zatvori={z} ok="Sinhronizuj" uradi={async () => { await sinhronizuj(); z(); }}><p>{n} {mn(n, 'unos čeka', 'unosa čekaju', 'unosa čeka')} slanje. Prvo sinhronizuj, pa se odjavi.</p></Prozor> : <Prozor n="Odjaviti se?" zatvori={z} ok="Odjavi se" uradi={odjavi}><p>Za sledeći ulazak trebaće ti email i lozinka.</p></Prozor>);
  return <Strana n="Nalog" uz>{prozor}<dl className="dl"><dt>Ime</dt><dd>{ja.name}</dd><dt>Email</dt><dd>{ja.email}</dd><dt>Uloga</dt><dd>{ULOGE[ja.role]}</dd></dl><div className="list"><Li b="Izgled" s="Svetla ili tamna tema" on={promeniTemu}><Ik n="tema" /></Li><Li b="Promeni lozinku" to="/lozinka"><Ik n="desno" /></Li>{!sa && <Li b="Sinhronizacija" s={n ? `${n} čeka slanje` : 'Sve je poslato'} to="/sinhronizacija"><Ik n="desno" /></Li>}{!sa && <Li b="Pošalji utisak" s="Šta radi dobro, a šta smeta" to="/utisak"><Ik n="desno" /></Li>}</div><Dugme k="d" on={odjava}>Odjavi se</Dugme></Strana>;
}
export function PromenaLozinke() {
  const nazad = useNazad(), f = useForma(), [a, setA] = useState(''), [b, setB] = useState('');
  return <Strana n="Promeni lozinku" uz><form className="auth" style={{ margin: 0, padding: 0 }} onSubmit={e => { e.preventDefault(); void f.uradi(async () => { await post('/auth/password', { current: a, password: b }); nazad(); poruka('Lozinka je promenjena'); }); }}><Polje l="Trenutna lozinka" type="password" auto="current-password" v={a} set={setA} err={f.err.current} /><Polje l="Nova lozinka" type="password" auto="new-password" v={b} set={setB} err={f.err.password} /><Greska t={f.err._} /><Dugme k="p" disabled={f.radi}>Sačuvaj</Dugme></form></Strana>;
}
export function Utisak() {
  const nazad = useNazad(), f = useForma(), [t, setT] = useState('');
  return <Strana n="Pošalji utisak" uz><form className="auth" style={{ margin: 0, padding: 0 }} onSubmit={e => { e.preventDefault(); void f.uradi(async () => { await post('/feedback', { text: t }); nazad(); poruka('Hvala, utisak je poslat'); }); }}><Polje l="Šta bi popravio?" red={4} v={t} set={setT} err={f.err.text} /><Greska t={f.err._} /><Dugme k="p" disabled={f.radi}>Pošalji</Dugme></form></Strana>;
}
