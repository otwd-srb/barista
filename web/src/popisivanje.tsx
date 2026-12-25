// Ekrani za popisivanje. Rade bez interneta, iz podataka sačuvanih u telefonu.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Cekaj, Dugme, Flasa, Ik, Kol, Li, Nota, Polje, poruka, Prazno, Prozor, Pruga, St, Strana, Tabovi, useData, useJa, useNazad, useProzor, Pretraga } from './ui';
import { naCekanju, obrisi, odbijeni, ponovo, sinhronizuj, useRad, zapisi, type Lok, type Nacin, type RadPopis, type Red, type Stavka } from './rad';
import { br, datum, mn, nadji, poBarkodu, ubroj, vreme } from './util';

const unosa = (n: number) => `${n} ${mn(n, 'unos', 'unosa', 'unosa')}`;
export function Pocetna() {
  const { ja } = useJa(), s = useRad(), n = naCekanju(s);
  const d = <Link className="ib" to="/sinhronizacija" aria-label={'Sinhronizacija' + (n ? `, ${n} čeka` : '')}><Ik n={s.veza ? 'veza' : 'nema'} />{n > 0 && <em>{n}</em>}</Link>;
  if (!s.popisi.length) return <Strana n={'Zdravo, ' + ja.name.split(' ')[0]} uz d={d}>{s.spremno ? <Prazno i="popis" n="Nema aktivnog popisa"><p className="mut">Kad ti menadžer dodeli lokaciju, videćeš je ovde.</p><Dugme i="krug" on={() => sinhronizuj()}>Osveži</Dugme></Prazno> : <Cekaj />}</Strana>;
  return <Strana n={'Zdravo, ' + ja.name.split(' ')[0]} uz d={d}>{s.popisi.map(p => <Popis key={p.id} p={p} />)}</Strana>;
}
function Popis({ p }: { p: RadPopis }) {
  const moje = p.locations.filter(l => l.mine), ost = p.locations.filter(l => !l.mine), g = moje.filter(l => l.status === 'DONE').length, sl = moje.find(l => l.status === 'ACTIVE') ?? moje.find(l => l.status === 'WAITING');
  return <><section className="hero"><Flasa q={.65} k="bot" /><div><p className="mut">{p.venueName}, {datum(p.createdAt)}</p><h2>{p.name}</h2></div><p>Završeno {g} od {moje.length} {mn(moje.length, 'lokacije', 'lokacije', 'lokacija')}</p><Pruga a={g} b={moje.length} />{sl ? <Dugme k="y big" to={`/rad/${p.id}/${sl.id}`}>{sl.status === 'ACTIVE' ? 'Nastavi' : 'Započni'}: {sl.name}</Dugme> : <p><b>Sve tvoje lokacije su gotove.</b></p>}</section>
    <section><h2>Moje lokacije</h2><div className="list" style={{ marginTop: 8 }}>{moje.map(l => <Li key={l.id} b={l.name} s={unosa(l.unosi.size)} to={`/rad/${p.id}/${l.id}`}><St s={l.status} lok /></Li>)}</div></section>
    {ost.length > 0 && <section><h2>Ostale lokacije</h2><div className="list mut" style={{ marginTop: 8 }}>{ost.map(l => <Li key={l.id} b={l.name} s={'Popisuje ' + (l.userName ?? 'niko')}><span className="st"><Ik n="kljuc" />Zauzeto</span></Li>)}</div></section>}</>;
}

function useMesto(): { p?: RadPopis; l?: Lok; url: string } {
  const { c, l } = useParams(), s = useRad(), p = s.popisi.find(x => x.id === c);
  return { p, l: p?.locations.find(x => x.id === l && x.mine), url: `/rad/${c}/${l}` };
}
const NemaPopisa = () => { const s = useRad(); return <Strana n="Popis" uz>{s.spremno ? <Prazno i="popis" n="Ova lokacija nije dostupna"><p className="mut">Popis je završen ili je lokacija dodeljena drugoj osobi.</p><Dugme to="/">Na početnu</Dugme></Prazno> : <Cekaj />}</Strana>; };
const naziv = (p: RadPopis, l: Lok, t: string) => `${t}, ${l.name}, ${p.name}`;

/** Pretraga ostaje kad se korisnik samo vrati, a briše se posle unosa. */
let unetoIzPretrage = false;
export function Lokacija() {
  const { p, l, url } = useMesto(), s = useRad(), go = useNavigate(), nazad = useNazad(), [prozor, otvori] = useProzor();
  const ranije = (useLocation().state as { tr?: string } | null)?.tr ?? '', [tr, setTr] = useState(() => unetoIzPretrage ? '' : ranije), [glas, setGlas] = useState(false), [tab, setTab] = useState<'Uneto' | 'Nije uneto'>('Uneto');
  useEffect(() => { if (unetoIzPretrage) { unetoIzPretrage = false; if (ranije) go(url, { replace: true }); } }, []);
  if (!p || !l) return <NemaPopisa />;
  const osn = { countId: p.id, locId: l.id };
  if (l.status === 'WAITING') return <Strana n={l.name} uz bez foot={<Dugme k="p big" on={() => zapisi({ type: 'START', ...osn }, naziv(p, l, 'Početak'))}>Započni popis</Dugme>}><Prazno i="popis" n="Započni ovu lokaciju"><p className="mut">Dok popisuješ, niko drugi ne može da je otvori.</p></Prazno></Strana>;
  const zak = l.status === 'DONE', naListi = new Set(p.items.map(x => x.id)), ras = new Set(l.assigned.filter(a => naListi.has(a))), po = new Map(p.items.map(x => [x.id, x])), rasU = [...ras].filter(i => l.unosi.has(i)).length;
  const red = tab === 'Uneto' ? [...l.unosi.keys()].reverse().map(i => po.get(i)!).filter(Boolean) : p.items.filter(x => !l.unosi.has(x.id)).sort((a, b) => +ras.has(b.id) - +ras.has(a.id));
  const nadjeno = tr.trim() ? nadji([...p.items, ...s.katalog.filter(x => !naListi.has(x.id))], tr).slice(0, 30) : null, via: Nacin = tr ? glas ? 'VOICE' : 'SEARCH' : 'LIST';
  const izaberi = (x: Stavka) => { go(url, { replace: true, state: { tr } }); if (naListi.has(x.id)) go(`${url}/artikal/${x.id}`, { state: { via } }); else otvori(z => <Dodaj p={p} l={l} a={x} zatvori={z} dalje={() => go(`${url}/artikal/${x.id}`, { state: { via } })} />); };
  const R = (x: Stavka) => { const c = l.unosi.get(x.id), na = naListi.has(x.id); return <Li key={x.id} b={x.name} s={c ? (c.comment ? c.comment + ', ' : '') + (c.sync ? 'sinhronizovano' : 'čeka slanje') : na ? 'Nije uneto' : 'Nije na popisnoj listi'} on={zak ? undefined : () => izaberi(x)}>{c ? <Kol q={br(c.q)} jm={x.unit} /> : zak ? null : <Ik n={na ? 'desno' : 'plus'} />}</Li>; };
  const zavrsi = () => otvori(z => <Prozor n="Završiti lokaciju?" zatvori={z} ok="Završi lokaciju" uradi={async () => { await zapisi({ type: 'DONE', ...osn }, naziv(p, l, 'Završetak')); z(); nazad(); poruka(l.name + ' je završena'); }}><p>{l.name}: {unosa(l.unosi.size)}.{ras.size > rasU && ` Još ${ras.size - rasU} raspoređenih artikala nije uneto.`}</p>{!l.unosi.size && <Nota k="warn">Nisi uneo nijedan artikal.</Nota>}</Prozor>);
  return <Strana n={l.name} uz bez d={<button className="ib" aria-label="Komentar lokacije" onClick={() => otvori(z => <Komentar p={p} l={l} zatvori={z} />)}><Ik n="poruka" />{l.comment && <em>1</em>}</button>} foot={zak ? <Dugme on={() => zapisi({ type: 'REOPEN', ...osn }, naziv(p, l, 'Ponovno otvaranje'))}>Otvori ponovo</Dugme> : <Dugme i="ok" on={zavrsi}>Završi lokaciju</Dugme>}>
    {prozor}
    {zak ? <Nota k="ok" i="ok">Lokacija je završena. Otvori je ponovo ako treba nešto da ispraviš.</Nota> : <><Dugme k="p big" i="sken" to={url + '/skeniranje'}>Skeniraj barkod</Dugme><Pretraga ph="Pretraži artikal" v={tr} set={v => { setTr(v); setGlas(false); }}>{Glas && <button type="button" className="ib" aria-label="Pretraži glasom" onClick={() => otvori(z => <Slusaj zatvori={z} cuo={t => { setTr(t); setGlas(true); z(); }} />)}><Ik n="mik" /></button>}</Pretraga></>}
    {nadjeno ? nadjeno.length ? <div className="list">{nadjeno.map(R)}</div> : <Prazno i="lupa" n="Nema takvog artikla"><p className="mut">Proveri naziv, šifru ili barkod. Nov artikal može da doda menadžer.</p></Prazno> : <>
      {ras.size > 0 && <div><p className="sm mut" style={{ marginBottom: 6 }}>Uneto {rasU} od {ras.size} raspoređenih artikala</p><Pruga a={rasU} b={ras.size} /></div>}
      <Tabovi o={['Uneto', 'Nije uneto']} v={tab} on={setTab} /><div className="list">{red.length ? red.map(R) : <p className="mut" style={{ padding: '20px 0' }}>{tab === 'Uneto' ? 'Još nema unosa. Skeniraj prvi artikal.' : 'Svi artikli su uneti.'}</p>}</div></>}
  </Strana>;
}
function Komentar({ p, l, zatvori }: { p: RadPopis; l: Lok; zatvori: () => void }) {
  const [t, set] = useState(l.comment), zak = l.status === 'DONE';
  return <Prozor n="Komentar lokacije" zatvori={zatvori} ok={zak ? undefined : 'Sačuvaj'} uradi={async () => { await zapisi({ type: 'COMMENT', countId: p.id, locId: l.id, comment: t.trim().slice(0, 1000) }, naziv(p, l, 'Komentar')); zatvori(); poruka('Komentar je sačuvan'); }}><Polje l={l.name} op red={4} v={t} set={set} disabled={zak} /></Prozor>;
}
const Dodaj = ({ p, l, a, zatvori, dalje }: { p: RadPopis; l: Lok; a: Stavka; zatvori: () => void; dalje: () => void }) => <Prozor n="Dodati na popis?" zatvori={zatvori} ok="Dodaj i unesi količinu" uradi={async () => { await zapisi({ type: 'ADD_ITEM', countId: p.id, locId: l.id, articleId: a.id }, naziv(p, l, a.name)); zatvori(); dalje(); }}><p><b>{a.name}</b> postoji u katalogu, ali nije na ovoj popisnoj listi.</p></Prozor>;

/* ---------- pretraga glasom ---------- */
const Glas: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
function Slusaj({ zatvori, cuo }: { zatvori: () => void; cuo: (t: string) => void }) {
  const [err, setErr] = useState('');
  useEffect(() => {
    const g = new Glas(); let ziv = true; g.lang = 'sr-RS'; g.maxAlternatives = 1;
    g.onresult = (e: any) => { if (ziv) cuo(e.results[0][0].transcript); };
    g.onerror = (e: any) => { if (ziv && e.error !== 'aborted') setErr(e.error === 'not-allowed' ? 'Dozvoli mikrofon u podešavanjima telefona.' : e.error === 'network' ? 'Pretraga glasom traži internet.' : 'Nisam razumeo. Pokušaj ponovo.'); };
    g.onend = () => { if (ziv) setErr(x => x || 'Nisam ništa čuo. Pokušaj ponovo.'); };
    try { g.start(); } catch { setErr('Pretraga glasom ne radi na ovom telefonu.'); }
    return () => { ziv = false; g.abort(); };
  }, []);
  return <Prozor n={err ? 'Pretraga glasom' : 'Slušam…'} zatvori={zatvori}><div className="empty" style={{ padding: 10 }}><Ik n="mik" /><p>{err || 'Reci naziv artikla, na primer „Džek Danijels“.'}</p></div></Prozor>;
}

/* ---------- skener ---------- */
const FORMATI = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
/** Čita barkod sa kamere. Koristi čitač iz telefona, a gde ga nema, ugrađenu biblioteku. */
function useKamera(v: RefObject<HTMLVideoElement | null>, procitan: (c: string) => void, stoj: boolean) {
  const [err, setErr] = useState(''), [svetlo, setSvetlo] = useState<boolean | null>(null), traka = useRef<MediaStreamTrack | null>(null), f = useRef(procitan), st = useRef(stoj); f.current = procitan; st.current = stoj;
  useEffect(() => {
    let ziv = true, tok: MediaStream | null = null, t = 0;
    const javi = (c: string) => { if (ziv && !st.current && c) f.current(c.trim()); };
    void (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error();
        tok = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (!ziv) return tok.getTracks().forEach(x => x.stop());
        const e = v.current!; e.srcObject = tok; await e.play().catch(() => { });
        traka.current = tok.getVideoTracks()[0]; if ((traka.current.getCapabilities?.() as any)?.torch) setSvetlo(false);
        const B = (window as any).BarcodeDetector, ima: string[] = B ? await B.getSupportedFormats().catch(() => []) : [];
        let citaj: () => Promise<string>;
        if (ima.includes('ean_13')) { const d = new B({ formats: FORMATI.filter(x => ima.includes(x)) }); citaj = async () => (await d.detect(e))[0]?.rawValue ?? ''; }
        else {
          const { BrowserMultiFormatOneDReader } = await import('@zxing/browser'), { BarcodeFormat: X, DecodeHintType: H } = await import('@zxing/library');
          const d = new BrowserMultiFormatOneDReader(new Map<any, any>([[H.POSSIBLE_FORMATS, [X.EAN_13, X.EAN_8, X.UPC_A, X.UPC_E, X.CODE_128, X.CODE_39, X.ITF]], [H.TRY_HARDER, true]])), c = document.createElement('canvas');
          citaj = async () => { const w = e.videoWidth * .84, h = e.videoHeight * .6; c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true })!.drawImage(e, (e.videoWidth - w) / 2, (e.videoHeight - h) / 2, w, h, 0, 0, w, h); try { return d.decodeFromCanvas(c).getText(); } catch { return ''; } };
        }
        const krug = async () => { if (!ziv) return; if (!st.current && e.readyState >= 2 && e.videoWidth) { const c = await citaj().catch(() => ''); if (c) javi(c); } t = window.setTimeout(krug, 120); };
        void krug();
      } catch (e) { if (ziv) setErr((e as Error).name === 'NotAllowedError' ? 'Dozvoli kameru u podešavanjima telefona. Popis možeš da nastaviš i pretragom.' : 'Kamera nije dostupna. Popis možeš da nastaviš pretragom.'); }
    })();
    return () => { ziv = false; clearTimeout(t); tok?.getTracks().forEach(x => x.stop()); };
  }, []);
  return { err, svetlo, upali: async () => { try { await traka.current?.applyConstraints({ advanced: [{ torch: !svetlo } as any] }); setSvetlo(!svetlo); } catch { poruka('Svetlo ne radi na ovom telefonu'); } } };
}
export function Skener() {
  const { p, l, url } = useMesto(), s = useRad(), go = useNavigate(), nazad = useNazad(), v = useRef<HTMLVideoElement>(null), [prozor, otvori] = useProzor(), [stoj, setStoj] = useState(false);
  const nadjen = (c: string) => {
    if (!p || !l) return; setStoj(true); navigator.vibrate?.(60);
    const a = poBarkodu(p.items, c), k = a ?? poBarkodu(s.katalog, c), dalje = (x: Stavka) => go(`${url}/artikal/${x.id}`, { replace: true, state: { via: 'SCAN' } });
    if (a) return dalje(a);
    otvori(z => { const zat = () => { z(); setStoj(false); }; return k ? <Dodaj p={p} l={l} a={k} zatvori={zat} dalje={() => dalje(k)} /> : <Prozor n="Nepoznat barkod" zatvori={zat} ok="Pretraži ručno" uradi={nazad}><p>Barkod {c} nije u katalogu. Pokušaj ponovo ili pretraži artikal po nazivu. Nov artikal može da doda menadžer.</p></Prozor>; });
  };
  const k = useKamera(v, nadjen, stoj || !p || !l);
  if (!p || !l) return <NemaPopisa />;
  if (l.status !== 'ACTIVE') return <Strana n={l.name} uz><Prazno i="ok" n="Lokacija nije otvorena za unos"><Dugme to={url}>Na lokaciju</Dugme></Prazno></Strana>;
  return <Strana n="Skeniranje" uz bez>{prozor}{k.err ? <Prazno i="sken" n="Kamera ne radi"><p className="mut">{k.err}</p></Prazno> : <div className="cam"><video ref={v} muted playsInline /><span className="ram" />{k.svetlo !== null && <button className="ib" onClick={k.upali} aria-pressed={k.svetlo} aria-label="Svetlo"><Ik n="svetlo" /></button>}<p>Usmeri kameru na barkod</p></div>}<Dugme i="lupa" on={nazad}>Pretraži ručno</Dugme></Strana>;
}

/* ---------- unos količine ---------- */
export function Kolicina() {
  const { p, l, url } = useMesto(), { a: aid } = useParams(), via = (useLocation().state as { via?: Nacin } | null)?.via ?? 'LIST', go = useNavigate(), nazad = useNazad();
  const a = p?.items.find(x => x.id === aid), c = l?.unosi.get(aid!), [kol, setKol] = useState(() => c ? br(c.q) : ''), [kom, setKom] = useState(() => c?.comment ?? ''), [err, setErr] = useState(''), polje = useRef<HTMLInputElement>(null), salje = useRef(false);
  useEffect(() => { polje.current?.focus(); polje.current?.select(); }, []);
  if (!p || !l || !a) return <NemaPopisa />;
  if (l.status === 'DONE') return <Strana n={l.name} uz><Prazno i="ok" n="Lokacija nije otvorena za unos"><Dugme to={url}>Na lokaciju</Dugme></Prazno></Strana>;
  const q = ubroj(kol), menjaj = (n: number) => { setKol(br(Math.max(0, n))); setErr(''); }, kom_ = a.unit === 'kom', deo = (i: number) => q != null && Math.abs(q % 1 - i * .25) < .001;
  const sacuvaj = async () => {
    if (q == null) { setErr('Unesi količinu, na primer 6,25. Ako artikla nema, unesi 0.'); polje.current?.focus(); return; }
    if (salje.current) return; salje.current = true;
    try { await zapisi({ type: 'ENTRY', countId: p.id, locId: l.id, articleId: a.id, quantity: q, comment: kom.trim().slice(0, 1000), via }, naziv(p, l, a.name), a.unit); } catch (e) { salje.current = false; setErr((e as Error).message); return; }
    poruka(`${a.name}: ${br(q)} ${a.unit}`); if (via === 'SCAN') go(url + '/skeniranje', { replace: true }); else { unetoIzPretrage = true; nazad(); }
  };
  return <Strana n={l.name} uz bez foot={<Dugme k="p big" i="ok" form="kf">Potvrdi</Dugme>}>
    <div><h2 style={{ fontSize: 28 }}>{a.name}</h2><p className="mut">Šifra {a.code}, {a.barcode ? 'barkod ' + a.barcode : 'bez barkoda'}</p></div>{c && <Nota k="blue" i="sat">Već je uneto {br(c.q)} {a.unit}. Nova količina zamenjuje staru.</Nota>}
    <form id="kf" className="qty" style={kom_ ? undefined : { gridTemplateColumns: '1fr' }} onSubmit={e => { e.preventDefault(); void sacuvaj(); }}>{kom_ && <Flasa q={q} />}<div style={{ display: 'grid', gap: 12 }}><label className="f"><span className="mut">Količina, {a.unit}</span><input className="qn" ref={polje} value={kol} onChange={e => { setKol(e.target.value); setErr(''); }} inputMode="decimal" placeholder="0" autoComplete="off" aria-invalid={!!err} /></label><div className="pm"><Dugme on={() => menjaj((q ?? 0) - 1)} aria-label="Manje">−</Dugme><Dugme on={() => menjaj((q ?? 0) + 1)} aria-label="Više">+</Dugme></div></div></form>
    {err && <p className="err" role="alert">{err}</p>}
    {kom_ && <div><p className="mut" style={{ marginBottom: 8 }}>Otvorena flaša</p><div className="fr">{['0', '¼', '½', '¾'].map((t, i) => <Dugme key={t} on={() => menjaj(Math.floor(q ?? 0) + i * .25)} aria-pressed={deo(i)} aria-label={['Nema otvorene', 'Četvrtina', 'Polovina', 'Tri četvrtine'][i]}>{t}</Dugme>)}</div></div>}
    <Polje l="Komentar" op v={kom} set={setKom} h="Nije obavezno" /></Strana>;
}

/* ---------- sinhronizacija i istorija ---------- */
const PROMENA: Record<string, string> = { START: 'početak lokacije', DONE: 'završetak lokacije', REOPEN: 'otvaranje lokacije', COMMENT: 'komentar', ADD_ITEM: 'dodavanje na listu' };
export function Sinhronizacija() {
  const s = useRad(), n = naCekanju(s), no = odbijeni(s), [prozor, otvori] = useProzor(), poslato = s.popisi.reduce((x, p) => x + p.locations.reduce((y, l) => y + [...l.unosi.values()].filter(u => u.sync).length, 0), 0);
  const sta = (r: Red) => r.op.type === 'ENTRY' ? `${br(r.op.quantity)} ${r.unit ?? ''}` : PROMENA[r.op.type];
  const salji = async () => { try { const k = await sinhronizuj(); poruka(k ? `Sinhronizovano: ${unosa(k)}` : 'Sve je već sinhronizovano'); } catch (e) { poruka((e as Error).message); } };
  return <Strana n="Sinhronizacija" uz>{prozor}<Nota k={s.veza ? 'ok' : 'warn'} i={s.veza ? 'veza' : 'nema'}>{s.veza ? 'Internet radi.' : 'Nema interneta. Unosi su sačuvani na telefonu.'}</Nota>{s.greska && <Nota k="bad">{s.greska}</Nota>}
    <div className="kpi" style={{ gridTemplateColumns: '1fr 1fr' }}><div><b>{n}</b><span>{mn(n, 'unos čeka', 'unosa čekaju', 'unosa čeka')} slanje</span></div><div><b>{poslato}</b><span>poslatih unosa</span></div></div><p className="mut">Unosi se šalju sami čim se veza vrati.</p><Dugme k="p big" i="krug" on={salji}>Sinhronizuj</Dugme>
    {no.length > 0 && <section><h2>Nije prihvaćeno</h2><p className="mut sm" style={{ margin: '6px 0' }}>Ovi unosi su i dalje sačuvani na telefonu. Javi menadžeru šta piše, pa ih pošalji ponovo.</p><div className="list">{no.map(r => <div className="li" key={r.seq} style={{ flexWrap: 'wrap' }}><span className="t" style={{ flexBasis: '100%' }}><b>{r.label}: {sta(r)}</b><small>{vreme(r.op.at)}{r.op.comment ? ', ' + r.op.comment : ''}</small><span className="err">{r.message}</span></span><Dugme k="s" on={() => ponovo(r)}>Pošalji ponovo</Dugme><Dugme k="s d" on={() => otvori(z => <Prozor n="Obrisati unos?" k="d" ok="Obriši" zatvori={z} uradi={async () => { await obrisi(r); z(); }}><p>{r.label}: {sta(r)}. Unos se briše samo sa ovog telefona i ne može da se vrati.</p></Prozor>)}>Obriši</Dugme></div>)}</div></section>}</Strana>;
}
export function Istorija() {
  const { d, err, load } = useData<any[]>('/counts');
  return <Strana n="Moji popisi" uz>{!d ? <Cekaj err={err} load={load} /> : d.length ? <div className="list">{d.map(p => <Li key={p.id} b={p.name} s={`${p.venueName}, ${datum(p.createdAt)}`} to={'/istorija/' + p.id}><St s={p.status} /></Li>)}</div> : <Prazno i="sat" n="Još nema popisa" />}</Strana>;
}
export function MojUnos() {
  const { id } = useParams(), { d, err, load } = useData<any>('/counts/' + id);
  return <Strana n={d?.name ?? 'Popis'} uz>{!d ? <Cekaj err={err} load={load} /> : d.locations.map((l: any) => { const e = d.entries.filter((x: any) => x.locId === l.id); return <section key={l.id}><h2>{l.name}</h2>{l.comment && <p className="mut sm">{l.comment}</p>}<div className="list" style={{ marginTop: 8 }}>{e.length ? e.map((x: any) => { const a = d.items.find((i: any) => i.id === x.articleId); return <Li key={x.articleId} b={a.name} s={x.comment}><Kol q={br(x.quantity)} jm={a.unit} /></Li>; }) : <p className="mut" style={{ padding: '14px 0' }}>Nema unosa.</p>}</div></section>; })}</Strana>;
}
