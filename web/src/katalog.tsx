import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { del, post, put } from './api';
import { Cekaj, Dugme, Greska, Ik, Izbor, Kol, Li, Nota, Polje, poruka, Prazno, Prekidac, Pretraga, Prozor, Strana, Tabovi, Upit, useData, useForma, useJa, useNazad, useProzor } from './ui';
import type { Lokal } from './popisi';
import { br, datum, mn, nadji, ubroj } from './util';

export interface Artikal { id: string; code: string; name: string; barcode: string | null; active: boolean; unitId: string; unit: string; groups: { id: string; name: string }[]; opening: Record<string, number> }
interface Sif { id: string; name: string; used: number }
const artikala = (n: number) => `${n} ${mn(n, 'artikal', 'artikla', 'artikala')}`;

export function Artikli() {
  const A = useData<Artikal[]>('/articles'), G = useData<Sif[]>('/groups'), [tr, setTr] = useState(''), [g, setG] = useState(''), [n, setN] = useState(100);
  const L = A.d && nadji(A.d, tr).filter(a => !g || (g === '-' ? !a.groups.length : a.groups.some(x => x.id === g)));
  return <Strana n="Artikli" d={<Dugme k="p s" i="plus" to="/artikli/nov">Nov</Dugme>}><div className="row w"><div className="gr" style={{ minWidth: 210 }}><Pretraga ph="Naziv, šifra ili barkod" v={tr} set={setTr} /></div><Dugme k="s" i="uvoz" to="/uvoz">Uvezi CSV</Dugme><Dugme k="s" to="/grupe">Grupe</Dugme><Dugme k="s" to="/jedinice">Jedinice mere</Dugme></div>
    {!L || !G.d ? <Cekaj err={A.err || G.err} load={() => Promise.all([A.load(), G.load()])} /> : <><Tabovi o={[['', 'Sve grupe'], ...G.d.map(x => [x.id, x.name] as [string, string]), ['-', 'Bez grupe']]} v={g} on={setG} />{L.length ? <div><div className="hd"><span>Artikal</span><span>Barkod</span><span>Grupa</span><span className="n">Jedinica</span></div><div className="list">{L.slice(0, n).map(a => <Li key={a.id} b={a.name} s={`Šifra ${a.code}${a.active ? '' : ', deaktiviran'}`} to={'/artikli/' + a.id}><span className="x">{a.barcode ?? 'Bez barkoda'}</span><span className="x">{a.groups.map(x => x.name).join(', ') || 'Bez grupe'}</span><span className="mut jm">{a.unit}</span></Li>)}</div>{L.length > n && <Dugme on={() => setN(n + 200)}>Prikaži još ({L.length - n})</Dugme>}</div> : <Prazno i="flasa" n="Nema artikala"><p className="mut">Promeni pretragu ili dodaj nov artikal.</p></Prazno>}</>}</Strana>;
}
export function ArtikalStr() {
  const { id = '' } = useParams(), A = useData<Artikal[]>('/articles'), G = useData<Sif[]>('/groups'), U = useData<Sif[]>('/units'), V = useData<Lokal[]>('/venues'), a = A.d?.find(x => x.id === id), nov = !id, n = nov ? 'Nov artikal' : a?.name ?? 'Artikal';
  if (!A.d || !G.d || !U.d || !V.d) return <Strana n={n} bez><Cekaj err={A.err || G.err || U.err || V.err} load={() => Promise.all([A.load(), G.load(), U.load(), V.load()])} /></Strana>;
  if (!nov && !a) return <Strana n={n}><Prazno i="flasa" n="Artikal nije pronađen" /></Strana>;
  return <Obrazac key={id} a={a} G={G.d} U={U.d} V={V.d} />;
}
function Obrazac({ a, G, U, V }: { a?: Artikal; G: Sif[]; U: Sif[]; V: Lokal[] }) {
  const nazad = useNazad(), f = useForma(), [prozor, otvori] = useProzor(), [name, setN] = useState(a?.name ?? ''), [code, setC] = useState(a?.code ?? ''), [barcode, setB] = useState(a?.barcode ?? ''), [unitId, setU] = useState(a?.unitId ?? (U.find(x => x.name === 'kom') ?? U[0])?.id ?? ''), [gr, setG] = useState(a?.groups.map(x => x.id) ?? []), [op, setO] = useState<Record<string, string>>(() => Object.fromEntries(V.map(v => [v.id, a?.opening[v.id] == null ? '' : br(a.opening[v.id])])));
  const sacuvaj = () => {
    const los = V.filter(v => op[v.id].trim() && ubroj(op[v.id]) == null);
    if (los.length) return f.setErr(Object.fromEntries(los.map(v => ['opening.' + v.id, 'Unesi broj, na primer 6,25.'])));
    return f.uradi(async () => { const b = { name, code, barcode, unitId, groupIds: gr, opening: Object.fromEntries(V.map(v => [v.id, op[v.id].trim() ? ubroj(op[v.id]) : null])) }; await (a ? put('/articles/' + a.id, b) : post('/articles', b)); nazad(); poruka('Artikal je sačuvan'); });
  };
  const aktiv = async (active: boolean) => { await put(`/articles/${a!.id}/active`, { active }); nazad(); poruka('Sačuvano'); };
  return <Strana n={a?.name ?? 'Nov artikal'} bez foot={<Dugme k="p" on={sacuvaj} disabled={f.radi}>Sačuvaj</Dugme>}>{prozor}<div className="fg frm"><Polje l="Naziv" full v={name} set={setN} err={f.err.name} /><Polje l="Šifra" v={code} set={setC} err={f.err.code} /><Polje l="Barkod" op mode="numeric" v={barcode} set={setB} h="Može da ostane prazno" err={f.err.barcode} /><Izbor l="Jedinica mere *" v={unitId} set={setU} o={U.map(x => [x.id, x.name])} err={f.err.unitId} />{V.map(v => <Polje key={v.id} l={V.length > 1 ? 'Početno stanje, ' + v.name : 'Početno stanje'} op mode="decimal" v={op[v.id]} set={x => setO({ ...op, [v.id]: x })} err={f.err['opening.' + v.id]} />)}
    <div className="full"><p style={{ fontWeight: 600, marginBottom: 8 }}>Grupe</p><div className="row w">{G.map(g => { const on = gr.includes(g.id); return <Dugme key={g.id} k={'s ' + (on ? 'y' : '')} i={on ? 'ok' : undefined} aria-pressed={on} on={() => setG(on ? gr.filter(x => x !== g.id) : [...gr, g.id])}>{g.name}</Dugme>; })}</div>{gr.length > 1 && <div style={{ marginTop: 12 }}><Nota k="warn">Artikal je u više grupa: {gr.map(x => G.find(g => g.id === x)?.name).join(', ')}.</Nota></div>}</div>
    <Greska t={f.err._} />{a && <div className="full"><Dugme k="d" on={() => a.active ? otvori(z => <Prozor n="Deaktivirati artikal?" ok="Deaktiviraj" zatvori={z} uradi={() => aktiv(false)}><p>Neće se više nuditi u novim popisima. Stari popisi ostaju isti.</p></Prozor>) : aktiv(true)}>{a.active ? 'Deaktiviraj artikal' : 'Aktiviraj artikal'}</Dugme></div>}</div></Strana>;
}

export function Grupe() {
  const { d, err, load } = useData<Sif[]>('/groups'), [n, setN] = useState(''), f = useForma(), [prozor, otvori] = useProzor();
  return <Strana n="Grupe" uz>{prozor}<form className="row" style={{ alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); void f.uradi(async () => { await post('/groups', { name: n }); setN(''); await load(); }); }}><div className="gr"><Polje l="Nova grupa" v={n} set={setN} err={f.err.name || f.err._} /></div><Dugme k="p" disabled={f.radi}>Dodaj</Dugme></form>{!d ? <Cekaj err={err} load={load} /> : <div className="list">{d.map(g => <div className="li" key={g.id}><span className="t"><b>{g.name}</b><small>{artikala(g.used)}</small></span><Dugme k="s" on={() => otvori(z => <Upit n="Izmeni grupu" l="Naziv" v={g.name} zatvori={z} uradi={async v => { await put('/groups/' + g.id, { name: v }); await load(); }} />)}>Izmeni</Dugme><Dugme k="s d" on={() => otvori(z => <BrisiGrupu g={g} sve={d} zatvori={z} load={load} />)}>Obriši</Dugme></div>)}</div>}</Strana>;
}
function BrisiGrupu({ g, sve, zatvori, load }: { g: Sif; sve: Sif[]; zatvori: () => void; load: () => Promise<void> }) {
  const o = sve.filter(x => x.id !== g.id), [u, setU] = useState(o[0]?.id ?? ''), n = g.used;
  if (n && !o.length) return <Prozor n="Grupa ima artikle" zatvori={zatvori}><p>Prvo dodaj drugu grupu, pa prebaci artikle.</p></Prozor>;
  return <Prozor n={n ? 'Grupa ima artikle' : 'Obrisati grupu?'} ok={n ? 'Prebaci i obriši' : 'Obriši'} zatvori={zatvori} uradi={async () => { await del('/groups/' + g.id, n ? { moveTo: u } : {}); await load(); zatvori(); poruka('Grupa je obrisana'); }}>{n ? <><p>{n} {mn(n, 'artikal je', 'artikla su', 'artikala je')} u grupi {g.name}. Prvo ih prebaci.</p><Izbor l="Prebaci u" v={u} set={setU} o={o.map(x => [x.id, x.name])} /></> : <p>{g.name}</p>}</Prozor>;
}
export function Jedinice() {
  const { ja } = useJa(), { d, err, load } = useData<Sif[]>('/units'), [n, setN] = useState(''), f = useForma();
  return <Strana n="Jedinice mere" uz>{ja.role === 'OWNER' ? <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); void f.uradi(async () => { await post('/units', { name: n }); setN(''); await load(); }); }}><div className="gr"><Polje l="Nova jedinica" v={n} set={setN} err={f.err.name || f.err._} /></div><Dugme k="p" disabled={f.radi}>Dodaj</Dugme></form> : <Nota>Nove jedinice mere dodaje vlasnik.</Nota>}{!d ? <Cekaj err={err} load={load} /> : <div className="list">{d.map(j => <Li key={j.id} b={j.name} s={artikala(j.used)} />)}</div>}</Strana>;
}

interface Pr { rows: number; created: number; existing: number; errors: number; items: { line: number; code: string; name: string; unit: string; quantity: number | null; exists: boolean; error: string | null }[] }
/** Excel često čuva CSV kao windows-1250, pa se to proba kada fajl nije UTF-8. */
async function procitaj(f: File) { const b = await f.arrayBuffer(); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1250').decode(b); } }
export function Uvoz() {
  const { ja } = useJa(), go = useNavigate(), f = useForma(), [kind, setK] = useState<'STOCK' | 'LIST'>('STOCK'), [ven, setV] = useState(ja.venues[0]?.id ?? ''), [csv, setCsv] = useState(''), [p, setP] = useState<Pr | null>(null), I = useData<{ id: string; kind: string; rows: number; user: string; createdAt: string }[]>('/imports');
  const fajl = (x?: File) => { if (x) void f.uradi(async () => { if (x.size > 4e6) throw new Error('Fajl je prevelik.'); const t = await procitaj(x); setP(await post('/import/preview', { kind, venueId: kind === 'STOCK' ? ven : undefined, csv: t })); setCsv(t); }); };
  const potvrdi = () => f.uradi(async () => { const r = await post('/import', { kind, venueId: kind === 'STOCK' ? ven : undefined, csv }); poruka(`Uvezeno: ${artikala(r.rows)}`); go(kind === 'LIST' ? '/liste/' + r.listId : '/artikli', { replace: true }); });
  if (p) return <Strana n="Uvoz iz CSV-a" uz bez foot={<><Dugme on={() => { setP(null); f.setErr({}); }}>Drugi fajl</Dugme>{!p.errors && <Dugme k="p" on={potvrdi} disabled={f.radi}>Potvrdi uvoz</Dugme>}</>}><div className="kpi"><div><b>{p.rows}</b><span>redova</span></div><div><b>{p.created}</b><span>novih</span></div><div><b>{p.existing}</b><span>postojećih</span></div><div><b>{p.errors}</b><span>grešaka</span></div></div>{f.err._ && <Nota k="bad">{f.err._}</Nota>}{p.errors ? <Nota k="bad">Ispravi greške u fajlu i uvezi ga ponovo. Ništa nije sačuvano.</Nota> : p.existing ? <Nota k="blue">{kind === 'LIST' ? 'Postojeći artikli se ne dupliraju, samo ulaze u novu listu.' : 'Postojećim artiklima se menja početno stanje. Ne prave se duplikati.'}</Nota> : null}<div className="list">{p.items.map(r => <Li key={r.line} b={r.name || 'Bez naziva'} s={r.error ? <span className="err">Red {r.line}: {r.error}</span> : `Šifra ${r.code}, ${r.exists ? 'postoji' : 'nov'}`}><Kol q={br(r.quantity)} jm={r.unit} /></Li>)}</div>{p.rows > p.items.length && <p className="mut sm">Prikazano je prvih {p.items.length} redova.</p>}</Strana>;
  return <Strana n="Uvoz iz CSV-a" uz bez>{f.err._ && <Nota k="bad">{f.err._}</Nota>}<p>Šta uvoziš?</p>{([['STOCK', 'Artikle i početno stanje', 'Količine iz fajla postaju početno stanje.', 'flasa'], ['LIST', 'Popisnu listu', 'Sve količine su nula. Artikli odmah ulaze u novu listu.', 'lista']] as const).map(x => <button key={x[0]} className="op" aria-pressed={kind === x[0]} onClick={() => setK(x[0])}><Ik n={x[3]} /><span className="t"><b>{x[1]}</b><small>{x[2]}</small></span></button>)}
    {kind === 'STOCK' && !ja.venues.length ? <Nota k="warn">Početno stanje se vodi za lokal. Prvo dodaj lokal.</Nota> : <>{kind === 'STOCK' && ja.venues.length > 1 && <Izbor l="Lokal za početno stanje" v={ven} set={setV} o={ja.venues.map(v => [v.id, v.name])} />}<section><h2>Fajl</h2><p className="mut" style={{ margin: '6px 0 12px' }}>Obavezne kolone: Šifra, Naziv, Jedinica mere, Količina, Barkod. Kolona Grupa nije obavezna. Barkod u redu može da bude prazan.</p><label className="f">Izaberi CSV fajl<input className="in" type="file" accept=".csv,text/csv,text/plain" disabled={f.radi} onChange={e => { fajl(e.target.files?.[0]); e.target.value = ''; }} /></label></section></>}
    {I.d && I.d.length > 0 && <section><h2>Raniji uvozi</h2><div className="list" style={{ marginTop: 8 }}>{I.d.slice(0, 10).map(x => <Li key={x.id} b={x.kind === 'LIST' ? 'Popisna lista' : 'Artikli i početno stanje'} s={`${datum(x.createdAt)}, ${x.user}`}><span className="mut sm">{artikala(x.rows)}</span></Li>)}</div></section>}</Strana>;
}

interface Lista { id: string; name: string; articleIds: string[] }
export function Liste() {
  const { d, err, load } = useData<Lista[]>('/lists'), [prozor, otvori] = useProzor(), go = useNavigate();
  const nova = () => otvori(z => <Upit n="Nova popisna lista" l="Naziv" zatvori={z} uradi={async v => { const r = await post('/lists', { name: v }); go('/liste/' + r.id); }} />);
  return <Strana n="Popisne liste" d={<Dugme k="p s" i="plus" on={nova}>Nova</Dugme>}>{prozor}{!d ? <Cekaj err={err} load={load} /> : d.length ? <div className="list">{d.map(l => <Li key={l.id} b={l.name} s={artikala(l.articleIds.length)} to={'/liste/' + l.id}><Ik n="desno" /></Li>)}</div> : <Prazno i="lista" n="Još nema popisnih lista"><p className="mut">Napravi listu ili je uvezi iz CSV fajla.</p><Dugme to="/uvoz" i="uvoz">Uvezi CSV</Dugme></Prazno>}</Strana>;
}
export function ListaStr() {
  const { id } = useParams(), L = useData<Lista[]>('/lists'), A = useData<Artikal[]>('/articles'), [tr, setTr] = useState(''), [prozor, otvori] = useProzor(), nazad = useNazad(), l = L.d?.find(x => x.id === id);
  if (!L.d || !A.d) return <Strana n="Popisna lista" uz><Cekaj err={L.err || A.err} load={() => Promise.all([L.load(), A.load()])} /></Strana>;
  if (!l) return <Strana n="Popisna lista" uz><Prazno i="lista" n="Lista nije pronađena" /></Strana>;
  const akt = A.d.filter(a => a.active), na = new Set(l.articleIds), postavi = (ids: string[]) => L.set(L.d!.map(x => x.id === l.id ? { ...x, articleIds: ids } : x));
  const menjaj = async (a: string) => { const on = !na.has(a); postavi(on ? [...l.articleIds, a] : l.articleIds.filter(x => x !== a)); try { await put(`/lists/${l.id}/articles/${a}`, { on }); } catch (e) { await L.load(); throw e; } };
  return <Strana n={l.name} uz>{prozor}<p className="mut">{l.articleIds.length} od {akt.length} artikala je na listi</p><div className="row w"><Dugme k="s" on={() => otvori(z => <Upit n="Naziv liste" l="Naziv" v={l.name} zatvori={z} uradi={async v => { await put('/lists/' + l.id, { name: v }); await L.load(); }} />)}>Promeni naziv</Dugme><Dugme k="s d" on={() => otvori(z => <Prozor n="Obrisati listu?" ok="Obriši" zatvori={z} uradi={async () => { await del('/lists/' + l.id); nazad(); poruka('Lista je obrisana'); }}><p>{l.name}. Artikli i stari popisi ostaju.</p></Prozor>)}>Obriši listu</Dugme></div><Pretraga ph="Pretraži artikle" v={tr} set={setTr} /><div>{nadji(akt, tr).map(a => <Prekidac key={a.id} on={na.has(a.id)} set={() => menjaj(a.id)}><b>{a.name}</b></Prekidac>)}</div></Strana>;
}
export function Raspored() {
  const V = useData<Lokal[]>('/venues'), A = useData<Artikal[]>('/articles'), [ven, setV] = useState(''), [lo, setLo] = useState(''), [tr, setTr] = useState(''), v = V.d?.find(x => x.id === ven) ?? V.d?.[0], l = v?.locations.find(x => x.id === lo) ?? v?.locations[0], R = useData<string[]>(l ? `/locations/${l.id}/articles` : null);
  if (!V.d || !A.d) return <Strana n="Raspored artikala" uz><Cekaj err={V.err || A.err} load={() => Promise.all([V.load(), A.load()])} /></Strana>;
  if (!v || !l) return <Strana n="Raspored artikala" uz><Prazno i="lokal" n="Prvo dodaj lokal" /></Strana>;
  const menjaj = async (a: string) => { const on = !R.d!.includes(a); R.set(on ? [...R.d!, a] : R.d!.filter(x => x !== a)); try { await put(`/locations/${l.id}/articles/${a}`, { on }); } catch (e) { await R.load(); throw e; } };
  return <Strana n="Raspored artikala" uz><p>Označi koji artikli stoje na kojoj lokaciji. Konobar tada prvo vidi njih. Popis radi i bez rasporeda.</p><Izbor l="Lokal" v={v.id} set={setV} o={V.d.map(x => [x.id, x.name])} /><Tabovi o={v.locations.map(x => [x.id, `${x.name} (${x.id === l.id && R.d ? R.d.length : x.assigned})`] as [string, string])} v={l.id} on={x => { setLo(x); void V.load(); }} /><Pretraga ph="Pretraži artikle" v={tr} set={setTr} />{R.d ? <div>{nadji(A.d.filter(a => a.active), tr).map(a => <Prekidac key={a.id} on={R.d!.includes(a.id)} set={() => menjaj(a.id)}><b>{a.name}</b></Prekidac>)}</div> : <Cekaj err={R.err} load={R.load} />}</Strana>;
}
